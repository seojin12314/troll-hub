// 공통 도우미 (CONTRACTS.md 약속)
import { store } from './store.js';

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ---- 로그인 상태 캐시 (needLogin을 동기로 쓸 수 있게) ---- */
let current = null;
export function getMe() { return current; }
export const ready = (async () => {
  try { current = await store.me(); } catch { current = null; }
})();
try {
  store.onAuth(async () => { try { current = await store.me(); } catch { current = null; } });
} catch { /* store 준비 전이어도 화면은 떠야 한다 */ }

export function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'err' ? ' err' : '');
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; }, 2600);
  setTimeout(() => el.remove(), 3000);
}

export function openModal({ title = '', body = '', actions = [] } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  const box = document.createElement('div');
  box.className = 'modal';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.tabIndex = -1;
  const h = document.createElement('h3');
  h.textContent = title;
  const b = document.createElement('div');
  b.className = 'modal-body';
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  const act = document.createElement('div');
  act.className = 'modal-actions';
  box.append(h, b, act);
  back.appendChild(box);
  const prevFocus = document.activeElement;
  function close() {
    document.removeEventListener('keydown', onKey);
    back.remove();
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  }
  function onKey(e) { if (e.key === 'Escape') close(); }
  const list = actions.length ? actions : [{ label: '닫기', kind: 'ghost' }];
  list.forEach(a => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ' + (a.kind || 'ghost');
    btn.textContent = a.label;
    btn.addEventListener('click', async () => {
      if (a.onClick) {
        try { const r = await a.onClick(close); if (r === false) return; } catch (e) { toast(e.message || '앗, 뭔가 꼬였어요', 'err'); return; }
      }
      close();
    });
    act.appendChild(btn);
  });
  back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  (act.querySelector('.primary, .danger') || box).focus();
  return close;
}

export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 45) return '방금 전';
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + '분 전';
  if (s < 86400) return Math.floor(s / 3600) + '시간 전';
  if (s < 86400 * 30) return Math.floor(s / 86400) + '일 전';
  const d = new Date(t);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = n => String(n).padStart(2, '0');
export function fmtWhen(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((day - today) / 86400000);
  if (diff === 0) return `오늘 ${hm}`;
  if (diff === 1) return `내일 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()}(${DAYS[d.getDay()]}) ${hm}`;
}

export function nav(hash) {
  const h = hash.startsWith('#') ? hash : '#' + hash;
  if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = h;
}

export function needLogin(next = location.hash) {
  if (current) return true;
  toast('로그인부터 하고 와주세요. 트롤도 입장권은 필요합니다', 'err');
  nav('#/login?next=' + encodeURIComponent(next));
  return false;
}

export function avatar(nick, small = false) {
  const n = String(nick || '?').trim();
  const first = [...n][0] || '?';
  let h = 0;
  for (const c of n) h = (h * 31 + c.codePointAt(0)) % 5;
  return `<span class="avatar c${h}${small ? ' sm' : ''}" aria-hidden="true">${esc(first)}</span>`;
}

export function chip(text, color = '') {
  const ok = ['pink', 'yellow', 'mint', 'red', 'gray'].includes(color) ? color : '';
  return `<span class="chip${ok ? ' ' + ok : ''}">${esc(text)}</span>`;
}

export function linkify(text) {
  const safe = esc(text);
  return safe
    .replace(/(https?:\/\/[^\s<]+)/g, m => {
      const tail = (m.match(/[.,!?)\]]+$/) || [''])[0];
      const url = tail ? m.slice(0, -tail.length) : m;
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
    })
    .replace(/\r?\n/g, '<br>');
}
