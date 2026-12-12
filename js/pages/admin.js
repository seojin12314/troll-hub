// #/admin 운영진 관리 화면 (CONTRACTS.md 3차 변경)
import { store, TIERS } from '../store.js';
import { esc, toast, openModal, timeAgo, fmtWhen, avatar, chip } from '../ui.js';

const PAGE = 12;
const TABS = [['members', '모임원'], ['parties', '모집'], ['posts', '글'], ['log', '운영 기록']];
const FILTERS = [['all', '전체'], ['active', '활동 중'], ['suspended', '정지'], ['banned', '추방'], ['admin', '운영진']];
const ymd = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };
const has = name => typeof store[name] === 'function';

const st = { tab: 'members', filter: 'all', q: '', shown: PAGE };

const tc = (label, val, color) => `<span class="chip ${color} pl-tchip"><i class="pl-tl">${esc(label)}</i>${esc(val || '미정')}</span>`;

function notReady(what) {
  return `<div class="empty"><b>${esc(what)} 준비 중이에요</b>저장소에 이 기능이 아직 안 들어왔어요. 조금만 기다려 주세요.</div>`;
}

function moreBtn(total) {
  return total > st.shown
    ? `<div class="ad-more"><button type="button" class="more" data-more>더 보기 (${total - st.shown}개 남음)</button></div>` : '';
}

/* ---------- 모임원 ---------- */
function memberRow(m) {
  const chips = [tc('현재', m.tier, 'gray'), tc('최대', m.peakTier || m.tier, 'gray'), tc('체감', m.feelTier || m.tier, 'pink')];
  if (m.role === 'admin') chips.push(chip('운영진', 'yellow'));
  if (m.status === 'banned') chips.push(chip('추방', 'red'));
  else if (m.status === 'suspended') chips.push(chip(m.suspendedUntil ? `정지 ~${ymd(m.suspendedUntil)}` : '정지', 'red'));
  const n = (m.records || []).length;
  if (n) chips.push(chip(`전과 ${n}범`, 'gray'));
  return `<div class="row ad-row">
    ${avatar(m.nick)}
    <div class="row-main">
      <div class="ad-name"><b>${esc(m.nick)}</b> <span class="meta">${m.gender === 'male' ? '남 · ' : m.gender === 'female' ? '여 · ' : ''}${ymd(m.joinedAt)} 가입</span></div>
      <div class="ad-chips">${chips.join('')}</div>
    </div>
    <button type="button" class="btn sm ghost" data-manage="${esc(m.id)}" aria-label="${esc(m.nick)} 관리">관리</button>
  </div>`;
}

function filterMembers(list) {
  const q = st.q.trim().toLowerCase();
  return list.filter(m => {
    if (q && !String(m.nick || '').toLowerCase().includes(q)) return false;
    if (st.filter === 'admin') return m.role === 'admin';
    if (st.filter === 'all') return true;
    return m.status === st.filter;
  });
}

function drawMembers(box, d, refresh) {
  box.innerHTML = `
    <div class="ad-tools">
      <div class="field ad-search"><label for="ad-q">닉네임 검색</label><input id="ad-q" class="input" type="search" placeholder="닉네임" value="${esc(st.q)}" autocomplete="off"></div>
      <div class="tabs ad-filters" role="group" aria-label="걸러 보기">${FILTERS.map(([k, l]) => `<button type="button" class="tab ${st.filter === k ? 'on' : ''}" data-f="${k}" aria-pressed="${st.filter === k}">${l}</button>`).join('')}</div>
    </div>
    <div id="ad-list"></div>`;
  const listBox = box.querySelector('#ad-list');
  const paint = () => {
    const list = filterMembers(d.members);
    listBox.innerHTML = list.length
      ? `<p class="meta ad-count">${list.length}명</p><div class="list">${list.slice(0, st.shown).map(memberRow).join('')}</div>${moreBtn(list.length)}`
      : `<div class="empty"><b>조건에 맞는 모임원이 없어요</b>검색어나 걸러 보기를 바꿔 보세요.</div>`;
    const more = listBox.querySelector('[data-more]');
    if (more) more.addEventListener('click', () => { st.shown += PAGE; paint(); });
    listBox.querySelectorAll('[data-manage]').forEach(b => b.addEventListener('click', () => {
      const m = d.members.find(x => x.id === b.dataset.manage);
      if (m) openManage(m, d.me, refresh);
    }));
  };
  box.querySelector('#ad-q').addEventListener('input', e => { st.q = e.target.value; st.shown = PAGE; paint(); });
  box.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => {
    st.filter = b.dataset.f; st.shown = PAGE;
    box.querySelectorAll('[data-f]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    paint();
  }));
  paint();
}

/* ---------- 관리 모달 ---------- */
function tierSelect(id, label, val) {
  const opts = TIERS.map(t => `<option value="${esc(t)}" ${t === val ? 'selected' : ''}>${esc(t)}</option>`).join('');
  return `<div class="field"><label for="${id}">${label}</label><select class="select" id="${id}" name="${id}">${opts}</select></div>`;
}

function openManage(m, me, refresh) {
  const self = !!me && me.id === m.id;
  const banned = m.status === 'banned';
  const susp = m.status === 'suspended';
  const el = document.createElement('div');
  el.className = 'ad-modal';
  el.innerHTML = `
    <p class="ad-law">징계는 원칙적으로 모임재판으로 합니다. 직접 조치는 모두에게 공개되는 운영 기록에 남습니다.</p>
    <div class="ad-who">${avatar(m.nick)}<div><b>${esc(m.nick)}</b><div class="meta">${banned ? '추방됨' : susp ? `활동 정지${m.suspendedUntil ? ' ~' + ymd(m.suspendedUntil) : ''}` : '활동 중'}${m.role === 'admin' ? ' · 운영진' : ''}</div></div></div>

    <section class="ad-sec"><h4 class="ad-h">티어 수정</h4>
      <div class="ad-3">${tierSelect('ad-t1', '현재', m.tier)}${tierSelect('ad-t2', '최대', m.peakTier || m.tier)}${tierSelect('ad-t3', '체감', m.feelTier || m.tier)}</div>
      <button type="button" class="btn sm primary" data-do="tier">티어 저장</button></section>

    <section class="ad-sec"><h4 class="ad-h">운영진</h4>
      <p class="hint">${m.role === 'admin' ? '지금 운영진입니다.' : '지금은 일반 모임원입니다.'} 마지막 운영진은 내릴 수 없어요.</p>
      <button type="button" class="btn sm ghost" data-do="role">${m.role === 'admin' ? '운영진 해제' : '운영진 지정'}</button></section>

    ${banned ? '' : `<section class="ad-sec"><h4 class="ad-h">활동 정지</h4>
      ${self ? '<p class="hint err">자기 자신은 정지할 수 없어요.</p>' : ''}
      <div class="ad-2"><div class="field"><label for="ad-days">기간</label><select class="select" id="ad-days"><option value="1">1일</option><option value="3">3일</option><option value="7" selected>7일</option><option value="30">30일</option><option value="custom">직접 입력</option></select></div>
        <div class="field" id="ad-dwrap" hidden><label for="ad-dn">일수 (1~365)</label><input class="input" id="ad-dn" type="number" min="1" max="365" inputmode="numeric" value="14"></div></div>
      <div class="field"><label for="ad-sr">사유 (필수)</label><input class="input" id="ad-sr" maxlength="100" placeholder="예: 광고 계정 확인됨"></div>
      <div class="ad-btns"><button type="button" class="btn sm danger" data-do="suspend" ${self ? 'disabled' : ''}>활동 정지</button>
        ${susp ? '<button type="button" class="btn sm ghost" data-do="unsuspend">정지 해제</button>' : ''}</div></section>`}

    <section class="ad-sec"><h4 class="ad-h">${banned ? '추방 복구' : '추방'}</h4>
      ${banned ? `<p class="hint">추방된 모임원입니다. 복구하면 활동 중으로 돌아가요.</p><button type="button" class="btn sm ghost" data-do="unban">추방 복구</button>`
      : `${self ? '<p class="hint err">자기 자신은 추방할 수 없어요.</p>' : ''}
        <div class="field"><label for="ad-br">사유 (필수)</label><input class="input" id="ad-br" maxlength="100" placeholder="예: 홍보 계정, 긴급 상황"></div>
        <div class="field"><label for="ad-bc">확인: 아래 칸에 <b>추방</b> 이라고 직접 입력</label><input class="input" id="ad-bc" autocomplete="off" placeholder="추방"></div>
        <button type="button" class="btn sm danger" data-do="ban" disabled>추방</button>`}</section>

    <section class="ad-sec"><h4 class="ad-h">비밀번호 초기화</h4>
      <div class="field"><label for="ad-pw">새 비밀번호 (6자 이상)</label><input class="input" id="ad-pw" type="text" autocomplete="off" maxlength="60" placeholder="새 비밀번호"></div>
      <button type="button" class="btn sm ghost" data-do="pw">비밀번호 바꾸기</button></section>`;

  const close = openModal({ title: `${m.nick} 관리`, body: el, actions: [{ label: '닫기', kind: 'ghost' }] });
  const $ = s => el.querySelector(s);
  const days = $('#ad-days');
  if (days) days.addEventListener('change', () => { $('#ad-dwrap').hidden = days.value !== 'custom'; });
  const bc = $('#ad-bc'), banBtn = $('[data-do=ban]');
  if (bc) bc.addEventListener('input', () => { banBtn.disabled = self || bc.value.trim() !== '추방'; });

  const actions = {
    tier: async () => { await store.adminUpdateMember(m.id, { tier: $('#ad-t1').value, peakTier: $('#ad-t2').value, feelTier: $('#ad-t3').value }); return '티어를 고쳤어요.'; },
    role: async () => { const to = m.role === 'admin' ? 'member' : 'admin'; await store.adminUpdateMember(m.id, { role: to }); return to === 'admin' ? '운영진으로 지정했어요.' : '운영진에서 내렸어요.'; },
    suspend: async () => {
      const n = days.value === 'custom' ? Number($('#ad-dn').value) : Number(days.value);
      if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error('정지 일수는 1~365일 사이로 적어 주세요.');
      const reason = $('#ad-sr').value.trim();
      if (reason.length < 2) throw new Error('정지 사유를 2자 이상 적어 주세요.');
      await store.adminSetStatus(m.id, { status: 'suspended', days: n, reason }); return `${n}일 정지했어요. 운영 기록에 남습니다.`;
    },
    unsuspend: async () => { await store.adminSetStatus(m.id, { status: 'active', reason: '정지 해제' }); return '정지를 풀었어요.'; },
    ban: async () => {
      const reason = $('#ad-br').value.trim();
      if (reason.length < 2) throw new Error('추방 사유를 2자 이상 적어 주세요.');
      if ($('#ad-bc').value.trim() !== '추방') throw new Error('확인 칸에 "추방"이라고 입력해 주세요.');
      await store.adminSetStatus(m.id, { status: 'banned', reason }); return '추방했어요. 운영 기록에 남습니다.';
    },
    unban: async () => { await store.adminSetStatus(m.id, { status: 'active', reason: '추방 복구' }); return '추방을 복구했어요.'; },
    pw: async () => {
      const pw = $('#ad-pw').value;
      if (pw.length < 6) throw new Error('비밀번호는 6자 이상이어야 해요.');
      await store.adminResetPassword(m.id, pw); return '비밀번호를 바꿨어요. 본인에게 따로 알려 주세요.';
    },
  };
  const need = { tier: 'adminUpdateMember', role: 'adminUpdateMember', suspend: 'adminSetStatus', unsuspend: 'adminSetStatus', ban: 'adminSetStatus', unban: 'adminSetStatus', pw: 'adminResetPassword' };
  el.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.do;
    if (!has(need[k])) { toast('이 기능은 아직 준비 중이에요.', 'err'); return; }
    b.disabled = true;
    try { const msg = await actions[k](); toast(msg); close(); refresh(); }
    catch (e) { toast(e.message || '앗, 뭔가 꼬였어요', 'err'); b.disabled = (k === 'ban' ? (self || bc.value.trim() !== '추방') : (k === 'suspend' && self)); }
  }));
}

/* ---------- 확인 모달 ---------- */
function confirmDanger(title, text, label, fn, refresh) {
  openModal({
    title, body: `<p>${text}</p><p class="hint">되돌릴 수 없고, 운영 기록에 남습니다.</p>`,
    actions: [{ label: '취소', kind: 'ghost' }, { label, kind: 'danger', onClick: async () => { await fn(); toast('처리했어요.'); refresh(); } }],
  });
}

/* ---------- 모집 ---------- */
function partyRow(p) {
  const n = (p.members || []).length;
  const state = p.closed ? chip('마감', 'gray') : n >= p.slots ? chip('만석', 'red') : chip('모집중', 'mint');
  const kind = p.kind === 'aram' ? chip(p.mode === '내전' ? '증바람 내전' : '증바람', 'pink') : chip(p.game || '종합게임', 'yellow');
  return `<div class="row ad-row">
    <div class="row-main">
      <div class="ad-name"><b>${esc(p.title)}</b></div>
      <div class="ad-chips">${kind}${state}</div>
      <div class="meta">방장 ${esc(p.host ? p.host.nick : '?')} · ${n}/${p.slots}명 · ${esc(fmtWhen(p.startsAt))} 출발</div>
    </div>
    <div class="ad-btns">${p.closed ? '' : `<button type="button" class="btn sm ghost" data-close="${esc(p.id)}">마감</button>`}<button type="button" class="btn sm danger" data-del="${esc(p.id)}">삭제</button></div>
  </div>`;
}

function drawParties(box, d, refresh) {
  const list = d.parties;
  box.innerHTML = list.length
    ? `<p class="meta ad-count">${list.length}개</p><div class="list">${list.slice(0, st.shown).map(partyRow).join('')}</div>${moreBtn(list.length)}`
    : `<div class="empty"><b>열린 모집이 하나도 없어요</b>다들 팀 짜기가 귀찮은 모양입니다.</div>`;
  wireMore(box, () => drawParties(box, d, refresh));
  box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await store.closeParty(b.dataset.close); toast('판을 닫았어요.'); refresh(); }
    catch (e) { toast(e.message || '앗, 뭔가 꼬였어요', 'err'); b.disabled = false; }
  }));
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    const p = list.find(x => x.id === b.dataset.del);
    if (!p) return;
    if (!has('deleteParty')) { toast('이 기능은 아직 준비 중이에요.', 'err'); return; }
    confirmDanger('모집 삭제', `"${esc(p.title)}" 모집을 삭제할까요?`, '삭제', () => store.deleteParty(p.id), refresh);
  }));
}

/* ---------- 글 ---------- */
function postRow(p) {
  return `<div class="row ad-row">
    <div class="row-main">
      <div class="ad-name"><b>${esc(p.title)}</b></div>
      <div class="ad-chips">${p.game ? chip(p.game, 'yellow') : ''}</div>
      <div class="meta">${esc(p.author ? p.author.nick : '?')} · ${esc(timeAgo(p.createdAt))}</div>
    </div>
    <div class="ad-btns"><a class="btn sm ghost" href="#/post/${encodeURIComponent(p.id)}">보기</a><button type="button" class="btn sm danger" data-del="${esc(p.id)}">삭제</button></div>
  </div>`;
}

function drawPosts(box, d, refresh) {
  const list = d.posts;
  box.innerHTML = list.length
    ? `<p class="meta ad-count">${list.length}개</p><div class="list">${list.slice(0, st.shown).map(postRow).join('')}</div>${moreBtn(list.length)}`
    : `<div class="empty"><b>글이 하나도 없어요</b>조용한 건 좋은 거죠. 아마도.</div>`;
  wireMore(box, () => drawPosts(box, d, refresh));
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    const p = list.find(x => x.id === b.dataset.del);
    if (p) confirmDanger('글 삭제', `"${esc(p.title)}" 글을 삭제할까요?`, '삭제', () => store.deletePost(p.id), refresh);
  }));
}

/* ---------- 운영 기록 ---------- */
export function logRow(l) {
  return `<div class="row ad-row ad-log">
    <div class="row-main">
      <div class="ad-chips">${chip(l.action, /추방|정지|삭제/.test(l.action) && !/해제|복구/.test(l.action) ? 'red' : 'gray')}<b>${esc(l.target || '')}</b></div>
      <div class="meta">${esc(l.by)} · ${esc(timeAgo(l.at))}</div>
      ${l.detail ? `<div class="ad-detail">${esc(l.detail)}</div>` : ''}
    </div>
  </div>`;
}

function drawLog(box, d) {
  const list = d.log;
  box.innerHTML = list.length
    ? `<div class="list">${list.slice(0, st.shown).map(logRow).join('')}</div>${moreBtn(list.length)}`
    : `<div class="empty"><b>아직 아무 조치도 없었습니다. 평화롭네요.</b>이 기록은 모임원 누구나 볼 수 있어요.</div>`;
  wireMore(box, () => drawLog(box, d));
}

function wireMore(box, again) {
  const more = box.querySelector('[data-more]');
  if (more) more.addEventListener('click', () => { st.shown += PAGE; again(); });
}

/* ---------- 현황 타일 ---------- */
function tiles(s) {
  const T = [
    ['모임원', s.members], ['활동 중', s.active], ['정지', s.suspended], ['추방', s.banned],
    ['운영진', s.admins], ['열린 모집', s.openParties],
    ['진행 중 재판', s.openCases, '#/court'], ['투표 중', s.votingCases, '#/court'],
  ];
  return `<div class="ad-tiles">${T.map(([l, v, href]) => {
    const inner = `<span class="ad-num">${Number.isFinite(Number(v)) ? Number(v) : '-'}</span><span class="ad-lab">${esc(l)}${href ? ' <span aria-hidden="true">→</span>' : ''}</span>`;
    return href ? `<a class="ad-tile link" href="${href}">${inner}</a>` : `<div class="ad-tile">${inner}</div>`;
  }).join('')}</div>`;
}

/* ---------- 렌더 ---------- */
export async function render(root) {
  let me = null;
  try { me = await store.me(); } catch { me = null; }
  if (!me || me.role !== 'admin') {
    root.innerHTML = `<div class="page"><div class="empty card sticker"><b>여긴 운영진만 들어올 수 있어요</b>문 앞에서 서성이면 트롤 의심받습니다.<br><a class="btn primary" href="#/">홈으로</a></div></div>`;
    return;
  }
  root.innerHTML = `<div class="page ad-page">
    <div class="page-head"><h1 class="title">운영진 관리</h1><p class="sub">징계는 원칙적으로 모임재판으로. 여기서 한 조치는 전부 운영 기록에 공개됩니다.</p></div>
    <div id="ad-stats"></div>
    <div class="tabs ad-tabs" role="tablist" aria-label="관리 항목">${TABS.map(([k, l]) => `<button type="button" class="tab ${st.tab === k ? 'on' : ''}" role="tab" data-tab="${k}" aria-selected="${st.tab === k}">${l}</button>`).join('')}</div>
    <div id="ad-body" aria-live="polite"><p class="meta">불러오는 중…</p></div></div>`;
  const refresh = () => render(root);
  root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    if (st.tab !== b.dataset.tab) { st.tab = b.dataset.tab; st.shown = PAGE; }
    refresh();
  }));

  const statsBox = root.querySelector('#ad-stats');
  if (has('adminStats')) {
    store.adminStats().then(s => { statsBox.innerHTML = tiles(s || {}); })
      .catch(e => { statsBox.innerHTML = `<p class="hint err">현황을 못 불러왔어요. ${esc(e.message || '')}</p>`; });
  } else statsBox.innerHTML = notReady('현황이');

  const box = root.querySelector('#ad-body');
  try {
    if (st.tab === 'members') {
      if (!has('adminListMembers')) { box.innerHTML = notReady('모임원 관리가'); return; }
      const members = await store.adminListMembers();
      drawMembers(box, { members, me }, refresh);
    } else if (st.tab === 'parties') {
      const [a, g] = await Promise.all([store.listParties({ kind: 'aram' }), store.listParties({ kind: 'game' })]);
      const parties = [...a, ...g].sort((x, y) => (x.closed - y.closed) || String(y.createdAt).localeCompare(String(x.createdAt)));
      drawParties(box, { parties }, refresh);
    } else if (st.tab === 'posts') {
      drawPosts(box, { posts: await store.listPosts({ board: 'game' }) }, refresh);
    } else {
      if (!has('listAdminLog')) { box.innerHTML = notReady('운영 기록이'); return; }
      drawLog(box, { log: await store.listAdminLog() });
    }
  } catch (e) {
    box.innerHTML = `<div class="empty"><b>목록이 도망갔어요</b>${esc(e.message || '잠시 후 다시 시도해 주세요.')}</div>`;
  }
}
