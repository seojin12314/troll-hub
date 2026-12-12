// 체험용 저장소: 이 브라우저의 localStorage 안에만 저장된다(다른 사람과 공유되지 않음).
// 약속 문서(CONTRACTS.md)의 모든 함수를 같은 모양으로 구현한다.
import { CHARGES, SENTENCES, TIERS } from './store.js';

const DB_KEY = 'troll.local.db.v1';
const SESSION_KEY = 'troll.local.session.v1';
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const SUSPEND_DAYS = 7;
const VOTE_HOURS = 48;
const MIN_VALID_VOTES = 3;

const ls = () => globalThis.localStorage;
const nowMs = () => Date.now();
const iso = (ms = nowMs()) => new Date(ms).toISOString();
const fail = (msg) => { throw new Error(msg); };

// ───────── 해시(SHA-256) ─────────
function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(n = 16) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return toHex(a);
}
async function sha256(text) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) fail('이 주소에서는 비밀번호 암호화를 쓸 수 없어요. https 또는 localhost 로 열어 주세요.');
  return toHex(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
const hashPw = (salt, pw) => sha256(`${salt}:${pw}`);

// ───────── 저장 ─────────
let readyPromise = null;
function read() {
  try { return JSON.parse(ls().getItem(DB_KEY)); } catch { return null; }
}
function write(db) {
  try {
    ls().setItem(DB_KEY, JSON.stringify(db));
  } catch {
    fail('브라우저 저장 공간이 가득 찼어요. 오래된 글이나 사진을 지우고 다시 해 주세요.');
  }
}
function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      if (!read()) write(await buildSeed());
    })();
  }
  return readyPromise;
}

// 모든 작업의 공통 틀: 읽기 → 자동 처리(정지 해제·투표 마감) → 실행 → 바뀐 게 있으면 저장.
// fn 안에서는 "검사를 다 끝낸 뒤에" 값을 바꿀 것(중간에 오류 나면 반쯤 바뀐 채로 남지 않게).
async function run(fn) {
  await ensureReady();
  const db = read();
  let dirty = migrate(db);
  if (sweep(db)) dirty = true;
  const touch = () => { dirty = true; };
  try {
    return fn(db, touch);
  } finally {
    if (dirty) write(db);
  }
}

function newId(db, prefix) {
  db.seq = (db.seq || 0) + 1;
  return `${prefix}${db.seq}`;
}

// ───────── 회원 ─────────
const pub = (m) => ({
  id: m.id, nick: m.nick, role: m.role, tier: m.tier, peakTier: m.peakTier || m.tier, feelTier: m.feelTier || m.tier,
  joinedAt: m.joinedAt, status: m.status, suspendedUntil: m.suspendedUntil || null,
});
const who = (db, id) => {
  const m = db.members.find((x) => x.id === id);
  return { id, nick: m ? m.nick : '(탈퇴한 모임원)' };
};
// 모집 참석자용: 티어·체감 티어까지 싣는다.
const whoP = (db, id) => {
  const m = db.members.find((x) => x.id === id);
  return {
    id, nick: m ? m.nick : '(탈퇴한 모임원)',
    tier: m ? m.tier : '언랭크', feelTier: m ? (m.feelTier || m.tier) : '언랭크',
  };
};
function sessionId() {
  try { return JSON.parse(ls().getItem(SESSION_KEY))?.id || null; } catch { return null; }
}
function meOf(db) {
  const id = sessionId();
  return id ? db.members.find((m) => m.id === id) || null : null;
}
function requireUser(db) {
  const m = meOf(db);
  if (!m) fail('로그인이 필요해요.');
  return m;
}
function requireActive(db) {
  const m = requireUser(db);
  if (m.status === 'banned') fail('모임에서 추방된 계정이라 할 수 없어요.');
  if (m.status === 'suspended') {
    const d = new Date(m.suspendedUntil);
    fail(`활동 정지 중이라 할 수 없어요. (${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}까지)`);
  }
  return m;
}
function requireAdmin(db) {
  const m = requireActive(db);
  if (m.role !== 'admin') fail('운영진만 할 수 있어요.');
  return m;
}

// 정지 기간이 지났으면 active 로 복귀, 투표 시간이 지난 사건은 자동 마감. 바뀐 게 있으면 true.
function sweep(db) {
  let changed = false;
  const t = nowMs();
  for (const m of db.members) {
    if (m.status === 'suspended' && m.suspendedUntil && Date.parse(m.suspendedUntil) <= t) {
      m.status = 'active';
      m.suspendedUntil = null;
      changed = true;
    }
  }
  for (const c of db.cases) {
    if (c.status === '투표' && c.voteEndsAt && Date.parse(c.voteEndsAt) <= t) {
      finalize(db, c);
      changed = true;
    }
  }
  return changed;
}

const NICK_RE = /^[0-9A-Za-z가-힣_-]{2,10}$/;
const LOW_TIERS = ['아이언', '브론즈', '실버'];

async function signUp({ nick, password, tier, peakTier, feelTier, gender, agree } = {}) {
  nick = String(nick ?? '').normalize('NFC').trim();
  password = String(password ?? '');
  tier = String(tier ?? '').trim();
  peakTier = String(peakTier ?? '').trim();
  feelTier = String(feelTier ?? '').trim();
  if (!NICK_RE.test(nick)) fail('닉네임은 한글·영문·숫자·_·- 로 2~10자까지 쓸 수 있어요.');
  if (password.length < 6) fail('비밀번호는 6자 이상이어야 해요.');
  if (password.length > 72) fail('비밀번호가 너무 길어요.');
  if (!TIERS.includes(tier)) fail('현재 티어를 골라 주세요.');
  if (!TIERS.includes(peakTier)) fail('최대 티어를 골라 주세요.');
  if (!TIERS.includes(feelTier)) fail('증바람 체감 티어를 골라 주세요.');
  const g = /^(남|male|m)$/i.test(String(gender ?? '').trim()) ? 'male'
    : /^(여|female|f)$/i.test(String(gender ?? '').trim()) ? 'female' : null;
  if (!g) fail('성별을 골라 주세요.');
  if (g === 'male' && LOW_TIERS.includes(tier)) fail('남성은 골드 티어 이상부터 가입할 수 있어요.');
  if (agree !== true) fail('운영 규칙에 동의해야 가입할 수 있어요.');

  const salt = randomHex(16);
  const hash = await hashPw(salt, password);
  return run((db, touch) => {
    if (db.members.some((m) => m.nick.toLowerCase() === nick.toLowerCase())) fail('이미 쓰는 닉네임이에요.');
    const m = {
      id: newId(db, 'u'), nick, role: 'member', tier, peakTier, feelTier, gender: g, joinedAt: iso(),
      status: 'active', suspendedUntil: null, salt, hash,
    };
    db.members.push(m);
    touch();
    ls().setItem(SESSION_KEY, JSON.stringify({ id: m.id }));
    queueMicrotask(emitAuth);
    return pub(m);
  });
}

async function signIn({ nick, password } = {}) {
  nick = String(nick ?? '').normalize('NFC').trim();
  password = String(password ?? '');
  if (!nick || !password) fail('닉네임과 비밀번호를 입력해 주세요.');
  const found = await run((db) => {
    const m = db.members.find((x) => x.nick.toLowerCase() === nick.toLowerCase());
    return m ? { id: m.id, salt: m.salt, hash: m.hash } : null;
  });
  // 없는 닉네임이어도 똑같이 해시를 계산해 응답 시간 차이를 줄인다.
  const calc = await hashPw(found ? found.salt : 'none', password);
  if (!found || calc !== found.hash) fail('닉네임 또는 비밀번호가 맞지 않아요.');
  ls().setItem(SESSION_KEY, JSON.stringify({ id: found.id }));
  const me = await run((db) => pub(meOf(db)));
  queueMicrotask(emitAuth);
  return me;
}

async function signOut() {
  ls().removeItem(SESSION_KEY);
  queueMicrotask(emitAuth);
}

async function me() {
  return run((db) => { const m = meOf(db); return m ? pub(m) : null; });
}

const listeners = new Set();
async function emitAuth() {
  if (!listeners.size) return;
  const cur = await me();
  for (const cb of [...listeners]) { try { cb(cur); } catch (e) { console.error(e); } }
}
function onAuth(cb) {
  listeners.add(cb);
  const onStorage = (e) => { if (e.key === SESSION_KEY) emitAuth(); };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('storage', onStorage);
  };
}

async function listMembers() {
  return run((db) => db.members.map((m) => ({
    ...pub(m),
    records: db.memberRecords
      .filter((r) => r.userId === m.id)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .map((r) => ({ caseId: r.caseId, caseNo: r.caseNo, sentence: r.sentence, date: r.date })),
  })));
}

// ───────── 모집 ─────────
const viewParty = (db, p) => ({
  id: p.id, kind: p.kind, game: p.game, title: p.title, note: p.note, startsAt: p.startsAt, slots: p.slots,
  mode: p.kind === 'aram' ? (p.mode || '일반') : null,
  host: whoP(db, p.hostId), members: p.memberIds.map((id) => whoP(db, id)), closed: p.closed, createdAt: p.createdAt,
  teams: p.teams || null,
});

async function listParties({ kind, game } = {}) {
  return run((db) => db.parties
    .filter((p) => (!kind || p.kind === kind) && (!game || p.game === game))
    .sort((a, b) => (a.closed - b.closed) || (Date.parse(b.createdAt) - Date.parse(a.createdAt)))
    .map((p) => viewParty(db, p)));
}

async function createParty({ kind, game, title, note, startsAt, slots, mode } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    if (kind !== 'aram' && kind !== 'game') fail('모집 종류가 올바르지 않아요.');
    game = kind === 'aram' ? '증바람' : String(game ?? '').trim();
    if (!game) fail('게임 이름을 입력해 주세요.');
    if (game.length > 20) fail('게임 이름은 20자까지예요.');
    title = String(title ?? '').trim();
    if (!title) fail('제목을 입력해 주세요.');
    if (title.length > 60) fail('제목은 60자까지예요.');
    note = String(note ?? '').trim();
    if (note.length > 500) fail('설명은 500자까지예요.');
    if (!startsAt || Number.isNaN(Date.parse(startsAt))) fail('시작 시간을 올바르게 골라 주세요.');
    let pmode = null;
    let max = 20;
    if (kind === 'aram') {
      pmode = mode == null || mode === '' ? '일반' : mode;
      if (pmode !== '일반' && pmode !== '내전') fail('증바람 방식은 일반이나 내전 중에서 골라 주세요.');
      max = pmode === '내전' ? 10 : 5;
    }
    if (slots == null || slots === '') slots = kind === 'aram' ? max : slots;
    slots = Number(slots);
    if (!Number.isInteger(slots) || slots < 2 || slots > max) {
      fail(kind === 'aram' ? `${pmode} 정원은 2~${max}명 사이로 정해 주세요.` : '정원은 2~20명 사이로 정해 주세요.');
    }
    const p = {
      id: newId(db, 'pt'), kind, game, title, note, startsAt: new Date(startsAt).toISOString(), slots,
      hostId: me.id, memberIds: [me.id], closed: false, createdAt: iso(), teams: null,
    };
    if (pmode) p.mode = pmode;
    db.parties.push(p);
    touch();
    return viewParty(db, p);
  });
}

const findParty = (db, id) => db.parties.find((p) => p.id === id) || fail('모집글을 찾을 수 없어요.');

async function joinParty(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = findParty(db, id);
    if (p.closed) fail('이미 마감된 모집이에요.');
    if (p.memberIds.includes(me.id)) fail('이미 참여 중이에요.');
    if (p.memberIds.length >= p.slots) fail('정원이 가득 찼어요.');
    p.memberIds.push(me.id);
    touch();
    return viewParty(db, p);
  });
}

async function leaveParty(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = findParty(db, id);
    if (!p.memberIds.includes(me.id)) fail('참여 중이 아니에요.');
    if (p.hostId === me.id) fail('방장은 나갈 수 없어요. 모집을 마감해 주세요.');
    p.memberIds = p.memberIds.filter((x) => x !== me.id);
    touch();
    return viewParty(db, p);
  });
}

async function closeParty(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = findParty(db, id);
    if (p.hostId !== me.id && me.role !== 'admin') fail('방장이나 운영진만 마감할 수 있어요.');
    p.closed = true;
    touch();
    return viewParty(db, p);
  });
}

// 팀 결과 저장(방장·운영진). 이름은 손님도 허용, 각 1~10자, 합쳐 2~10명, 중복 불가. 다시 저장하면 덮어쓴다.
async function saveTeams(partyId, { a, b, method } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = findParty(db, partyId);
    if (p.hostId !== me.id && me.role !== 'admin') fail('방장이나 운영진만 팀을 저장할 수 있어요.');
    if (!Array.isArray(a) || !Array.isArray(b)) fail('팀 구성이 올바르지 않아요.');
    if (method !== 'random' && method !== 'balance') fail('팀 나누기 방식이 올바르지 않아요.');
    const clean = (arr) => arr.map((x) => String(x ?? '').normalize('NFC').trim());
    const ta = clean(a);
    const tb = clean(b);
    const all = [...ta, ...tb];
    if (all.some((x) => x.length < 1 || x.length > 10)) fail('이름은 1~10자로 적어 주세요.');
    if (all.length < 2 || all.length > 10) fail('팀 인원은 모두 합쳐 2~10명이어야 해요.');
    const seen = new Set();
    for (const x of all) {
      const k = x.toLowerCase();
      if (seen.has(k)) fail(`같은 이름(${x})이 두 번 들어 있어요.`);
      seen.add(k);
    }
    p.teams = { a: ta, b: tb, by: me.nick, at: iso(), method, count: ((p.teams && p.teams.count) || (p.teams ? 1 : 0)) + 1 };
    touch();
    return viewParty(db, p);
  });
}

// ───────── 글 ─────────
const viewPost = (db, p, meId) => {
  const likes = db.likes.filter((l) => l.postId === p.id);
  return {
    id: p.id, board: p.board, game: p.game, title: p.title, body: p.body, image: p.image || null,
    author: who(db, p.authorId), createdAt: p.createdAt, likes: likes.length,
    likedByMe: !!meId && likes.some((l) => l.userId === meId),
    commentCount: db.comments.filter((c) => c.postId === p.id).length,
  };
};
const viewComment = (db, c) => ({ id: c.id, body: c.body, author: who(db, c.authorId), createdAt: c.createdAt });

async function listPosts({ board, game } = {}) {
  return run((db) => {
    const meId = sessionId();
    return db.posts
      .filter((p) => (!board || p.board === board) && (!game || p.game === game))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((p) => viewPost(db, p, meId));
  });
}

async function getPost(id) {
  return run((db) => {
    const p = db.posts.find((x) => x.id === id) || fail('글을 찾을 수 없어요.');
    return {
      ...viewPost(db, p, sessionId()),
      comments: db.comments.filter((c) => c.postId === id)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        .map((c) => viewComment(db, c)),
    };
  });
}

async function createPost({ board, game, title, body, image } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    if (board !== 'aram' && board !== 'game') fail('게시판이 올바르지 않아요.');
    game = board === 'aram' ? '증바람' : String(game ?? '').trim();
    if (!game) fail('게임 이름을 입력해 주세요.');
    if (game.length > 20) fail('게임 이름은 20자까지예요.');
    title = String(title ?? '').trim();
    body = String(body ?? '').trim();
    if (!title) fail('제목을 입력해 주세요.');
    if (title.length > 80) fail('제목은 80자까지예요.');
    if (!body) fail('내용을 입력해 주세요.');
    if (body.length > 5000) fail('내용은 5000자까지예요.');
    if (image && typeof image !== 'string') fail('사진 형식이 올바르지 않아요.');
    const p = { id: newId(db, 'po'), board, game, title, body, image: image || null, authorId: me.id, createdAt: iso() };
    db.posts.push(p);
    touch();
    return viewPost(db, p, me.id);
  });
}

async function deletePost(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = db.posts.find((x) => x.id === id) || fail('글을 찾을 수 없어요.');
    if (p.authorId !== me.id && me.role !== 'admin') fail('글쓴이나 운영진만 지울 수 있어요.');
    if (p.authorId !== me.id) addLog(db, me, '글 삭제', p.title, '');   // 남의 글을 지울 때만 기록
    db.posts = db.posts.filter((x) => x.id !== id);
    db.comments = db.comments.filter((c) => c.postId !== id);
    db.likes = db.likes.filter((l) => l.postId !== id);
    touch();
    return true;
  });
}

async function toggleLike(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    if (!db.posts.some((x) => x.id === id)) fail('글을 찾을 수 없어요.');
    const i = db.likes.findIndex((l) => l.postId === id && l.userId === me.id);
    if (i >= 0) db.likes.splice(i, 1); else db.likes.push({ postId: id, userId: me.id });
    touch();
    return { likes: db.likes.filter((l) => l.postId === id).length, likedByMe: i < 0 };
  });
}

async function addComment(postId, body) {
  return run((db, touch) => {
    const me = requireActive(db);
    if (!db.posts.some((x) => x.id === postId)) fail('글을 찾을 수 없어요.');
    body = String(body ?? '').trim();
    if (!body) fail('댓글 내용을 입력해 주세요.');
    if (body.length > 1000) fail('댓글은 1000자까지예요.');
    const c = { id: newId(db, 'cm'), postId, authorId: me.id, body, createdAt: iso() };
    db.comments.push(c);
    touch();
    return viewComment(db, c);
  });
}

const DEFAULT_GAMES = ['배틀그라운드', '좀보이드'];
async function listGames() {
  return run((db) => {
    const map = new Map(DEFAULT_GAMES.map((g) => [g, { name: g, posts: 0, parties: 0 }]));
    const get = (g) => { if (!map.has(g)) map.set(g, { name: g, posts: 0, parties: 0 }); return map.get(g); };
    for (const p of db.posts) if (p.board === 'game') get(p.game).posts++;
    for (const p of db.parties) if (p.kind === 'game') get(p.game).parties++;
    return [...map.values()];
  });
}

// ───────── 사진 ─────────
async function uploadImage(file) {
  await run((db) => { requireActive(db); });
  if (!file || !/^image\//.test(file.type || '')) fail('사진 파일만 올릴 수 있어요.');
  if (file.size > 20 * 1024 * 1024) fail('사진이 너무 커요. 20MB 이하로 올려 주세요.');
  const src = typeof createImageBitmap === 'function'
    ? await createImageBitmap(file)
    : await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 열 수 없어요.')); };
      img.src = url;
    });
  const w = src.width;
  const h = src.height;
  const k = Math.min(1, 1000 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

// ───────── 재판 ─────────
const WEIGHT = { '경범죄': 1, '일반 범죄': 2, '중범죄': 3, '최고형': 4 };
const GUILTY_VALUES = ['plaintiff', 'defendant', 'none'];

const sideOf = (c, userId) => (userId === c.plaintiffId ? 'plaintiff' : userId === c.defendantId ? 'defendant' : 'juror');

// 배심원 질문(type 'question')은 익명으로 내려준다. 저장은 실명, 내려줄 때만 가린다.
// 번호는 그 사건에서 질문을 처음 올린 순서대로 사람마다 1,2,3…
// 활동 중인 운영진(그 사건 당사자 제외)에게만 realAuthor 를 더한다.
function viewRecords(db, c, meId) {
  const viewer = meId ? db.members.find((m) => m.id === meId) : null;
  const seeReal = !!viewer && viewer.role === 'admin' && viewer.status === 'active'
    && viewer.id !== c.plaintiffId && viewer.id !== c.defendantId;
  const nums = new Map();
  return db.caseRecords.filter((r) => r.caseId === c.id)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((r) => {
      const base = { id: r.id, type: r.type, side: r.side, body: r.body, link: r.link || '', image: r.image || null, createdAt: r.createdAt };
      if (r.type !== 'question') return { ...base, author: who(db, r.authorId) };
      if (!nums.has(r.authorId)) nums.set(r.authorId, nums.size + 1);
      const out = { ...base, author: { id: null, nick: `익명 배심원 ${nums.get(r.authorId)}` }, anon: true };
      if (meId && r.authorId === meId) out.mine = true;
      if (seeReal) out.realAuthor = who(db, r.authorId);
      return out;
    });
}

function viewCase(db, c, meId) {
  const votes = db.votes.filter((v) => v.caseId === c.id);
  const mine = meId ? votes.find((v) => v.userId === meId) : null;
  return {
    id: c.id, no: c.no, title: c.title, charge: c.charge, body: c.body,
    plaintiff: who(db, c.plaintiffId), defendant: who(db, c.defendantId),
    status: c.status, createdAt: c.createdAt, voteEndsAt: c.voteEndsAt || null,
    records: viewRecords(db, c, meId),
    voteCount: votes.length,                    // 개별 표 내용은 여기에 절대 싣지 않는다
    myVote: mine ? { guilty: mine.guilty, sentence: mine.sentence } : null,
    verdict: c.status === '선고' ? c.verdict : null,
  };
}

const findCase = (db, id) => db.cases.find((c) => c.id === id) || fail('사건을 찾을 수 없어요.');

async function listCases() {
  return run((db) => {
    const meId = sessionId();
    return [...db.cases]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((c) => viewCase(db, c, meId));
  });
}

async function getCase(id) {
  return run((db) => viewCase(db, findCase(db, id), sessionId()));
}

async function fileCase({ title, charge, defendantId, body } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    title = String(title ?? '').trim();
    body = String(body ?? '').trim();
    if (!title) fail('사건 제목을 입력해 주세요.');
    if (title.length > 80) fail('사건 제목은 80자까지예요.');
    if (!CHARGES.includes(charge)) fail('혐의를 골라 주세요.');
    if (!body) fail('사건 내용을 입력해 주세요.');
    if (body.length > 5000) fail('사건 내용은 5000자까지예요.');
    const def = db.members.find((m) => m.id === defendantId);
    if (!def) fail('피고를 찾을 수 없어요.');
    if (def.id === me.id) fail('자기 자신을 고소할 수는 없어요.');
    const year = new Date().getFullYear();
    db.caseSeq = db.caseSeq || {};
    db.caseSeq[year] = (db.caseSeq[year] || 0) + 1;
    const c = {
      id: newId(db, 'c'), no: `${year}트롤${db.caseSeq[year]}`, title, charge, body,
      plaintiffId: me.id, defendantId: def.id, status: '접수', createdAt: iso(), voteEndsAt: null, verdict: null,
    };
    db.cases.push(c);
    touch();
    return viewCase(db, c, me.id);
  });
}

const PARTY_TYPES = ['statement', 'evidence', 'answer'];
async function addRecord(caseId, { type, body, link, image } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    const c = findCase(db, caseId);
    if (c.status === '선고' || c.status === '기각') fail('이미 끝난 사건이라 기록을 더 쓸 수 없어요.');
    const side = sideOf(c, me.id);
    if (side === 'juror') {
      if (type !== 'question') fail('당사자가 아닌 모임원은 질문만 남길 수 있어요.');
    } else if (!PARTY_TYPES.includes(type)) {
      fail('당사자는 입장·증거·답변만 남길 수 있어요.');
    }
    body = String(body ?? '').trim();
    if (!body) fail('내용을 입력해 주세요.');
    if (body.length > 3000) fail('내용은 3000자까지예요.');
    link = String(link ?? '').trim();
    if (link && !/^https?:\/\//i.test(link)) fail('링크는 http:// 또는 https:// 로 시작해야 해요.');
    if (link.length > 500) fail('링크가 너무 길어요.');
    if (image && typeof image !== 'string') fail('사진 형식이 올바르지 않아요.');
    db.caseRecords.push({
      id: newId(db, 'r'), caseId, type, side, authorId: me.id, body, link, image: image || null, createdAt: iso(),
    });
    touch();
    return viewCase(db, c, me.id);
  });
}

const NEXT_STATUS = { '접수': ['변론', '기각'], '변론': ['투표', '기각'], '투표': ['기각'] };
async function setCaseStatus(caseId, status) {
  return run((db, touch) => {
    const me = requireAdmin(db);
    const c = findCase(db, caseId);
    if (c.plaintiffId === me.id || c.defendantId === me.id) fail('당사자인 운영진은 자기 사건을 진행할 수 없어요.');
    if (status === '선고') fail('선고는 투표를 마감하면 자동으로 이루어져요.');
    if (!(NEXT_STATUS[c.status] || []).includes(status)) fail(`'${c.status}' 단계에서 '${status}'(으)로는 넘길 수 없어요.`);
    addLog(db, me, '사건 상태 변경', `${c.no} ${c.title}`, `${c.status} → ${status}`);
    c.status = status;
    if (status === '투표') c.voteEndsAt = iso(nowMs() + VOTE_HOURS * HOUR);
    touch();
    return viewCase(db, c, me.id);
  });
}

async function castVote(caseId, { guilty, sentence } = {}) {
  return run((db, touch) => {
    const me = requireActive(db);
    const c = findCase(db, caseId);
    if (c.status !== '투표') fail('지금은 투표 중인 사건이 아니에요.');
    if (c.plaintiffId === me.id || c.defendantId === me.id) fail('사건 당사자는 투표할 수 없어요.');
    if (!GUILTY_VALUES.includes(guilty)) fail('판단(원고 유죄·피고 유죄·무죄)을 골라 주세요.');
    if (guilty === 'none') sentence = '무죄';
    else if (!SENTENCES.includes(sentence) || sentence === '무죄') fail('유죄라면 형량을 골라 주세요.');
    const v = db.votes.find((x) => x.caseId === caseId && x.userId === me.id);
    if (v) { v.guilty = guilty; v.sentence = sentence; } else db.votes.push({ caseId, userId: me.id, guilty, sentence });
    touch();
    return viewCase(db, c, me.id);
  });
}

async function closeVote(caseId) {
  return run((db, touch) => {
    // run() 앞단의 sweep 이 시간 지난 사건은 이미 마감해 둔다.
    const c = findCase(db, caseId);
    if (c.status === '선고') return viewCase(db, c, sessionId());   // 시간이 지나 자동 마감된 경우
    if (c.status !== '투표') fail('투표 중인 사건이 아니에요.');
    const me = requireAdmin(db);
    if (c.plaintiffId === me.id || c.defendantId === me.id) fail('당사자인 운영진은 자기 사건을 마감할 수 없어요.');
    addLog(db, me, '사건 상태 변경', `${c.no} ${c.title}`, '투표 → 선고 (운영진이 투표 마감)');
    finalize(db, c);
    touch();
    return viewCase(db, c, me.id);
  });
}

// 판결 계산 + 처벌 반영. 개별 표는 집계 숫자로만 남는다.
function finalize(db, c) {
  const votes = db.votes.filter((v) => v.caseId === c.id && v.userId !== c.plaintiffId && v.userId !== c.defendantId);
  const valid = votes.length;
  const tallyGuilty = { plaintiff: 0, defendant: 0, none: 0 };
  const tallySentence = Object.fromEntries(SENTENCES.map((s) => [s, 0]));
  for (const v of votes) { tallyGuilty[v.guilty]++; tallySentence[v.sentence]++; }

  let guilty = 'none';
  let sentence = '무죄';
  let reason;
  if (valid < MIN_VALID_VOTES) {
    reason = `유효표가 ${valid}표뿐이라 ${MIN_VALID_VOTES}표에 못 미쳐 징계를 확정하지 않습니다.`;
  } else if (tallyGuilty.plaintiff * 2 > valid || tallyGuilty.defendant * 2 > valid) {
    guilty = tallyGuilty.plaintiff * 2 > valid ? 'plaintiff' : 'defendant';
    const counts = {};
    for (const v of votes) if (v.guilty === guilty) counts[v.sentence] = (counts[v.sentence] || 0) + 1;
    sentence = Object.keys(counts).sort((a, b) => (counts[b] - counts[a]) || (WEIGHT[a] - WEIGHT[b]))[0];
    reason = `${guilty === 'plaintiff' ? '원고' : '피고'} 유죄 ${tallyGuilty[guilty]}표로 유효표 ${valid}표의 과반이라 유죄, `
      + `형량은 가장 많이 나온 '${sentence}'(${counts[sentence]}표)입니다.`;
  } else if (tallyGuilty.none * 2 > valid) {
    reason = `무죄 ${tallyGuilty.none}표로 유효표 ${valid}표의 과반이라 혐의 없음으로 판단했습니다.`;
  } else {
    reason = `어느 쪽도 유효표 ${valid}표의 과반에 이르지 못해 징계를 확정하지 않습니다.`;
  }

  c.verdict = { guilty, sentence, valid, tallyGuilty, tallySentence, reason };
  c.status = '선고';

  if (guilty !== 'none') {
    const targetId = guilty === 'plaintiff' ? c.plaintiffId : c.defendantId;
    const target = db.members.find((m) => m.id === targetId);
    db.memberRecords.push({ userId: targetId, caseId: c.id, caseNo: c.no, sentence, date: iso() });
    if (target) {
      if (sentence === '최고형') {
        target.status = 'banned';
        target.suspendedUntil = null;
      } else if (sentence === '중범죄' && target.status !== 'banned') {
        const until = nowMs() + SUSPEND_DAYS * DAY;
        const cur = target.suspendedUntil ? Date.parse(target.suspendedUntil) : 0;
        target.status = 'suspended';
        target.suspendedUntil = iso(Math.max(until, cur));
      }
    }
  }
}

// ───────── 운영진 관리 ─────────
// 운영 기록: 운영진이 남의 것을 지우거나 사람·사건을 직접 조치할 때 자동으로 쌓인다(최신이 맨 앞).
function addLog(db, me, action, target, detail) {
  db.log.unshift({ id: newId(db, 'lg'), at: iso(), by: me.nick, action, target: String(target ?? ''), detail: String(detail ?? '') });
}

async function adminListMembers() {
  return run((db) => {
    requireAdmin(db);
    return db.members.map((m) => ({
      ...pub(m), gender: m.gender || null,
      records: db.memberRecords
        .filter((r) => r.userId === m.id)
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
        .map((r) => ({ caseId: r.caseId, caseNo: r.caseNo, sentence: r.sentence, date: r.date })),
    }));
  });
}

const findMember = (db, id) => db.members.find((m) => m.id === id) || fail('모임원을 찾을 수 없어요.');

async function adminUpdateMember(id, patch = {}) {
  return run((db, touch) => {
    const me = requireAdmin(db);
    const t = findMember(db, id);
    const { role, tier, peakTier, feelTier } = patch || {};
    if (role !== undefined && role !== 'admin' && role !== 'member') fail('권한 값이 올바르지 않아요.');
    for (const [label, v] of [['현재 티어', tier], ['최대 티어', peakTier], ['증바람 체감 티어', feelTier]]) {
      if (v !== undefined && !TIERS.includes(v)) fail(`${label} 값이 올바르지 않아요.`);
    }
    const roleChange = role !== undefined && role !== t.role;
    if (roleChange && role === 'member') {
      const others = db.members.filter((m) => m.role === 'admin' && m.id !== t.id && m.status === 'active');
      if (!others.length) fail('마지막 남은 운영진은 일반 회원으로 내릴 수 없어요.');
    }
    const tierDiffs = [];
    const chk = (label, key, v) => { if (v !== undefined && v !== (t[key] || t.tier)) tierDiffs.push([label, key, v]); };
    chk('현재', 'tier', tier);
    chk('최대', 'peakTier', peakTier);
    chk('체감', 'feelTier', feelTier);
    if (roleChange) {
      t.role = role;
      addLog(db, me, role === 'admin' ? '운영진 지정' : '운영진 해제', t.nick, '');
    }
    if (tierDiffs.length) {
      const detail = tierDiffs.map(([label, key, v]) => `${label} ${t[key] || t.tier} → ${v}`).join(', ');
      for (const [, key, v] of tierDiffs) t[key] = v;
      addLog(db, me, '티어 수정', t.nick, detail);
    }
    if (roleChange || tierDiffs.length) touch();
    return pub(t);
  });
}

async function adminSetStatus(id, { status, days, reason } = {}) {
  return run((db, touch) => {
    const me = requireAdmin(db);
    const t = findMember(db, id);
    if (t.id === me.id) fail('자기 자신에게는 쓸 수 없어요.');
    reason = String(reason ?? '').trim();
    if (!['active', 'suspended', 'banned'].includes(status)) fail('상태 값이 올바르지 않아요.');
    if (status === 'suspended') {
      days = Number(days);
      if (!Number.isInteger(days) || days < 1 || days > 365) fail('정지 기간은 1~365일 사이로 정해 주세요.');
    }
    if (status !== 'active' && reason.length < 2) fail('사유를 2자 이상 적어 주세요.');
    if (reason.length > 200) fail('사유는 200자까지예요.');
    if (status === 'active' && t.status === 'active') fail('이미 정상 상태인 모임원이에요.');
    if (status === 'banned' && t.status === 'banned') fail('이미 추방된 모임원이에요.');
    const prev = t.status;
    t.status = status;
    if (status === 'suspended') {
      t.suspendedUntil = iso(nowMs() + days * DAY);
      addLog(db, me, `활동 정지 ${days}일`, t.nick, reason);
    } else if (status === 'banned') {
      t.suspendedUntil = null;
      addLog(db, me, '추방', t.nick, reason);
    } else {
      t.suspendedUntil = null;
      addLog(db, me, prev === 'banned' ? '추방 복구' : '정지 해제', t.nick, reason);
    }
    touch();
    return pub(t);
  });
}

async function adminResetPassword(id, newPassword) {
  await run((db) => { requireAdmin(db); findMember(db, id); });
  const pw = String(newPassword ?? '');
  if (pw.length < 6) fail('비밀번호는 6자 이상이어야 해요.');
  if (pw.length > 72) fail('비밀번호가 너무 길어요.');
  const salt = randomHex(16);
  const hash = await hashPw(salt, pw);
  return run((db, touch) => {
    const me = requireAdmin(db);
    const t = findMember(db, id);
    t.salt = salt;
    t.hash = hash;
    addLog(db, me, '비밀번호 초기화', t.nick, '');
    touch();
    return true;
  });
}

async function deleteParty(id) {
  return run((db, touch) => {
    const me = requireActive(db);
    const p = findParty(db, id);
    if (p.hostId !== me.id && me.role !== 'admin') fail('방장이나 운영진만 모집을 지울 수 있어요.');
    if (p.hostId !== me.id) addLog(db, me, '모집 삭제', p.title, '');   // 남의 모집을 지울 때만 기록
    db.parties = db.parties.filter((x) => x.id !== id);
    touch();
    return true;
  });
}

async function adminStats() {
  return run((db) => {
    requireAdmin(db);
    const count = (st) => db.members.filter((m) => m.status === st).length;
    return {
      members: db.members.length, active: count('active'), suspended: count('suspended'), banned: count('banned'),
      admins: db.members.filter((m) => m.role === 'admin').length,
      openParties: db.parties.filter((p) => !p.closed).length,
      openCases: db.cases.filter((c) => ['접수', '변론', '투표'].includes(c.status)).length,
      votingCases: db.cases.filter((c) => c.status === '투표').length,
      posts: db.posts.length,
    };
  });
}

async function listAdminLog() {
  return run((db) => db.log.map((l) => ({ id: l.id, at: l.at, by: l.by, action: l.action, target: l.target, detail: l.detail })));
}

// ───────── 예시 데이터 ─────────
// 예시 회원의 [최대 티어, 체감 티어]
const SEED_TIERS = {
  '모임장': ['마스터 이상', '플래티넘'], '증강장인': ['다이아몬드', '에메랄드'], '룬은쓰는법': ['플래티넘', '실버'],
  '탈주닌자': ['에메랄드', '브론즈'], '야식요정': ['골드', '다이아몬드'], '칼바람생존자': ['마스터 이상', '골드'],
  '반반치킨': ['플래티넘', '마스터 이상'], '노잼드립러': ['플래티넘', '언랭크'],
};

// 예시 내전 모집(정원 10, 예시 회원 전원 참석). 팀은 아직 안 나눈 상태.
function addCivilWarSeed(db, t = nowMs()) {
  const host = db.members.find((m) => m.nick === '모임장');
  if (!host) return;
  const others = ['증강장인', '룬은쓰는법', '탈주닌자', '야식요정', '칼바람생존자', '반반치킨', '노잼드립러']
    .map((n) => db.members.find((m) => m.nick === n)).filter(Boolean);
  db.parties.push({
    id: newId(db, 'pt'), kind: 'aram', mode: '내전', game: '증바람', title: '증바람 5대5 내전 - 팀은 현장에서 섞습니다',
    note: '인원이 모이면 팀을 랜덤으로 나누거나 티어 밸런스로 나눕니다. 지는 팀은 이긴 팀 증강 칭찬하기.',
    startsAt: iso(t + 20 * HOUR), slots: 10, hostId: host.id, memberIds: [host.id, ...others.map((m) => m.id)],
    closed: false, createdAt: iso(t - 2 * HOUR), teams: null,
  });
}

// 예전 저장 데이터를 새 모양으로 채운다(저장 키는 그대로). 바뀌었으면 true.
function migrate(db) {
  let ch = false;
  db.members.forEach((m, i) => {
    if (!m.peakTier || !m.feelTier) {
      const seed = m.id === `u${i + 1}` ? SEED_TIERS[m.nick] : null;   // 예시 회원이면 예시 값
      if (!m.peakTier) m.peakTier = seed ? seed[0] : m.tier;
      if (!m.feelTier) m.feelTier = seed ? seed[1] : m.tier;
      ch = true;
    }
  });
  for (const p of db.parties) {
    if (p.kind === 'aram' && !p.mode) { p.mode = '일반'; ch = true; }
    if (p.teams === undefined) { p.teams = null; ch = true; }
  }
  if (!Array.isArray(db.log)) { db.log = []; ch = true; }
  if (!db.migr) db.migr = {};
  if (!db.migr.civilWar) {
    addCivilWarSeed(db);
    db.migr.civilWar = true;
    ch = true;
  }
  return ch;
}

async function buildSeed() {
  const t = nowMs();
  const ago = (ms) => iso(t - ms);
  const db = {
    seq: 0, migr: { civilWar: true }, caseSeq: {}, members: [], parties: [], posts: [], comments: [], likes: [],
    cases: [], caseRecords: [], votes: [], memberRecords: [], log: [],
  };
  const PW = 'troll1234';
  const people = [
    ['모임장', 'admin', '다이아몬드', 30], ['증강장인', 'member', '플래티넘', 28], ['룬은쓰는법', 'member', '골드', 25],
    ['탈주닌자', 'member', '골드', 22], ['야식요정', 'member', '실버', 20], ['칼바람생존자', 'member', '에메랄드', 18],
    ['반반치킨', 'member', '플래티넘', 12], ['노잼드립러', 'member', '골드', 9],
  ];
  const ids = {};
  for (const [nick, role, tier, days] of people) {
    const [peakTier, feelTier] = SEED_TIERS[nick];
    const salt = randomHex(16);
    const m = {
      id: newId(db, 'u'), nick, role, tier, peakTier, feelTier, gender: nick === '야식요정' ? 'female' : 'male',
      joinedAt: ago(days * DAY), status: 'active', suspendedUntil: null, salt, hash: await hashPw(salt, PW),
    };
    db.members.push(m);
    ids[nick] = m.id;
  }
  const P = (nick) => ids[nick];

  const party = (kind, game, title, note, startH, slots, host, others, closed, createdAgoH) => {
    db.parties.push({
      id: newId(db, 'pt'), kind, game, title, note, startsAt: iso(t + startH * HOUR), slots, hostId: P(host),
      memberIds: [P(host), ...others.map(P)], closed, createdAt: ago(createdAgoH * HOUR), teams: null,
      ...(kind === 'aram' ? { mode: '일반' } : {}),
    });
  };
  party('aram', '증바람', '오늘 밤 10시 증바람 5판 달릴 분', '이기면 좋고 져도 좋고, 증강은 랜덤이라 책임은 주사위에게 있습니다.', 5, 5, '증강장인', ['룬은쓰는법', '야식요정'], false, 3);
  party('aram', '증바람', '초보 환영 증바람 - 증강 못 골라도 괜찮아요', '증강 3개 중에 제일 이상한 걸 고르는 분은 특별히 더 환영합니다.', 26, 5, '모임장', ['노잼드립러'], false, 6);
  party('aram', '증바람', '새벽 3시 증바람 (수면 포기자 한정)', '내일의 나에게 사과할 준비가 된 분만.', 14, 4, '탈주닌자', ['칼바람생존자', '반반치킨', '야식요정'], false, 20);
  addCivilWarSeed(db, t);
  party('game', '배틀그라운드', '스쿼드 치킨 사냥 - 이번엔 낙하 위치 합의하고 뜁시다', '낙하 위치는 가위바위보. 존 밖에서 파밍하는 분은 보호하지 않습니다.', 8, 4, '반반치킨', ['증강장인'], false, 5);
  party('game', '좀보이드', '3일 생존 도전 - 창문 판자 박는 담당 구함', '"일단 나가서 구경만 하자"고 말씀하시는 분은 사절입니다.', 30, 4, '야식요정', ['모임장', '룬은쓰는법'], false, 10);
  party('game', '배틀그라운드', '듀오 배그 (이미 마감, 치킨은 먹었습니다)', '', -20, 2, '노잼드립러', ['칼바람생존자'], true, 60);

  const post = (board, game, title, body, author, agoH, likers, comments) => {
    const id = newId(db, 'po');
    db.posts.push({ id, board, game, title, body, image: null, authorId: P(author), createdAt: ago(agoH * HOUR) });
    for (const l of likers) db.likes.push({ postId: id, userId: P(l) });
    comments.forEach(([n, text], i) => db.comments.push({
      id: newId(db, 'cm'), postId: id, authorId: P(n), body: text, createdAt: ago((agoH - 0.4 * (i + 1)) * HOUR),
    }));
  };
  post('game', '배틀그라운드', '자기장 밖에서 파밍하다가 치킨 놓친 이야기', '마지막 3명 남았을 때 "저 집 한 번만 더 털고 가자"고 했다가 자기장에 먹혔습니다. 팀원이 한참 말이 없더라고요. 반성합니다.', '반반치킨', 8, ['증강장인', '노잼드립러'], [['증강장인', '자기장이 제일 공정한 심판입니다'], ['반반치킨', '심판이 너무 일찍 호루라기를 불었어요']]);
  post('game', '배틀그라운드', '차량 박치기는 전략입니다', '차를 타고 박치기하는 건 의도된 플레이였습니다. 우리 편에게도 박은 건 의도가 아니었습니다.', '탈주닌자', 40, ['모임장'], []);
  post('game', '좀보이드', '첫날 밤에 라디오 켰다가 동네 좀비 다 모은 후기', '소리가 이렇게 멀리 퍼질 줄은 몰랐습니다. 지금은 2층에서 깡통을 세는 중입니다. 도움 환영.', '야식요정', 14, ['룬은쓰는법', '모임장', '반반치킨'], [['모임장', '라디오는 사람을 모읍니다. 좀비도 사람이라고 생각하나 봅니다.']]);

  // 사건 1: 선고 완료 (표 집계와 전과 기록까지)
  const c1 = {
    id: newId(db, 'c'), no: '2026트롤1', title: '증강 3연속 이상한 거 골라놓고 팀 탓한 사건',
    charge: '과도한 훈수 및 실력 비하',
    body: '증강 선택창에서 "작아지기", "거대화", "점프 스크롤"을 연달아 고르시더니, 3분 뒤 "우리 팀 딜이 없다"며 팀원 탓을 하셨습니다. 이상한 증강은 죄가 아니지만 패배의 책임을 남에게 넘기는 건 공지 위반입니다.',
    plaintiffId: P('칼바람생존자'), defendantId: P('증강장인'), status: '변론', createdAt: ago(9 * DAY), voteEndsAt: null, verdict: null,
  };
  const c2 = {
    id: newId(db, 'c'), no: '2026트롤2', title: '"잠깐 화장실"이라 말하고 40분째 안 돌아온 사건',
    charge: '고의적인 게임 방해',
    body: '3대 3 내전 중 "화장실 1분만"이라는 말을 남기고 잠수. 40분 뒤 접속창에 불이 켜졌으나 이미 게임은 끝나 있었습니다. 피고는 "치킨이 와서 그랬다"고 주장합니다.',
    plaintiffId: P('반반치킨'), defendantId: P('탈주닌자'), status: '변론', createdAt: ago(4 * DAY), voteEndsAt: null, verdict: null,
  };
  const c3 = {
    id: newId(db, 'c'), no: '2026트롤3', title: '재미없는 드립을 재미있다고 우긴 사건',
    charge: '기타',
    body: '채팅창에서 "이 정도면 개그맨 데뷔"라며 직접 지은 드립을 세 번 반복하고, 반응이 없자 "다들 센스가 없다"고 하셨습니다. 재미없는 드립은 처벌하지 않지만 강요는 별개라고 봅니다.',
    plaintiffId: P('야식요정'), defendantId: P('노잼드립러'), status: '변론', createdAt: ago(1 * DAY), voteEndsAt: null, verdict: null,
  };
  db.caseSeq['2026'] = 3;
  db.cases.push(c1, c2, c3);

  const rec = (c, type, side, author, body, agoMs, link = '') => db.caseRecords.push({
    id: newId(db, 'r'), caseId: c.id, type, side, authorId: P(author), body, link, image: null, createdAt: ago(agoMs),
  });
  rec(c1, 'statement', 'plaintiff', '칼바람생존자', '이상한 증강을 고른 건 죄가 아닙니다. 다만 "너네가 못해서 졌다"는 말은 죄입니다.', 8.8 * DAY);
  rec(c1, 'statement', 'defendant', '증강장인', '"점프 스크롤"은 전략이었고 팀 탓은 농담이었습니다. 농담이 길었을 뿐입니다.', 8.6 * DAY);
  rec(c1, 'evidence', 'plaintiff', '칼바람생존자', '채팅 기록 캡처: "솔직히 딜 없는 사람 둘 있음". 그 둘은 저와 반반치킨입니다.', 8.4 * DAY, 'https://example.com/chat-log');
  rec(c1, 'question', 'juror', '모임장', '농담이라면 상대가 불쾌감을 표현한 뒤에도 계속하셨나요?', 8 * DAY);
  rec(c1, 'answer', 'defendant', '증강장인', '두 번째부터는 불쾌해하신 걸 알았는데, 이미 흐름을 탔습니다. 죄송합니다.', 7.8 * DAY);
  rec(c2, 'statement', 'plaintiff', '반반치킨', '화장실 1분은 보통 1분입니다. 40분은 화장실이 아니라 여행입니다.', 3.8 * DAY);
  rec(c2, 'statement', 'defendant', '탈주닌자', '배달 오토바이 소리가 들려서 일단 나갔습니다. 치킨은 기다려주지 않습니다.', 3.6 * DAY);
  rec(c2, 'question', 'juror', '룬은쓰는법', '치킨 인증샷은 있나요? 이 부분이 사건의 핵심이라고 생각합니다.', 3.2 * DAY);
  rec(c3, 'statement', 'plaintiff', '야식요정', '재미없다는 건 괜찮은데, 웃어달라고 졸라서 판이 멈췄습니다.', 0.9 * DAY);
  rec(c3, 'statement', 'defendant', '노잼드립러', '재미없는 드립을 처벌하지 않는다고 해서 믿고 쳤습니다. 이건 함정수사입니다.', 0.7 * DAY);

  // 사건 1: 선고. 유효표 6 → 피고 유죄 4표(경범죄 3, 일반 범죄 1), 무죄 2표
  db.cases[0] = c1;
  const voteSpec1 = [
    ['모임장', 'defendant', '경범죄'], ['룬은쓰는법', 'defendant', '경범죄'], ['탈주닌자', 'defendant', '일반 범죄'],
    ['야식요정', 'defendant', '경범죄'], ['반반치킨', 'none', '무죄'], ['노잼드립러', 'none', '무죄'],
  ];
  for (const [n, g, s] of voteSpec1) db.votes.push({ caseId: c1.id, userId: P(n), guilty: g, sentence: s });
  c1.status = '투표';
  c1.voteEndsAt = ago(1 * DAY);
  finalize(db, c1);
  // 선고 시각은 마감 시각 무렵으로 맞춘다
  db.memberRecords.forEach((r) => { if (r.caseId === c1.id) r.date = ago(1 * DAY); });

  // 사건 2: 투표 중 (아직 2표, 마감은 30시간 뒤)
  c2.status = '투표';
  c2.voteEndsAt = iso(t + 30 * HOUR);
  db.votes.push({ caseId: c2.id, userId: P('야식요정'), guilty: 'defendant', sentence: '경범죄' });
  db.votes.push({ caseId: c2.id, userId: P('노잼드립러'), guilty: 'none', sentence: '무죄' });
  // 사건 3: 변론 중 (위 그대로)

  return db;
}

export const api = {
  me, signUp, signIn, signOut, onAuth, listMembers,
  listParties, createParty, joinParty, leaveParty, closeParty, saveTeams,
  listPosts, getPost, createPost, deletePost, toggleLike, addComment, listGames, uploadImage,
  listCases, getCase, fileCase, addRecord, setCaseStatus, castVote, closeVote,
  adminListMembers, adminUpdateMember, adminSetStatus, adminResetPassword, deleteParty, adminStats, listAdminLog,
};
