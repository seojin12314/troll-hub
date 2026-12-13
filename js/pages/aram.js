// 증바람 화면 + 놀이터 공용 부품(games.js가 가져다 씀)
import { store } from '../store.js';
import { esc, toast, openModal, timeAgo, fmtWhen, nav, needLogin, avatar, chip, linkify } from '../ui.js';
import { openShuffle, replayShuffle } from '../shuffle.js';

const PAGE = 8;
const tabMemory = {}; // 화면별로 마지막에 본 탭 기억 (다시 그려도 유지)

function pad(n) { return String(n).padStart(2, '0'); }
function toLocalInput(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function html2el(s) {
  const t = document.createElement('template');
  t.innerHTML = s.trim();
  return t.content.firstElementChild;
}
async function guard(fn) {
  if (!(await needLogin())) return false;
  try { await fn(); return true; }
  catch (e) { toast(e.message || '앗, 뭔가 꼬였어요. 다시 해봐요.', 'err'); return false; }
}

/* ---------- 모집 카드 ---------- */
// 티어 칩: 라벨(현재/최대/체감) + 값. 값이 없으면 '미정'
export function tierChip(label, val, color = 'gray') {
  return `<span class="chip ${color} pl-tchip"><i class="pl-tl">${esc(label)}</i>${esc(val || '미정')}</span>`;
}
function seatHtml(m, p) {
  const host = !!(p.host && m.id === p.host.id);
  return `<div class="pl-seat2${host ? ' is-host' : ''}" title="${esc(m.nick)}${host ? ' (방장)' : ''}">${avatar(m.nick, true)}<span class="pl-seat2-n">${esc(m.nick)}</span>${host ? '<span class="pl-crown">방장</span>' : ''}</div>`;
}
const emptySeat = '<div class="pl-seat2 is-empty"><span class="pl-seat2-q">?</span><span class="pl-seat2-n">빈 자리</span></div>';

function openRoster(p) {
  const members = p.members || [];
  const isAram = p.kind === 'aram';
  const rows = members.map(m => {
    const host = !!(p.host && m.id === p.host.id);
    return `<div class="pl-rrow">${avatar(m.nick)}
      <div class="pl-rmain"><div class="pl-rnick">${esc(m.nick)}${host ? ' ' + chip('방장', 'yellow') : ''}</div>
        <div class="pl-rchips">${tierChip('현재', m.tier)}${isAram ? tierChip('체감', m.feelTier || m.tier, 'pink') : ''}</div></div></div>`;
  }).join('');
  const left = Math.max(0, p.slots - members.length);
  openModal({
    title: `참석자 ${members.length}명`,
    body: `<p class="meta" style="margin:0 0 10px">${esc(p.title)}${p.mode === '내전' ? ' · 내전 5 대 5' : ''}</p>
      <div class="pl-roster">${rows || '<p class="meta">아직 아무도 없어요.</p>'}</div>
      <p class="pl-rleft">${left ? `빈 자리 <b class="pl-num">${left}</b>개` : '빈 자리 없음. 만석입니다.'}</p>`,
    actions: [{ label: '닫기', kind: 'ghost' }],
  });
}

export function partyCard(p, me, o = {}) {
  const members = p.members || [];
  const slots = p.slots || members.length;
  const full = members.length >= slots;
  const joined = !!me && members.some(m => m.id === me.id);
  const isHost = !!me && p.host && p.host.id === me.id;
  const isAdmin = !!me && me.role === 'admin';
  const canClose = isHost || isAdmin;
  const war = p.kind === 'aram' && p.mode === '내전';
  const n = Math.max(slots, members.length);
  const seats = [];
  for (let i = 0; i < n; i++) seats.push(members[i] ? seatHtml(members[i], p) : emptySeat);
  const seatBox = war && n >= 6
    ? `<div class="pl-war-rows"><div class="pl-war-row">${seats.slice(0, 5).join('')}</div><div class="pl-war-div" aria-hidden="true"><span>5 : 5</span></div><div class="pl-war-row">${seats.slice(5, 10).join('')}</div></div>`
    : `<div class="pl-roster-seats">${seats.join('')}</div>`;
  const state = p.closed ? chip('마감', 'gray') : full ? chip('만석', 'red') : chip('모집중', 'mint');
  const gameChip = o.showGame && p.game ? chip(esc(p.game), 'yellow') : '';
  const warChip = war ? '<span class="chip red pl-warchip">내전</span>' : '';
  let btns = '';
  if (!p.closed) {
    if (joined) btns += `<button class="btn sm ghost" data-act="leave">빠지기</button>`;
    else if (!full) btns += `<button class="btn sm primary" data-act="join">참여</button>`;
    if (canClose) btns += `<button class="btn sm danger" data-act="close">마감</button>`;
  }
  const canShuffle = p.kind === 'aram' && members.length >= 2 && (isHost || isAdmin);
  if (canShuffle) btns = `<button class="btn sm pl-shufbtn" data-act="shuffle">${p.teams ? '다시 섞기' : '팀 섞기'}</button>` + btns;
  const t = p.teams && Array.isArray(p.teams.a) && Array.isArray(p.teams.b) ? p.teams : null;
  const teamBox = t ? `
      <div class="pl-teams">
        <div class="pl-team a"><b>A팀</b><span>${t.a.map(x => `<i>${esc(x)}</i>`).join('')}</span></div>
        <div class="pl-team b"><b>B팀</b><span>${t.b.map(x => `<i>${esc(x)}</i>`).join('')}</span></div>
        <div class="pl-teams-foot"><span class="meta">${t.by ? esc(t.by) + '님이 ' : ''}${t.at ? esc(timeAgo(t.at)) + ' ' : ''}확정${t.count > 1 ? ` · <b class="pl-recount">${Number(t.count)}번째 섞기</b>` : ''}</span><button class="btn sm ghost" data-act="replay">연출 다시 보기</button></div>
      </div>` : '';
  const el = html2el(`
    <article class="card sticker pl-card ${p.closed ? 'is-closed' : ''} ${full && !p.closed ? 'is-full' : ''} ${war ? 'is-war' : ''}" style="--i:${o.index || 0}">
      <div class="pl-card-top">
        <h3 class="h3 pl-card-title">${esc(p.title)}</h3>
        <div class="pl-chips">${warChip}${gameChip}${state}</div>
      </div>
      <div class="pl-when"><span class="pl-when-lab">출발</span> ${esc(fmtWhen(p.startsAt))}</div>
      ${seatBox}
      ${p.note ? `<p class="pl-note">“${esc(p.note)}”</p>` : ''}
      ${teamBox}
      <div class="pl-foot">
        <span class="meta">방장 <b>${esc(p.host ? p.host.nick : '?')}</b> · <button type="button" class="pl-who" data-act="who" aria-label="참석자 ${members.length}명 명단 보기">참석자 <span class="pl-count">${members.length}/${slots}</span>명</button></span>
        <span class="pl-btns">${btns}</span>
      </div>
      ${full && !p.closed ? '<div class="pl-fullstamp" aria-hidden="true">만석</div>' : ''}
    </article>`);
  el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    if (act === 'who') { openRoster(p); return; }
    if (act === 'replay') { replayShuffle(p); return; }
    if (act === 'shuffle') {
      if (!(await needLogin())) return;
      openShuffle(p, { onSaved: () => o.onChange && o.onChange() });
      return;
    }
    b.disabled = true;
    const ok = await guard(async () => {
      if (act === 'join') { await store.joinParty(p.id); toast('자리 하나 차지했어요. 도망 금지.'); }
      else if (act === 'leave') { await store.leaveParty(p.id); toast('빠졌어요. 다음엔 꼭 같이 해요.'); }
      else { await store.closeParty(p.id); toast('판을 닫았어요.'); }
    });
    if (ok) o.onChange && o.onChange(); else b.disabled = false;
  }));
  return el;
}

/* ---------- 글 목록 한 줄 ---------- */
export function postRow(p, o = {}) {
  const a = html2el(`
    <a class="row pl-post" href="#/post/${encodeURIComponent(p.id)}" style="--i:${o.index || 0}">
      <div class="row-main">
        <div class="pl-post-title">${o.showGame && p.game ? chip(esc(p.game), 'yellow') + ' ' : ''}${esc(p.title)}</div>
        <div class="meta">${esc(p.author ? p.author.nick : '?')} · ${esc(timeAgo(p.createdAt))} · 좋아요 <span class="pl-num">${p.likes || 0}</span> · 댓글 <span class="pl-num">${p.commentCount || 0}</span></div>
      </div>
      ${p.image ? `<div class="row-side"><img class="pl-thumb" src="${esc(p.image)}" alt="" loading="lazy"></div>` : ''}
    </a>`);
  return a;
}

/* ---------- 모달: 판 열기 ---------- */
function gameField(games, current) {
  const names = games.slice();
  if (current && !names.includes(current)) names.push(current);
  return `
    <div class="field"><label>게임</label>
      <select class="select" name="gameSel">
        ${names.map(n => `<option value="${esc(n)}" ${n === current ? 'selected' : ''}>${esc(n)}</option>`).join('')}
        <option value="__new" ${names.length ? '' : 'selected'}>직접 입력…</option>
      </select>
      <input class="input" name="gameNew" maxlength="30" placeholder="게임 이름" style="display:none;margin-top:8px">
    </div>`;
}
function wireGameField(form) {
  const sel = form.elements.gameSel, inp = form.elements.gameNew;
  if (!sel) return;
  const sync = () => { inp.style.display = sel.value === '__new' ? '' : 'none'; };
  sel.addEventListener('change', sync); sync();
}
function readGame(form) {
  const sel = form.elements.gameSel;
  if (!sel) return undefined;
  const g = sel.value === '__new' ? form.elements.gameNew.value.trim() : sel.value;
  if (!g) throw new Error('게임 이름을 알려주세요.');
  return g;
}
function modalForm(title, formHtml, submitLabel, onSubmit, wire) {
  const form = html2el(`<form class="stack pl-form" novalidate>${formHtml}
    <div class="pl-form-foot"><button type="button" class="btn ghost" data-cancel>취소</button><button class="btn primary" type="submit">${esc(submitLabel)}</button></div></form>`);
  const close = openModal({ title, body: form, actions: [] });
  wire && wire(form);
  form.querySelector('[data-cancel]').addEventListener('click', () => close());
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    const ok = await guard(() => onSubmit(form));
    if (ok) close(); else btn.disabled = false;
  });
  return close;
}

export async function openPartyModal({ kind, game, games, maxSlots, defaultSlots, onDone }) {
  if (!(await needLogin())) return;
  const start = new Date(Date.now() + 30 * 60 * 1000);
  const aram = kind === 'aram';
  const opts = (max, def) => { const o = []; for (let n = 2; n <= max; n++) o.push(`<option value="${n}" ${n === def ? 'selected' : ''}>${n}명</option>`); return o.join(''); };
  const html = `
    ${games ? gameField(games, game) : ''}
    ${aram ? `<div class="field"><span class="lab" id="pm-l">종류</span>
      <div class="radios pl-kinds" role="radiogroup" aria-labelledby="pm-l">
        <label><input type="radio" name="mode" value="일반" checked><span>일반 (2~5명)</span></label>
        <label><input type="radio" name="mode" value="내전"><span>내전 (5 대 5)</span></label>
      </div><div class="hint" data-modehint>가볍게 같이 한 판. 정원은 5명까지.</div></div>` : ''}
    <div class="field"><label>제목</label><input class="input" name="title" maxlength="40" placeholder="예: 이상한 증강 모아서 한 판"></div>
    <div class="field"><label>시작 시각</label><input class="input" type="datetime-local" name="when" value="${toLocalInput(start)}"></div>
    <div class="field"><label>인원 (나 포함)</label><select class="select" name="slots">${opts(aram ? 5 : maxSlots, aram ? 5 : defaultSlots)}</select></div>
    <div class="field"><label>한마디</label><textarea class="textarea" name="note" rows="2" maxlength="120" placeholder="예: 잘 못해도 됩니다. 웃을 준비만."></textarea></div>`;
  modalForm('판 열기', html, '판 열기', async form => {
    const title = form.elements.title.value.trim();
    if (!title) throw new Error('판 제목이 비었어요. 한 줄만 적어줘요.');
    const t = new Date(form.elements.when.value);
    if (isNaN(t)) throw new Error('시작 시각을 골라주세요.');
    const data = { kind, title, note: form.elements.note.value.trim(), startsAt: t.toISOString(), slots: Number(form.elements.slots.value) };
    if (aram) data.mode = form.elements.mode.value === '내전' ? '내전' : '일반';
    const g = readGame(form);
    data.game = g !== undefined ? g : (aram ? '증바람' : game);
    if (aram) data.game = '증바람';
    await store.createParty(data);
    toast(data.mode === '내전' ? '내전 열렸어요. 열 명 모아서 5 대 5, 가시죠.' : '판 열렸어요. 사람이 모이길 기도합시다.');
    onDone && onDone(data.game);
  }, form => {
    wireGameField(form);
    if (!aram) return;
    const hint = form.querySelector('[data-modehint]');
    const sel = form.elements.slots;
    const sync = () => {
      const war = form.elements.mode.value === '내전';
      sel.innerHTML = opts(war ? 10 : 5, war ? 10 : 5);
      hint.textContent = war ? '내전은 5 대 5. 정원은 10명까지, 기본 10명이에요.' : '가볍게 같이 한 판. 정원은 5명까지.';
    };
    form.querySelectorAll('[name=mode]').forEach(r => r.addEventListener('change', sync));
  });
}

/* ---------- 모달: 글쓰기 ---------- */
export async function openPostModal({ board, game, games, onDone }) {
  if (!(await needLogin())) return;
  const html = `
    ${games ? gameField(games, game) : ''}
    <div class="field"><label>제목</label><input class="input" name="title" maxlength="60" placeholder="제목"></div>
    <div class="field"><label>내용</label><textarea class="textarea" name="body" rows="6" maxlength="3000" placeholder="썰이든 자랑이든 한탄이든, 편하게."></textarea></div>
    <div class="field"><label>사진 (1장, 선택)</label><input class="input" type="file" name="image" accept="image/*"><div class="hint">증거 사진은 환영, 남의 얼굴은 동의받고.</div></div>`;
  modalForm('글쓰기', html, '올리기', async form => {
    const title = form.elements.title.value.trim();
    const body = form.elements.body.value.trim();
    if (!title) throw new Error('제목이 없어요.');
    if (!body) throw new Error('내용이 없어요. 한 줄이라도.');
    let image = '';
    const f = form.elements.image.files[0];
    if (f) image = await store.uploadImage(f);
    const g = readGame(form);
    const data = { board, title, body, image, game: board === 'aram' ? '증바람' : g };
    const created = await store.createPost(data);
    toast('올렸어요.');
    onDone && onDone(data.game, created);
  }, wireGameField);
}

/* ---------- 탭 + 목록 (증바람·종합게임 공용) ---------- */
// o: {key, kind, board, game(필터 or undefined), games(names or null), maxSlots, defaultSlots,
//     showGame, partyEmpty:[문구,버튼], postEmpty:[문구,버튼]}
export async function renderBoard(el, o) {
  const me = await store.me().catch(() => null);
  if (!el?.isConnected) return;
  const query = new URLSearchParams(location.hash.split('?')[1]);
  const start = query.get('new');
  if (start || query.has('tab')) {
    tabMemory[o.key] = (start || query.get('tab')) === 'post' ? 'post' : 'party';
    history.replaceState(null,'',location.hash.split('?')[0]);
  }
  const tab = o.noPosts ? 'party' : (tabMemory[o.key] || 'party');
  el.innerHTML = `
    ${o.noPosts ? `<div class="pl-tabs pl-tabs-solo"><h2 class="h2 pl-solo-h">같이 할 사람</h2><span class="pl-tabs-gap"></span><button class="btn primary sm" data-new>판 열기</button></div>` : `<div class="tabs pl-tabs" role="tablist">
      <button class="tab ${tab === 'party' ? 'on' : ''}" role="tab" data-tab="party" aria-selected="${tab === 'party'}">같이 할 사람</button>
      <button class="tab ${tab === 'post' ? 'on' : ''}" role="tab" data-tab="post" aria-selected="${tab === 'post'}">${o.postTab || '글'}</button>
      <span class="pl-tabs-gap"></span>
      <button class="btn primary sm" data-new>${tab === 'party' ? '판 열기' : '글쓰기'}</button>
    </div>`}
    <div class="pl-body" aria-live="polite"><p class="meta pl-loading">불러오는 중…</p></div>`;
  const body = el.querySelector('.pl-body');
  const refresh = () => renderBoard(el, o);
  el.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    tabMemory[o.key] = b.dataset.tab; refresh();
  }));
  const gameNames = async () => o.games ? (await store.listGames().catch(() => [])).map(g => g.name) : null;
  const goNew = async () => {
    if (!me && !needLogin(location.hash.split('?')[0] + '?new=' + tab)) return;
    const names = await gameNames();
    if (!el.isConnected) return;
    if (tab === 'party') openPartyModal({ kind: o.kind, game: o.game, games: names, maxSlots: o.maxSlots, defaultSlots: o.defaultSlots, onDone: g => o.onWritten ? o.onWritten(g) : refresh() });
    else openPostModal({ board: o.board, game: o.game, games: names, onDone: (g, created) => o.onWritten ? o.onWritten(g) : refresh() });
  };
  el.querySelector('[data-new]').addEventListener('click', goNew);

  if (start && el.isConnected) goNew();
  const empty = ([msg, label]) => {
    const d = html2el(`<div class="empty pl-empty-box"><p>${esc(msg)}</p><button class="btn primary">${esc(label)}</button></div>`);
    d.querySelector('button').addEventListener('click', goNew);
    return d;
  };

  try {
    const q = { game: o.game };
    if (tab === 'party') {
      const parties = await store.listParties({ kind: o.kind, ...q });
      body.innerHTML = '';
      const list = parties.filter(p=>!p.closed);
      const past = parties.filter(p=>p.closed);
      if (past.length) {
        const archive = html2el(`<details class="past"><summary>마감된 판 ${past.length}개</summary><div class="pl-cards"></div></details>`);
        body.after(archive);
        archive.addEventListener('toggle', () => {
          if (!archive.open || archive.querySelector('article')) return;
          pageList(archive,archive.querySelector('.pl-cards'),past,(p,i)=>partyCard(p,me,{index:i,showGame:o.showGame,onChange:refresh}));
        });
      }
      if (!list.length) { body.appendChild(empty(o.partyEmpty)); return; }
      const wrap = html2el('<div class="pl-cards"></div>');
      body.appendChild(wrap);
      pageList(body, wrap, list, (p, i) => partyCard(p, me, { index: i, showGame: o.showGame, onChange: refresh }));
    } else {
      const list = await store.listPosts({ board: o.board, ...q });
      body.innerHTML = '';
      if (!list.length) { body.appendChild(empty(o.postEmpty)); return; }
      const wrap = html2el('<div class="list pl-posts"></div>');
      body.appendChild(wrap);
      pageList(body, wrap, list, (p, i) => postRow(p, { index: i, showGame: o.showGame }));
    }
  } catch (e) {
    body.innerHTML = `<div class="empty"><p>불러오다 넘어졌어요. ${esc(e.message || '')}</p></div>`;
    const b = html2el('<button class="btn ghost">다시 불러오기</button>');
    b.addEventListener('click', refresh); body.firstElementChild.appendChild(b);
  }
}

function pageList(host, wrap, list, make) {
  let shown = 0;
  const more = html2el('<button class="more btn ghost block">더 보기</button>');
  const draw = () => {
    const next = list.slice(shown, shown + PAGE);
    next.forEach((p, i) => wrap.appendChild(make(p, i)));
    shown += next.length;
    if (shown >= list.length) more.remove();
    else { more.textContent = `더 보기 (${list.length - shown})`; host.appendChild(more); }
  };
  more.addEventListener('click', draw);
  draw();
}

/* ---------- #/aram ---------- */
export async function render(root) {
  root.innerHTML = `
    <div class="page pl-page">
      <header class="page-head pl-head">
        <h1 class="title pl-bigtitle">증바람</h1><a class="btn shuffle-link" href="#/shuffle">팀 섞기</a>
        <p class="sub">이상한 증강을 고르는 것은 죄가 아닙니다. 판도 열고, 내전도 열고, 팀도 섞어요.</p>
        <span class="kk pl-kk" aria-hidden="true">ㅋㅋㅋㅋ</span>
      </header>
      <div class="pl-board"></div>
    </div>`;
  await renderBoard(root.querySelector('.pl-board'), {
    key: 'aram', kind: 'aram', board: 'aram', maxSlots: 5, defaultSlots: 5,
    noPosts: true,
    partyEmpty: ['아직 아무도 없어요. 첫 판 열어주실 분? 내전도 환영입니다.', '판 열기']
  });
}
