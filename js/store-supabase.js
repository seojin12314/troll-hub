// Supabase 구현. 판결·투표 마감·처벌·사건 번호·상태 변경은 전부 DB 함수(supabase/schema.sql)가 하고,
// 여기서는 호출과 모양 맞추기만 한다. 같은 API(CONTRACTS.md)를 local 구현과 똑같이 낸다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { CHARGES, SENTENCES, TIERS } from './store.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const fail = (msg) => { throw new Error(msg); };

// DB 오류를 화면에 보여줄 한국어 문구로 바꾼다. (함수가 던진 한국어 문구는 그대로 통과)
function friendly(error) {
  const msg = String(error?.message || '');
  if (/[가-힣]/.test(msg) && !/violates|policy|permission denied/i.test(msg)) return msg;
  if (/row-level security|permission denied|violates/i.test(msg)) return '지금은 할 수 없는 일이에요. (권한이 없거나 활동 정지·시간 마감 상태일 수 있어요)';
  if (/JWT|not authenticated/i.test(msg)) return '로그인이 필요해요.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return '서버에 연결할 수 없어요. 인터넷 상태를 확인해 주세요.';
  return '요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}
function ok(res) {
  if (res.error) throw new Error(friendly(res.error));
  return res.data;
}

// ───────── 닉네임 → 가짜 이메일 ─────────
// 닉네임(한글 가능)을 UTF-8 바이트의 16진수로 바꿔 "n<hex>@troll.local" 로 만든다.
// 닉네임은 최대 10자(한글 3바이트) → 로컬 파트 61자로, 이메일 규격(64자) 안에 들어간다.
const NICK_RE = /^[0-9A-Za-z가-힣_-]{2,10}$/;
const LOW_TIERS = ['아이언', '브론즈', '실버'];
function nickToEmail(nick) {
  const bytes = new TextEncoder().encode(nick.normalize('NFC').toLowerCase());
  return `n${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}@troll.local`;
}

// ───────── 회원 ─────────
function mapProfile(p) {
  if (!p) return null;
  let status = p.status;
  let until = p.suspended_until || null;
  if (status === 'suspended' && until && Date.parse(until) <= Date.now()) { status = 'active'; until = null; }
  return {
    id: p.id, nick: p.nick, role: p.role, tier: p.tier,
    peakTier: p.peak_tier || p.tier, feelTier: p.feel_tier || p.tier,
    joinedAt: p.joined_at, status, suspendedUntil: until,
  };
}
async function sessionUserId() {
  const { data } = await sb.auth.getSession();
  return data?.session?.user?.id || null;
}
async function requireUserId() {
  return (await sessionUserId()) || fail('로그인이 필요해요.');
}
async function fetchMe() {
  const id = await sessionUserId();
  if (!id) return null;
  await sb.rpc('release_suspensions');
  const p = ok(await sb.from('profiles').select('*').eq('id', id).maybeSingle());
  return mapProfile(p);
}
const me = fetchMe;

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

  // 같은 닉네임(대소문자 무시) 미리 확인. LIKE 특수문자(\ % _)는 이스케이프.
  const pattern = nick.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const dup = ok(await sb.from('profiles').select('id').ilike('nick', pattern).limit(1));
  if (dup.length) fail('이미 쓰는 닉네임이에요.');

  // 이메일 확인 없이 가입: 서버 함수가 계정을 만들고, 곧바로 로그인한다.
  const { error } = await sb.rpc('signup_member', {
    p_nick: nick, p_password: password, p_tier: tier, p_peak: peakTier, p_feel: feelTier, p_gender: g,
  });
  if (error) throw new Error(friendly(error));
  const { error: e2 } = await sb.auth.signInWithPassword({ email: nickToEmail(nick), password });
  if (e2) fail('가입은 됐어요. 로그인 탭에서 닉네임과 비밀번호로 로그인해 주세요.');
  return fetchMe();
}

async function signIn({ nick, password } = {}) {
  nick = String(nick ?? '').normalize('NFC').trim();
  password = String(password ?? '');
  if (!nick || !password) fail('닉네임과 비밀번호를 입력해 주세요.');
  if (!NICK_RE.test(nick)) fail('닉네임 또는 비밀번호가 맞지 않아요.');
  const { error } = await sb.auth.signInWithPassword({ email: nickToEmail(nick), password });
  if (error) {
    if (/Email not confirmed/i.test(error.message)) fail('이메일 확인이 켜져 있어 로그인할 수 없어요. 운영진에게 알려 주세요.');
    if (/Invalid login/i.test(error.message)) fail('닉네임 또는 비밀번호가 맞지 않아요.');
    throw new Error(friendly(error));
  }
  return fetchMe();
}

async function signOut() {
  await sb.auth.signOut();
}

// 로그인·로그아웃이 일어날 때만 부른다(처음 구독할 때는 부르지 않음 - local 과 동일).
function onAuth(cb) {
  const { data } = sb.auth.onAuthStateChange((event) => {
    if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED') return;
    // 콜백 안에서 바로 supabase 를 부르면 막히는 경우가 있어 한 템포 늦춘다.
    setTimeout(async () => {
      try { cb(await fetchMe()); } catch (e) { console.error(e); }
    }, 0);
  });
  return () => data.subscription.unsubscribe();
}

async function listMembers() {
  await sb.rpc('release_suspensions');
  const [profiles, records] = await Promise.all([
    sb.from('profiles').select('*').order('joined_at', { ascending: true }),
    sb.from('member_records').select('*').order('date', { ascending: false }),
  ]);
  const recs = ok(records);
  return ok(profiles).map((p) => ({
    ...mapProfile(p),
    records: recs.filter((r) => r.user_id === p.id)
      .map((r) => ({ caseId: r.case_id, caseNo: r.case_no, sentence: r.sentence, date: r.date })),
  }));
}

// ───────── 모집 ─────────
const PARTY_SELECT = '*, host:profiles!host_id(id,nick,tier,feel_tier), party_members(joined_at, user:profiles!user_id(id,nick,tier,feel_tier))';
const mapAttendee = (u) => ({ id: u.id, nick: u.nick, tier: u.tier, feelTier: u.feel_tier || u.tier });
function mapParty(r) {
  const members = [...(r.party_members || [])]
    .sort((a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at))
    .map((m) => mapAttendee(m.user));
  return {
    id: r.id, kind: r.kind, game: r.game, title: r.title, note: r.note, startsAt: r.starts_at, slots: r.slots,
    mode: r.kind === 'aram' ? (r.mode || '일반') : null,
    host: mapAttendee(r.host), members, closed: r.closed, createdAt: r.created_at,
    teams: r.teams ? { ...r.teams, at: new Date(r.teams.at).toISOString() } : null,
  };
}
async function getParty(id) {
  return mapParty(ok(await sb.from('parties').select(PARTY_SELECT).eq('id', id).single()));
}

async function listParties({ kind, game } = {}) {
  let q = sb.from('parties').select(PARTY_SELECT).order('closed', { ascending: true }).order('created_at', { ascending: false }).limit(200);
  if (kind) q = q.eq('kind', kind);
  if (game) q = q.eq('game', game);
  return ok(await q).map(mapParty);
}

async function createParty({ kind, game, title, note, startsAt, slots, mode } = {}) {
  await requireUserId();
  if (kind !== 'aram' && kind !== 'game') fail('모집 종류가 올바르지 않아요.');
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) fail('시작 시간을 올바르게 골라 주세요.');
  let pmode = null;
  let max = 20;
  if (kind === 'aram') {
    pmode = mode == null || mode === '' ? '일반' : mode;
    if (pmode !== '일반' && pmode !== '내전') fail('증바람 방식은 일반이나 내전 중에서 골라 주세요.');
    max = pmode === '내전' ? 10 : 5;
    if (slots == null || slots === '') slots = max;
  }
  slots = Number(slots);
  if (!Number.isInteger(slots) || slots < 2 || slots > max) {
    fail(kind === 'aram' ? `${pmode} 정원은 2~${max}명 사이로 정해 주세요.` : '정원은 2~20명 사이로 정해 주세요.');
  }
  const id = ok(await sb.rpc('create_party', {
    p_kind: kind, p_game: kind === 'aram' ? '증바람' : String(game ?? ''), p_title: String(title ?? ''),
    p_note: String(note ?? ''), p_starts_at: new Date(startsAt).toISOString(), p_slots: slots, p_mode: pmode,
  }));
  return getParty(id);
}
async function joinParty(id) { await requireUserId(); ok(await sb.rpc('join_party', { p_id: id })); return getParty(id); }
async function leaveParty(id) { await requireUserId(); ok(await sb.rpc('leave_party', { p_id: id })); return getParty(id); }
async function closeParty(id) { await requireUserId(); ok(await sb.rpc('close_party', { p_id: id })); return getParty(id); }

async function deleteParty(id) { await requireUserId(); ok(await sb.rpc('delete_party', { p_id: id })); return true; }

// 팀 결과 저장(방장·운영진은 DB 함수 save_teams 가 확인). 손님 이름 허용, 1~10자, 합쳐 2~10명, 중복 불가.
async function saveTeams(partyId, { a, b, method } = {}) {
  await requireUserId();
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
  ok(await sb.rpc('save_teams', { p_id: partyId, p_a: ta, p_b: tb, p_method: method }));
  return getParty(partyId);
}

// ───────── 글 ─────────
const POST_SELECT = '*, author:profiles!author_id(id,nick), post_likes(user_id)';
function mapPost(r, meId) {
  const likes = r.post_likes || [];
  const comments = r.comments || [];
  return {
    id: r.id, board: r.board, game: r.game, title: r.title, body: r.body, image: r.image || null,
    author: { id: r.author.id, nick: r.author.nick }, createdAt: r.created_at,
    likes: likes.length, likedByMe: !!meId && likes.some((l) => l.user_id === meId),
    commentCount: comments.length ? (comments[0].count ?? comments.length) : 0,
  };
}
function mapComment(c) {
  return { id: c.id, body: c.body, author: { id: c.author.id, nick: c.author.nick }, createdAt: c.created_at };
}

async function listPosts({ board, game } = {}) {
  const meId = await sessionUserId();
  let q = sb.from('posts').select(`${POST_SELECT}, comments(count)`).order('created_at', { ascending: false }).limit(200);
  if (board) q = q.eq('board', board);
  if (game) q = q.eq('game', game);
  return ok(await q).map((r) => mapPost(r, meId));
}

async function getPost(id) {
  const meId = await sessionUserId();
  const r = ok(await sb.from('posts')
    .select(`${POST_SELECT}, comments(id, body, created_at, author:profiles!author_id(id,nick))`)
    .eq('id', id)
    .order('created_at', { referencedTable: 'comments', ascending: true })
    .maybeSingle());
  if (!r) fail('글을 찾을 수 없어요.');
  const comments = (r.comments || []).map(mapComment);
  return { ...mapPost({ ...r, comments: [] }, meId), commentCount: comments.length, comments };
}

async function createPost({ board, game, title, body, image } = {}) {
  const uid = await requireUserId();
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
  const row = ok(await sb.from('posts')
    .insert({ board, game, title, body, image: image || null, author_id: uid })
    .select('id').single());
  return getPost(row.id);
}

async function deletePost(id) {
  await requireUserId();
  ok(await sb.rpc('delete_post', { p_id: id }));   // 남의 글을 운영진이 지우면 운영 기록이 DB 안에서 남는다
  return true;
}

async function toggleLike(id) {
  const uid = await requireUserId();
  const had = ok(await sb.from('post_likes').select('post_id').eq('post_id', id).eq('user_id', uid));
  if (had.length) ok(await sb.from('post_likes').delete().eq('post_id', id).eq('user_id', uid));
  else ok(await sb.from('post_likes').insert({ post_id: id, user_id: uid }));
  const all = ok(await sb.from('post_likes').select('user_id').eq('post_id', id));
  return { likes: all.length, likedByMe: !had.length };
}

async function addComment(postId, body) {
  const uid = await requireUserId();
  body = String(body ?? '').trim();
  if (!body) fail('댓글 내용을 입력해 주세요.');
  if (body.length > 1000) fail('댓글은 1000자까지예요.');
  const row = ok(await sb.from('comments')
    .insert({ post_id: postId, body, author_id: uid })
    .select('id, body, created_at, author:profiles!author_id(id,nick)').single());
  return mapComment(row);
}

const DEFAULT_GAMES = ['배틀그라운드', '좀보이드'];
async function listGames() {
  const [posts, parties] = await Promise.all([
    sb.from('posts').select('game').eq('board', 'game'),
    sb.from('parties').select('game').eq('kind', 'game'),
  ]);
  const map = new Map(DEFAULT_GAMES.map((g) => [g, { name: g, posts: 0, parties: 0 }]));
  const get = (g) => { if (!map.has(g)) map.set(g, { name: g, posts: 0, parties: 0 }); return map.get(g); };
  for (const p of ok(posts)) get(p.game).posts++;
  for (const p of ok(parties)) get(p.game).parties++;
  return [...map.values()];
}

// ───────── 사진 (storage 버킷 uploads, 내 폴더 <내 id>/ 아래) ─────────
async function uploadImage(file) {
  const uid = await requireUserId();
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
  const k = Math.min(1, 1000 / Math.max(src.width, src.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(src.width * k));
  canvas.height = Math.max(1, Math.round(src.height * k));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!blob) fail('사진을 줄이지 못했어요.');
  const rand = globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : String(Math.random()).slice(2);
  const path = `${uid}/${Date.now()}-${rand}.jpg`;
  const { error } = await sb.storage.from('uploads').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(friendly(error));
  return sb.storage.from('uploads').getPublicUrl(path).data.publicUrl;
}

// ───────── 재판 ─────────
// case_records 는 직접 읽지 못한다(질문자 익명). 사건만 읽고 기록은 case_records_view 함수로 따로 받는다.
const CASE_SELECT = '*, plaintiff:profiles!plaintiff_id(id,nick), defendant:profiles!defendant_id(id,nick)';

function mapRecord(x) {
  const base = {
    id: x.id, type: x.type, side: x.side, body: x.body, link: x.link || '', image: x.image || null, createdAt: x.created_at,
  };
  if (x.type !== 'question') return { ...base, author: { id: x.author_id, nick: x.author_nick } };
  const out = { ...base, author: { id: null, nick: `익명 배심원 ${x.anon_no}` }, anon: true };
  if (x.mine) out.mine = true;
  if (x.real_id) out.realAuthor = { id: x.real_id, nick: x.real_nick };
  return out;
}

function mapCase(r, count, mine, recs) {
  const records = (recs || [])
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map(mapRecord);
  return {
    id: r.id, no: r.no, title: r.title, charge: r.charge, body: r.body,
    plaintiff: { id: r.plaintiff.id, nick: r.plaintiff.nick }, defendant: { id: r.defendant.id, nick: r.defendant.nick },
    status: r.status, createdAt: r.created_at, voteEndsAt: r.vote_ends_at || null, records,
    voteCount: count || 0,
    myVote: mine ? { guilty: mine.guilty, sentence: mine.sentence } : null,
    verdict: r.status === '선고' ? r.verdict : null,
  };
}

// 투표 시간이 지난 사건은 누구나 마감을 부를 수 있다(DB 가 시각을 다시 확인한다).
async function closeExpired(rows) {
  const now = Date.now();
  const due = rows.filter((r) => r.status === '투표' && r.vote_ends_at && Date.parse(r.vote_ends_at) <= now);
  if (!due.length) return false;
  await Promise.all(due.map((r) => sb.rpc('close_vote', { p_case: r.id })));   // 실패해도 무시(서버 시계 기준이 아직이면 그대로)
  return true;
}

async function attach(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const uid = await sessionUserId();
  const [counts, recs, mine] = await Promise.all([
    sb.rpc('case_vote_counts', { p_ids: ids }),
    sb.rpc('case_records_view', { p_ids: ids }),
    uid ? sb.from('votes').select('case_id, guilty, sentence').in('case_id', ids).eq('user_id', uid) : { data: [], error: null },
  ]);
  const cmap = new Map(ok(counts).map((c) => [c.case_id, c.n]));
  const mmap = new Map(ok(mine).map((v) => [v.case_id, v]));
  const rmap = new Map();
  for (const x of ok(recs)) { if (!rmap.has(x.case_id)) rmap.set(x.case_id, []); rmap.get(x.case_id).push(x); }
  return rows.map((r) => mapCase(r, cmap.get(r.id), mmap.get(r.id), rmap.get(r.id)));
}

async function fetchCases(ids) {
  let q = sb.from('cases').select(CASE_SELECT).order('created_at', { ascending: false }).limit(200);
  if (ids) q = q.in('id', ids);
  let rows = ok(await q);
  if (await closeExpired(rows)) rows = ok(await q);
  return attach(rows);
}

async function listCases() {
  await sb.rpc('release_suspensions');
  return fetchCases();
}
async function getCase(id) {
  const [c] = await fetchCases([id]);
  return c || fail('사건을 찾을 수 없어요.');
}

async function fileCase({ title, charge, defendantId, body } = {}) {
  await requireUserId();
  if (!CHARGES.includes(charge)) fail('혐의를 골라 주세요.');
  const id = ok(await sb.rpc('file_case', {
    p_title: String(title ?? ''), p_charge: charge, p_defendant: defendantId, p_body: String(body ?? ''),
  }));
  return getCase(id);
}

async function addRecord(caseId, { type, body, link, image } = {}) {
  await requireUserId();
  ok(await sb.rpc('add_case_record', {
    p_case: caseId, p_type: type, p_body: String(body ?? ''), p_link: String(link ?? ''), p_image: image || null,
  }));
  return getCase(caseId);
}

async function setCaseStatus(caseId, status) {
  await requireUserId();
  ok(await sb.rpc('set_case_status', { p_case: caseId, p_status: status }));
  return getCase(caseId);
}

async function castVote(caseId, { guilty, sentence } = {}) {
  const uid = await requireUserId();
  if (!['plaintiff', 'defendant', 'none'].includes(guilty)) fail('판단(원고 유죄·피고 유죄·무죄)을 골라 주세요.');
  if (guilty === 'none') sentence = '무죄';
  else if (!SENTENCES.includes(sentence) || sentence === '무죄') fail('유죄라면 형량을 골라 주세요.');
  const { error } = await sb.from('votes')
    .upsert({ case_id: caseId, user_id: uid, guilty, sentence }, { onConflict: 'case_id,user_id' });
  if (error) {
    if (/row-level security|violates/i.test(error.message)) {
      fail('투표할 수 없어요. 투표 중인 사건이 아니거나, 시간이 끝났거나, 사건 당사자이거나, 활동 정지 중일 수 있어요.');
    }
    throw new Error(friendly(error));
  }
  return getCase(caseId);
}

async function closeVote(caseId) {
  await sb.rpc('release_suspensions');
  // 시간이 지났으면 로그인 없이도 마감 가능. 아직이면 DB 가 운영진인지 확인한다.
  ok(await sb.rpc('close_vote', { p_case: caseId }));
  return getCase(caseId);
}

// ───────── 운영진 관리 ─────────
// 운영진 확인과 운영 기록은 전부 DB 함수(admin_*)가 한다. 여기서는 값 모양만 먼저 검사해 한국어 문구를 낸다.
async function adminListMembers() {
  await requireUserId();
  const genders = ok(await sb.rpc('admin_genders'));   // 운영진이 아니면 '운영진만 할 수 있어요.'
  const g = new Map(genders.map((x) => [x.id, x.gender || null]));
  return (await listMembers()).map((m) => ({ ...m, gender: g.get(m.id) ?? null }));
}

async function adminUpdateMember(id, patch = {}) {
  await requireUserId();
  const { role, tier, peakTier, feelTier } = patch || {};
  if (role !== undefined && role !== 'admin' && role !== 'member') fail('권한 값이 올바르지 않아요.');
  for (const [label, v] of [['현재 티어', tier], ['최대 티어', peakTier], ['증바람 체감 티어', feelTier]]) {
    if (v !== undefined && !TIERS.includes(v)) fail(`${label} 값이 올바르지 않아요.`);
  }
  ok(await sb.rpc('admin_update_member', {
    p_id: id, p_role: role ?? null, p_tier: tier ?? null, p_peak: peakTier ?? null, p_feel: feelTier ?? null,
  }));
  const p = ok(await sb.from('profiles').select('*').eq('id', id).single());
  return mapProfile(p);
}

async function adminSetStatus(id, { status, days, reason } = {}) {
  await requireUserId();
  if (!['active', 'suspended', 'banned'].includes(status)) fail('상태 값이 올바르지 않아요.');
  let d = null;
  if (status === 'suspended') {
    d = Number(days);
    if (!Number.isInteger(d) || d < 1 || d > 365) fail('정지 기간은 1~365일 사이로 정해 주세요.');
  }
  const r = String(reason ?? '').trim();
  if (status !== 'active' && r.length < 2) fail('사유를 2자 이상 적어 주세요.');
  ok(await sb.rpc('admin_set_status', { p_id: id, p_status: status, p_days: d, p_reason: r }));
  const p = ok(await sb.from('profiles').select('*').eq('id', id).single());
  return mapProfile(p);
}

// 비밀번호는 클라이언트(공개 키)로는 바꿀 수 없다. 대시보드(Authentication > Users)에서 해야 한다.
async function adminResetPassword() {
  fail('비밀번호 초기화는 Supabase 대시보드에서 해 주세요.');
}

async function adminStats() {
  await requireUserId();
  const r = ok(await sb.rpc('admin_stats'));
  return {
    members: r.members, active: r.active, suspended: r.suspended, banned: r.banned, admins: r.admins,
    openParties: r.openParties, openCases: r.openCases, votingCases: r.votingCases, posts: r.posts,
  };
}

async function listAdminLog() {
  const rows = ok(await sb.from('admin_log').select('*').order('at', { ascending: false }).limit(500));
  return rows.map((l) => ({ id: l.id, at: l.at, by: l.by_nick, action: l.action, target: l.target, detail: l.detail }));
}

export const api = {
  me, signUp, signIn, signOut, onAuth, listMembers,
  listParties, createParty, joinParty, leaveParty, closeParty, saveTeams,
  listPosts, getPost, createPost, deletePost, toggleLike, addComment, listGames, uploadImage,
  listCases, getCase, fileCase, addRecord, setCaseStatus, castVote, closeVote,
  adminListMembers, adminUpdateMember, adminSetStatus, adminResetPassword, deleteParty, adminStats, listAdminLog,
};
