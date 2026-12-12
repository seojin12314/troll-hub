// 해시 라우터 · 머리말 · 탭 바
import { store } from './store.js';
import { esc, toast, ready } from './ui.js';

const MENU = [
  { key: 'aram', label: '증바람', short: '증', href: '#/aram' },
  { key: 'games', label: '종합게임', short: '겜', href: '#/games' },
  { key: 'court', label: '재판소', short: '판', href: '#/court' },
  { key: 'members', label: '모임원', short: '원', href: '#/members' },
  { key: 'rules', label: '공지', short: '규', href: '#/rules' },
];

const ADMIN_MENU = { key: 'admin', label: '관리', short: '관', href: '#/admin' };

const $app =document.getElementById('app');
const $top = document.getElementById('top');
const $tabbar = document.getElementById('tabbar');

function parse() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  const parts = raw.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  return parts;
}

function resolve(parts) {
  const [head, ...rest] = parts;
  switch (head) {
    case undefined: return { mod: 'home', params: [], key: '' };
    case 'rules': case 'login': case 'members': case 'aram': case 'games': case 'post': case 'admin':
      return { mod: head, params: rest, key: head };
    case 'court':
      if (rest[0] === 'new') return { mod: 'case-new', params: [], key: 'court' };
      if (rest[0]) return { mod: 'case', params: rest, key: 'court' };
      return { mod: 'court', params: [], key: 'court' };
    default: return { mod: null, params: [], key: '' };
  }
}

let me = null;
let token = 0;

function drawHead(key) {
  const menu = me && me.role === 'admin' ? [...MENU, ADMIN_MENU] : MENU;
  const nav = menu.map(m => `<a href="${m.href}" class="${m.key === key ? 'on' : ''}"${m.key === key ? ' aria-current="page"' : ''}>${m.label}</a>`).join('');
  const who = me
    ? `<span class="nick" title="${esc(me.nick)}">${esc(me.nick)}</span>${me.role === 'admin' ? '<span class="chip yellow">운영진</span>' : ''}<button type="button" class="btn ghost sm" id="logout">로그아웃</button>`
    : `<a class="btn primary sm" href="#/login">로그인</a>`;
  $top.innerHTML = `<div class="head-in"><a class="brand" href="#/" aria-label="TROLL 홈">TROLL</a><nav class="nav" aria-label="메뉴">${nav}</nav><div class="who">${who}</div></div>`;
  $tabbar.classList.toggle('has-admin', menu.length > MENU.length);
  $tabbar.innerHTML = menu.map(m => `<a href="${m.href}" class="${m.key === key ? 'on' : ''}"><b aria-hidden="true">${m.short}</b>${m.label}</a>`).join('');
  const lo = document.getElementById('logout');
  if (lo) lo.addEventListener('click', async () => {
    try { await store.signOut(); toast('로그아웃했어요. 또 오세요, 트롤 대기 중입니다'); location.hash = '#/'; }
    catch (e) { toast(e.message || '로그아웃이 말을 안 듣네요', 'err'); }
  });
}

function oops(err) {
  const msg = err && err.message ? err.message : String(err || '');
  $app.innerHTML = `<div class="page"><div class="oops card sticker">
    <div class="big">앗</div>
    <h1 class="h2">화면이 던졌습니다</h1>
    <p class="meta">롤에서도 이런 건 보통 팀원 탓이죠. 이번엔 우리 탓 같아요.<br>새로고침하거나 홈으로 돌아가서 한 번만 더 시도해 주세요.</p>
    ${msg ? `<pre>${esc(msg)}</pre>` : ''}
    <p><a class="btn primary" href="#/">홈으로 도망가기</a> <button type="button" class="btn ghost" id="retry">다시 시도</button></p>
  </div></div>`;
  const r = document.getElementById('retry');
  if (r) r.addEventListener('click', () => route());
}

function notFound() {
  $app.innerHTML = `<div class="page"><div class="empty"><b>이 주소는 존재하지 않아요</b>길을 잃은 건 인성 문제가 아니라 주소 문제입니다.<br><a class="btn primary" href="#/">홈으로</a></div></div>`;
}

async function route() {
  const my = ++token;
  const { mod, params, key } = resolve(parse());
  drawHead(key);
  document.title = 'TROLL | 증바람 모임';
  if (!mod) { notFound(); return; }
  $app.innerHTML = '';
  try {
    const m = await import(`./pages/${mod}.js`);
    if (my !== token) return;
    $app.innerHTML = '';
    await m.render($app, params);
  } catch (err) {
    console.error(err);
    if (my !== token) return;
    oops(err);
  }
  if (my === token) window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);

(async () => {
  await ready;
  try { me = await store.me(); } catch { me = null; }
  try {
    store.onAuth(async () => {
      try { me = await store.me(); } catch { me = null; }
      const { key } = resolve(parse());
      drawHead(key);
      if (key !== 'login') route();
    });
  } catch { /* 저장소가 아직 준비 안 됐어도 일단 화면은 */ }
  route();
})();
