// 법정 연출: 사건 화면 무대 / 법정 재현(변론 다시 보기) / 선고 연출. 접두사 cs-
// 선고 결과는 이미 정해져 있고, 연출은 보여주기만 한다(건너뛰어도 같은 결과). 개별 표의 주인은 익명이라 어디에도 붙이지 않는다.
import { SENTENCE_INFO } from './store.js';
import { esc } from './ui.js';
import { verdictKind } from './pages/court.js';

const CANCEL = Symbol('cancel');
const REDUCE = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const rnd = (a, b) => a + Math.random() * (b - a);
const safeUrl = (u) => (typeof u === 'string' && /^(https?:\/\/|data:image\/|blob:)/i.test(u) ? u : '');
const cut = (s, n) => { const a = [...String(s ?? '').replace(/\s+/g, ' ').trim()]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };

const FILE = {
  judge: 'judge.png', prosecutor: 'prosecutor.png', lawyer: 'lawyer.png', witness: 'witness.png', clerk: 'clerk.png',
  foreman: 'foreman.png', juror1: 'juror1.png', juror2: 'juror2.png', juror3: 'juror3.png',
  plaintiff: 'plaintiff.png', defendant: 'defendant.png',
};
const JURORS = ['foreman', 'juror1', 'juror2', 'juror3'];
const PARTY = ['plaintiff', 'defendant'];
const ROLE_NAME = { judge: '재판장', prosecutor: '원고 측 대리', lawyer: '피고 측 대리', witness: '증인', foreman: '배심원장', plaintiff: '원고', defendant: '피고' };
const ROUL = ['경범죄', '일반 범죄', '중범죄', '최고형'];
// 조연 자막(사용자 글과 별도로 표시). 당사자를 조롱하는 말은 넣지 않는다.
const QUIPS = {
  prosecutor: ['그렇습니다, 재판장님!', '원고 측은 입증할 준비가 되어 있습니다.', '이 부분은 기록에 꼭 남겨 주십시오.', '방금 그 대목, 밑줄 쳐 두겠습니다.', '원고의 말씀 그대로입니다, 재판장님.', '존경하는 재판장님, 매우 중요한 지점입니다.'],
  lawyer: ['진정하십시오, 의뢰인…', '일단 숨부터 고르시지요, 의뢰인.', '이 점은 피고 측이 차분히 설명하겠습니다.', '손수건 여기 있습니다, 의뢰인.', '재판장님, 잠시만 시간을 주십시오.', '괜찮습니다, 제가 옆에 있습니다.'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const TYPE_LABEL = { statement: '입장', evidence: '증거', question: '질문', answer: '답변' };
const VOTE_LABEL = { plaintiff: '원고', defendant: '피고', none: '죄 없음' };
const BG = 'assets/court/courtroom.webp';
const img = (k) => `assets/court/${FILE[k]}`;

/* ---------- 활성 연출 관리: 화면을 떠나면 모두 정리 ---------- */
let activeClose = null;
export function closeCourtStage() { if (activeClose) activeClose(); }
window.addEventListener('hashchange', closeCourtStage);

/* ---------- 소리 (Web Audio 직접 합성, 외부 음원 없음) ---------- */
function makeSfx() {
  let ctx = null, master = null, noiseBuf = null, muted = false;
  try { muted = localStorage.getItem('troll-sf-mute') === '1'; } catch { /* 저장 불가여도 괜찮음 */ }
  const LEVEL = 0.8;
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : LEVEL;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { ctx = null; return null; }
    return ctx;
  }
  function tone({ type = 'sine', f = 440, f2 = 0, t = 0, d = 0.1, g = 0.3, a = 0.006 }) {
    const c = ensure(); if (!c) return;
    try {
      const o = c.createOscillator(), v = c.createGain(), st = c.currentTime + t;
      o.type = type;
      o.frequency.setValueAtTime(f, st);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, st + d);
      v.gain.setValueAtTime(0.0001, st);
      v.gain.exponentialRampToValueAtTime(g, st + Math.min(a, d * 0.8));
      v.gain.exponentialRampToValueAtTime(0.0001, st + d);
      o.connect(v); v.connect(master);
      o.start(st); o.stop(st + d + 0.05);
    } catch { /* 소리는 없어도 연출은 계속 */ }
  }
  function noise({ type = 'lowpass', f = 800, f2 = 0, t = 0, d = 0.15, g = 0.3, q = 1 }) {
    const c = ensure(); if (!c) return;
    try {
      const s = c.createBufferSource(), fl = c.createBiquadFilter(), v = c.createGain(), st = c.currentTime + t;
      s.buffer = noiseBuf; fl.type = type; fl.Q.value = q;
      fl.frequency.setValueAtTime(f, st);
      if (f2) fl.frequency.exponentialRampToValueAtTime(f2, st + d);
      v.gain.setValueAtTime(0.0001, st);
      v.gain.exponentialRampToValueAtTime(g, st + Math.min(0.01, d * 0.5));
      v.gain.exponentialRampToValueAtTime(0.0001, st + d);
      s.connect(fl); fl.connect(v); v.connect(master);
      s.start(st); s.stop(st + d + 0.05);
    } catch { /* 위와 같음 */ }
  }
  return {
    ensure,
    get muted() { return muted; },
    setMuted(m) {
      muted = !!m;
      try { localStorage.setItem('troll-sf-mute', muted ? '1' : '0'); } catch { /* 무시 */ }
      if (master) master.gain.value = muted ? 0 : LEVEL;
    },
    silence() {
      if (!master || !ctx) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.03);
      master.gain.setValueAtTime(0, now + 0.3);
      master.gain.linearRampToValueAtTime(muted ? 0 : LEVEL, now + 0.35);
    },
    close() { try { if (ctx) ctx.close(); } catch { /* 무시 */ } ctx = null; },
    tick(p = 0) { tone({ type: 'square', f: 640 + p * 260, d: 0.05, g: 0.1 }); tone({ type: 'triangle', f: 1280 + p * 400, t: 0.01, d: 0.09, g: 0.06 }); },
    blip() { tone({ type: 'triangle', f: 470 + Math.random() * 120, d: 0.035, g: 0.05 }); },
    whoosh() { noise({ type: 'bandpass', f: 400, f2: 2600, d: 0.34, g: 0.18, q: 2 }); },
    ding() { tone({ type: 'triangle', f: 1175, d: 0.28, g: 0.22 }); tone({ type: 'sine', f: 1760, t: 0.03, d: 0.3, g: 0.1 }); },
    gavel() {
      tone({ type: 'sine', f: 190, f2: 46, d: 0.3, g: 0.75 });
      noise({ type: 'bandpass', f: 1800, d: 0.07, g: 0.5, q: 1.4 });
      noise({ type: 'lowpass', f: 380, d: 0.2, g: 0.4 });
      tone({ type: 'square', f: 120, f2: 55, d: 0.1, g: 0.12 });
    },
    stamp() {
      tone({ type: 'sine', f: 150, f2: 34, d: 0.45, g: 0.8 });
      noise({ type: 'lowpass', f: 600, d: 0.3, g: 0.55 });
      noise({ type: 'bandpass', f: 2400, d: 0.05, g: 0.25, q: 1 });
    },
    beat() {
      tone({ type: 'sine', f: 78, f2: 42, d: 0.2, g: 0.65 });
      tone({ type: 'sine', f: 72, f2: 40, t: 0.19, d: 0.22, g: 0.45 });
    },
    riser(d = 1) { tone({ type: 'sawtooth', f: 120, f2: 900, d, g: 0.08, a: d * 0.9 }); },
    drumroll(d = 1) {
      let t = 0;
      while (t < d) { noise({ type: 'bandpass', f: 220, d: 0.05, t, g: 0.1 + 0.25 * (t / d), q: 0.8 }); t += 0.1 - 0.07 * (t / d); }
    },
    fanfare() {
      [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'square', f, t: i * 0.11, d: 0.2, g: 0.13 }));
      [523, 659, 784, 1047].forEach((f) => tone({ type: 'sawtooth', f, t: 0.48, d: 0.8, g: 0.08, a: 0.02 }));
      tone({ type: 'sine', f: 262, t: 0.48, d: 0.9, g: 0.25 });
    },
    sad(delay = 0) {
      [392, 370, 349, 311].forEach((f, i) => tone({ type: 'sawtooth', f, f2: f * 0.97, t: delay + i * 0.26, d: i === 3 ? 0.7 : 0.25, g: 0.06, a: 0.03 }));
    },
  };
}

/* ---------- 시간 관리 ---------- */
function runner() {
  let dead = false;
  const ws = new Set(), ts = new Set();
  return {
    get dead() { return dead; },
    wait(ms) {
      return new Promise((res, rej) => {
        if (dead) return rej(CANCEL);
        const w = { rej };
        w.t = setTimeout(() => { ws.delete(w); res(); }, ms);
        ws.add(w);
      });
    },
    later(fn, ms) {
      if (dead) return;
      const t = setTimeout(() => { ts.delete(t); fn(); }, ms);
      ts.add(t);
    },
    stop() {
      if (dead) return;
      dead = true;
      ws.forEach((w) => { clearTimeout(w.t); w.rej(CANCEL); });
      ws.clear();
      ts.forEach(clearTimeout);
      ts.clear();
    },
  };
}

/* ---------- 전체 화면 껍데기 ---------- */
function shell(cls, label, onEsc) {
  closeCourtStage();
  const root = document.createElement('div');
  root.className = `cs-ov ${cls}`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', label);
  root.tabIndex = -1;
  const prevFocus = document.activeElement;
  document.body.appendChild(root);
  document.documentElement.classList.add('cs-lock');
  const cleanups = [];
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    cleanups.forEach((f) => { try { f(); } catch { /* 무시 */ } });
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    document.documentElement.classList.remove('cs-lock');
    if (activeClose === close) activeClose = null;
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) { try { prevFocus.focus({ preventScroll: true }); } catch { /* 무시 */ } }
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); (onEsc || close)(); return; }
    if (e.key !== 'Tab') return;
    const f = [...root.querySelectorAll('button, a[href]')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', onKey, true);
  activeClose = close;
  root.focus({ preventScroll: true });
  return { root, close, onClose: (f) => cleanups.push(f) };
}

function topBar(title, sfx) {
  return `<div class="cs-top">
    <span class="cs-top-t">${esc(title)}</span><span class="cs-gap"></span>
    <button type="button" class="btn sm ghost" data-mute aria-pressed="${sfx.muted}">${sfx.muted ? '소리 꺼짐' : '소리 켜짐'}</button>
    <button type="button" class="btn sm" data-skip>건너뛰기</button>
  </div>`;
}
function bindMute(root, sfx) {
  const m = root.querySelector('[data-mute]');
  if (!m) return;
  m.addEventListener('click', () => {
    sfx.setMuted(!sfx.muted);
    m.textContent = sfx.muted ? '소리 꺼짐' : '소리 켜짐';
    m.setAttribute('aria-pressed', String(sfx.muted));
  });
}
function shakeRoot(root) {
  root.classList.remove('cs-shake'); void root.offsetWidth; root.classList.add('cs-shake');
  setTimeout(() => root.classList.remove('cs-shake'), 460);
}
function confetti(root, n = 26) {
  if (REDUCE()) return;
  const box = document.createElement('div');
  box.className = 'cs-confetti';
  let h = '';
  for (let i = 0; i < n; i++) h += `<i class="k${i % 4}" style="left:${rnd(4, 96).toFixed(1)}%;--d:${rnd(0, 0.7).toFixed(2)}s;--t:${rnd(2.2, 3.4).toFixed(2)}s;--w:${rnd(-60, 60).toFixed(0)}px;--rot:${rnd(180, 700).toFixed(0)}deg"></i>`;
  box.innerHTML = h;
  root.appendChild(box);
  setTimeout(() => box.remove(), 4200);
}

/* ======================================================================
   1) 사건 화면 무대
   ====================================================================== */
function charHtml(k, cls = '') {
  const jur = JURORS.includes(k), par = PARTY.includes(k);
  const fx = par ? '<i class="cs-drop a" aria-hidden="true"></i><i class="cs-drop b" aria-hidden="true"></i><i class="cs-drop c" aria-hidden="true"></i>' : '';
  return `<div class="cs-ch cs-${k}${par ? ' cs-party' : ''}${cls}" data-ch="${k}"><img src="${img(k)}" alt="" draggable="false"${par ? ' data-guard' : ''}>${jur ? '<i class="cs-paper" aria-hidden="true">?</i>' : ''}${fx}</div>`;
}

/** 원고·피고 그림 파일이 없거나 못 불러오면 그 캐릭터만 조용히 숨긴다 */
function guardImgs(scope) {
  scope.querySelectorAll('img[data-guard]').forEach((im) => {
    const hide = () => (im.closest('.cs-ch, .cs-spk, .cs-cu') || im).classList.add('gone');
    im.addEventListener('error', hide, { once: true });
    if (im.complete && im.naturalWidth === 0 && im.getAttribute('src')) hide();
  });
}

/** 선고 결과에 따른 연기 (무대·선고 연출 공통) */
function reactMap(g) {
  if (g === 'defendant') return { plaintiff: ' cheer', defendant: ' slump drip', prosecutor: ' cheer', lawyer: ' despair' };
  if (g === 'plaintiff') return { plaintiff: ' freeze drip', defendant: ' cheer', prosecutor: ' despair', lawyer: ' cheer' };
  return { defendant: ' relief', plaintiff: ' sulk', lawyer: ' cheer', juror3: ' popcorn' };
}

function plates(c, guiltyKind) {
  const side = (k, role, nick) =>
    `<div class="cs-plate cs-pl-${k === 'plaintiff' ? 'p' : 'd'}${guiltyKind === k ? ' guilty' : ''}"><span class="cs-role">${role}</span><b>${esc(nick)}</b></div>`;
  return side('plaintiff', '원고', c.plaintiff?.nick) + side('defendant', '피고', c.defendant?.nick);
}

function latestBubble(records) {
  const r = records[records.length - 1];
  if (!r) return { key: 'judge', who: '', text: '입장 발표를 기다리고 있습니다.' };
  const key = r.type === 'evidence' ? 'witness' : r.side === 'plaintiff' ? 'plaintiff' : r.side === 'defendant' ? 'defendant' : 'foreman';
  const pre = r.type === 'evidence' ? '증거 제출! ' : r.type === 'question' ? '질문: ' : '';
  const body = r.body || (r.image ? '사진 증거를 제출합니다.' : r.link ? '링크 증거를 제출합니다.' : '');
  return { key, who: r.author?.nick || '', text: cut(pre + body, 80) };
}

function stageStatic(c, records) {
  const st = c.status;
  const hasEv = records.some((r) => r.type === 'evidence');
  const vk = st === '선고' ? verdictKind(c.verdict) : '';
  const guilty = vk === 'plaintiff' || vk === 'defendant' ? vk : '';
  let chars = '', bub = '', badge = '', cls = '';
  const lastRec = records[records.length - 1];
  const spSide = lastRec && (lastRec.side === 'plaintiff' || lastRec.side === 'defendant') ? lastRec.side : '';
  if (st === '접수') {
    chars = charHtml('prosecutor') + charHtml('lawyer') + charHtml('plaintiff') + charHtml('defendant');
    badge = `<div class="cs-badge wait"><span>개정 대기 중</span></div>`;
    cls = ' st-wait';
  } else {
    let react = {};
    if (st === '선고') react = reactMap(guilty);
    else if (st === '변론') react = { plaintiff: ' jab', defendant: ' sob drip', prosecutor: spSide === 'plaintiff' ? ' assist' : '', lawyer: spSide === 'defendant' ? ' assist' : '' };
    else if (st === '투표') react = { plaintiff: ' fidget drip', defendant: ' shake drip' };
    chars = charHtml('judge', st === '선고' ? ' nod' : '') + charHtml('clerk') +
      JURORS.map((k) => charHtml(k, (st === '투표' ? ' throb' : '') + (react[k] || ''))).join('') +
      charHtml('prosecutor', react.prosecutor || '') + charHtml('lawyer', react.lawyer || '') +
      charHtml('plaintiff', react.plaintiff || '') + charHtml('defendant', react.defendant || '') +
      (hasEv && st !== '기각' ? charHtml('witness') : '');
    if (st === '변론') {
      const b = latestBubble(records);
      bub = `<div class="cs-bub k-${b.key}" role="status">${b.who ? `<small>${esc(b.who)}</small>` : ''}<span>${esc(b.text)}</span></div>`;
      badge = `<div class="cs-badge talk"><span>변론 중</span></div>`;
    } else if (st === '투표') {
      bub = `<div class="cs-bub k-judge" role="status"><span>배심원단은 신중히 투표하시오</span></div>`;
      badge = `<div class="cs-badge vote"><span>현재 <b class="cs-num">${Number(c.voteCount) || 0}</b>표</span></div>`;
      cls = ' hide-sign';
    } else if (st === '선고') {
      const t = vk === 'innocent' ? '무 죄' : vk === 'pending' ? '미확정' : '유 죄';
      badge = `<div class="cs-badge seal ${guilty ? 'g' : 'i'}"><span>${t}</span></div>`;
    } else if (st === '기각') {
      badge = `<div class="cs-badge dismiss"><span>기각</span></div>`;
      cls = ' st-dark';
    }
  }
  return { chars, bub, badge, cls, guilty };
}

/** 무대 + 버튼 줄 HTML (사건 화면 맨 위) */
export function stageHtml(c, records) {
  const s = stageStatic(c, records);
  const act = [];
  if (c.status === '선고') act.push(`<button type="button" class="btn primary" data-cs="verdict">선고 연출 보기</button>`);
  if (records.length) act.push(`<button type="button" class="btn" data-cs="reenact">법정 재현 보기</button>`);
  const alt = `법정 무대. 원고 ${c.plaintiff?.nick || ''}, 피고 ${c.defendant?.nick || ''}. 사건 상태 ${c.status}.`;
  return `<section class="cs-wrap" aria-label="법정 무대">
    <div class="cs-stage st-${esc(c.status)}${s.cls}" role="img" aria-label="${esc(alt)}">
      <div class="cs-world"><img class="cs-bg" src="${BG}" alt="" draggable="false">${s.chars}</div>
      ${s.bub}${plates(c, s.guilty)}${s.badge}
    </div>
    ${act.length ? `<div class="cs-act">${act.join('')}</div>` : ''}
  </section>`;
}

/* 선고 연출 자동 재생 기록 (이 브라우저에서 본 사건) */
const SEEN_KEY = 'troll-verdict-seen';
function seenList() { try { const a = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function hasSeen(id) { return seenList().includes(String(id)); }
function markSeen(id) {
  try {
    const a = seenList().filter((x) => x !== String(id));
    a.push(String(id));
    localStorage.setItem(SEEN_KEY, JSON.stringify(a.slice(-200)));
  } catch { /* 저장 못해도 연출은 계속 */ }
}

/** 사건 화면에 무대 버튼 연결 + 처음이면 선고 연출 자동 재생. opts.orderHtml(c) = 주문 문장 HTML */
export function mountStage(root, c, records, opts = {}) {
  const orderHtml = opts.orderHtml ? opts.orderHtml(c) : '';
  guardImgs(root);
  root.querySelectorAll('[data-cs]').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.cs === 'verdict') { markSeen(c.id); openVerdictShow(c, { orderHtml }); }
      else openReenact(c, records);
    });
  });
  if (c.status === '선고' && !hasSeen(c.id)) {
    markSeen(c.id);
    if (!REDUCE()) openVerdictShow(c, { orderHtml, auto: true });
  }
}

/* ======================================================================
   2) 법정 재현 (변론 다시 보기)
   ====================================================================== */
function buildScenes(c, records) {
  const p = c.plaintiff?.nick || '', d = c.defendant?.nick || '';
  const scenes = [{ who: 'judge', role: '재판장', nick: '', label: '개정', text: `지금부터 사건 ${c.no} 재판을 시작합니다.\n원고 ${p}, 피고 ${d}.`, open: true }];
  records.forEach((r) => {
    const who = r.side === 'plaintiff' ? 'plaintiff' : r.side === 'defendant' ? 'defendant' : 'foreman';
    const role = r.side === 'plaintiff' ? '원고' : r.side === 'defendant' ? '피고' : '배심원';
    const text = r.body || (r.image ? '사진 증거를 제출합니다.' : r.link ? '링크 증거를 제출합니다.' : '');
    scenes.push({
      who, role, nick: r.author?.nick || '', label: TYPE_LABEL[r.type] || r.type, side: r.side,
      aide: r.side === 'plaintiff' ? 'prosecutor' : r.side === 'defendant' ? 'lawyer' : '',
      text: cut(text, 300), evidence: r.type === 'evidence', link: safeUrl(r.link), image: safeUrl(r.image),
    });
  });
  const end = { 변론: '이상으로 현재까지의 변론을 마칩니다.', 투표: '변론이 끝났습니다. 배심원단은 신중히 투표하시오.' }[c.status] || '이상으로 법정 기록 재생을 마칩니다.';
  scenes.push({ who: 'judge', role: '재판장', nick: '', label: '폐정', text: end });
  return scenes;
}

export function openReenact(c, records) {
  if (!records || !records.length) return null;
  const sfx = makeSfx();
  const R = runner();
  const reduce = REDUCE();
  const sh = shell('cs-re', '법정 재현', () => finish());
  const root = sh.root;
  const scenes = buildScenes(c, records);
  let idx = -1, typing = null, full = '';

  root.innerHTML = `${topBar(`사건 ${c.no} · 법정 재현`, sfx)}
    <img class="cs-re-bg" src="${BG}" alt="" draggable="false">
    <div class="cs-re-shade"></div>
    <div class="cs-re-stage" data-stage>
      <div class="cs-spk" data-spk></div>
      <div class="cs-cameo" data-cameo hidden></div>
      <div class="cs-aide" data-aide hidden></div>
      <div class="cs-evcard" data-ev hidden></div>
      <div class="cs-evflash" data-flash aria-hidden="true">증거 제출!</div>
    </div>
    <div class="cs-dlg" data-dlg>
      <div class="cs-dlg-head"><span class="cs-tag" data-tag></span><b class="cs-who" data-who></b><span class="cs-kind" data-kind></span><span class="cs-gap"></span><span class="cs-prog" data-prog></span></div>
      <p class="cs-dlg-text" data-text></p>
      <div class="cs-dlg-foot"><span class="cs-hint">화면을 누르거나 [다음]</span><button type="button" class="btn primary sm" data-next>다음</button></div>
    </div>
    <div class="cs-sr" aria-live="polite" data-sr></div>`;
  const q = (s) => root.querySelector(s);
  const spk = q('[data-spk]'), evEl = q('[data-ev]'), flash = q('[data-flash]'), textEl = q('[data-text]'), nextBtn = q('[data-next]');
  bindMute(root, sfx);
  sh.onClose(() => { R.stop(); stopType(); sfx.silence(); setTimeout(() => sfx.close(), 400); });

  const aideEl = q('[data-aide]'), cameo = q('[data-cameo]');
  let qTok = 0;
  function stopType() { if (typing) clearInterval(typing); typing = null; }
  function finish() { sh.close(); }
  // 조연 추임새: 별도 자막으로, 가끔만
  function quip(s, tok) {
    if (tok !== qTok || !s.aide) return;
    if (Math.random() > 0.5) return;
    const t = pick(QUIPS[s.aide]);
    aideEl.className = `cs-aide side-${s.side}`;
    aideEl.innerHTML = `<img src="${img(s.aide)}" alt="" draggable="false" data-guard><div class="cs-quip"><small>${s.aide === 'prosecutor' ? '원고 측 대리' : '피고 측 대리'}</small><span>${esc(t)}</span></div>`;
    guardImgs(aideEl);
    aideEl.hidden = false;
    if (!reduce) sfx.blip();
    q('[data-sr]').textContent = `${ROLE_NAME[s.aide]} ${t}`;
  }
  function endTyping(s, tok) { R.later(() => quip(s, tok), 350); }

  function showScene(i) {
    stopType();
    idx = i;
    const s = scenes[i];
    const tok = ++qTok;
    aideEl.hidden = true; cameo.hidden = true;
    const last = i === scenes.length - 1;
    spk.className = `cs-spk w-${s.who} side-${s.side || 'c'}`;
    const tears = s.who === 'defendant' ? '<i class="cs-tsp a"></i><i class="cs-tsp b"></i><i class="cs-tsp c"></i><i class="cs-tsp d"></i><i class="cs-tsp e"></i><i class="cs-tsp f"></i>' : '';
    spk.innerHTML = `<img src="${img(s.who)}" alt="${esc(ROLE_NAME[s.who] || '')}" draggable="false"${PARTY.includes(s.who) ? ' data-guard' : ''}>${tears}`;
    guardImgs(spk);
    void spk.offsetWidth;
    spk.classList.add('in');
    if (s.evidence && PARTY.includes(s.who)) {
      cameo.className = `cs-cameo side-${s.side === 'plaintiff' ? 'defendant' : 'plaintiff'}`;
      cameo.innerHTML = `<img src="${img('witness')}" alt="증인" draggable="false">`;
      cameo.hidden = false;
    }
    const tag = q('[data-tag]');
    tag.textContent = s.role;
    tag.className = `cs-tag t-${s.who}`;
    q('[data-who]').textContent = s.nick;
    q('[data-kind]').textContent = s.label;
    q('[data-prog]').textContent = `${i + 1}/${scenes.length}`;
    nextBtn.textContent = last ? '닫기' : '다음';
    // 증거 카드
    if (s.evidence && (s.image || s.link)) {
      evEl.hidden = false;
      evEl.className = `cs-evcard side-${s.side || 'c'}`;
      evEl.innerHTML = `${s.image ? `<img src="${esc(s.image)}" alt="제출된 증거 사진">` : ''}${s.link ? `<a href="${esc(s.link)}" target="_blank" rel="noopener">증거 링크 열기 ↗</a>` : ''}`;
      evEl.querySelector('a')?.addEventListener('click', (e) => e.stopPropagation());
    } else evEl.hidden = true;
    q('[data-sr]').textContent = `${s.role} ${s.nick} ${s.label}. ${s.text}`;
    // 등장 연출
    if (!reduce) {
      if (s.who === 'plaintiff') { sfx.whoosh(); shakeRoot(root); }
      else if (s.who === 'defendant') { sfx.whoosh(); R.later(() => sfx.blip(), 200); }
      else if (s.who === 'judge' && s.open) { sfx.gavel(); sfx.gavel && R.later(() => sfx.gavel(), 380); shakeRoot(root); }
      else if (s.who === 'judge') sfx.gavel();
      else sfx.whoosh();
      if (s.evidence) {
        flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
        R.later(() => { sfx.ding(); shakeRoot(root); }, 120);
      }
    }
    // 글 타자 치기
    full = s.text;
    if (reduce) { textEl.textContent = full; endTyping(s, tok); return; }
    const chars = [...full];
    let n = 0;
    textEl.textContent = '';
    const per = Math.max(12, Math.min(42, 2800 / Math.max(1, chars.length)));
    typing = setInterval(() => {
      n++;
      textEl.textContent = chars.slice(0, n).join('');
      if (n % 3 === 0) sfx.blip();
      if (n >= chars.length) { stopType(); endTyping(s, tok); }
    }, per);
  }

  function advance() {
    if (typing) { stopType(); textEl.textContent = full; endTyping(scenes[idx], qTok); return; }
    if (idx >= scenes.length - 1) { finish(); return; }
    showScene(idx + 1);
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    sfx.ensure();
    advance();
  });
  nextBtn.addEventListener('click', () => { sfx.ensure(); advance(); });
  q('[data-skip]').addEventListener('click', finish);
  root.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('button, a')) return;
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); advance(); }
  });
  sfx.ensure();
  showScene(0);
  nextBtn.focus({ preventScroll: true });
  return sh.close;
}

/* ======================================================================
   3) 선고 연출
   ====================================================================== */
function votePlan(tg) {
  const N = tg.plaintiff + tg.defendant + tg.none;
  const win = N >= 3 ? ['plaintiff', 'defendant', 'none'].find((k) => tg[k] * 2 > N) || null : null;
  const make = () => {
    const a = [];
    ['plaintiff', 'defendant', 'none'].forEach((k) => { for (let i = 0; i < tg[k]; i++) a.push(k); });
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const decOf = (a) => {
    if (N < 3) return -1;
    if (!win) return N - 1;
    let c = 0;
    for (let i = 0; i < a.length; i++) { if (a[i] === win) c++; if (c * 2 > N) return i; }
    return N - 1;
  };
  // 무작위 순서 중에서, 과반이 갈리는 표가 뒤쪽에 오는 순서를 고른다(같은 득표, 순서만 다름)
  let order = make(), dec = decOf(order);
  for (let t = 0; t < 80 && dec < Math.floor(N * 0.65); t++) { order = make(); dec = decOf(order); }
  return { N, win, order, dec };
}

function revealDelays(N, budgetMs) {
  const w = [];
  for (let i = 0; i < N; i++) w.push(0.25 + 1.7 * Math.pow(N > 1 ? i / (N - 1) : 1, 2));
  const sum = w.reduce((a, b) => a + b, 0);
  const scale = budgetMs / sum;
  return w.map((x) => Math.min(1100, Math.max(130, x * scale)));
}

export function openVerdictShow(c, opts = {}) {
  const v = c.verdict || {};
  const kind = verdictKind(v);
  const tg = { plaintiff: Number(v.tallyGuilty?.plaintiff) || 0, defendant: Number(v.tallyGuilty?.defendant) || 0, none: Number(v.tallyGuilty?.none) || 0 };
  const plan = votePlan(tg);
  const N = plan.N;
  const sentence = v.sentence;
  const punish = SENTENCE_INFO[sentence]?.punish || '';
  const guiltyKey = kind === 'plaintiff' || kind === 'defendant' ? kind : '';
  const stampTxt = kind === 'innocent' ? '무 죄' : kind === 'pending' ? '징계 미확정' : '유 죄';
  const stampCls = guiltyKey ? 'g' : 'i';
  const reduce = REDUCE();
  const sfx = makeSfx();
  const orderHtml = opts.orderHtml || '';
  const short = N < 3 ? '유효표 부족' : '과반 미달';
  const sentLine = guiltyKey ? { a: `형량 · ${sentence}`, b: punish } : kind === 'innocent' ? { a: '혐의 없음', b: '징계하지 않습니다' } : { a: short, b: '징계를 확정하지 않습니다' };

  let R = null, sh = null, root = null, ended = false;

  function build() {
    sh = shell('cs-vs', '선고 연출', () => (ended ? sh.close() : skip()));
    root = sh.root;
    R = runner();
    ended = false;
    shown.plaintiff = shown.defendant = shown.none = 0;
    lastJ = '';
    const segs = N > 0 && N <= 40 ? ' seg' : '';
    root.innerHTML = `${topBar(`사건 ${c.no} · 선고`, sfx)}
      <div class="cs-stagebox">
        <div class="cs-stage cs-show hide-sign" data-stage>
          <div class="cs-world"><img class="cs-bg" src="${BG}" alt="" draggable="false">
            ${charHtml('judge')}${charHtml('clerk')}${JURORS.map((k) => charHtml(k, ' throb')).join('')}${charHtml('prosecutor')}${charHtml('lawyer')}${charHtml('plaintiff', ' fidget')}${charHtml('defendant', ' shake')}
          </div>
          ${plates(c, '')}
          <div class="cs-flash" data-flash></div>
          <div class="cs-close" data-closeup aria-hidden="true">
            ${PARTY.map((k) => `<div class="cs-cu k-${k}" data-cu="${k}"><img src="${img(k)}" alt="" draggable="false" data-guard><span>${esc(c[k]?.nick || '')}</span></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="cs-panel">
        <p class="cs-cap" data-cap aria-live="polite"></p>
        <div class="cs-bars${segs}" style="--n:${Math.max(1, N)}">
          ${['plaintiff', 'defendant', 'none'].map((k) => `<div class="cs-bar k-${k}" data-bar="${k}">
            <span class="cs-bl">${VOTE_LABEL[k]}${k === 'none' ? '' : `<small>${esc(c[k]?.nick || '')}</small>`}</span>
            <div class="cs-track"><i class="cs-fill"></i><u class="cs-half" aria-hidden="true"></u></div>
            <b class="cs-bn cs-num" data-n>0</b></div>`).join('')}
          <p class="cs-tot cs-num" data-tot>총 ${N}표 · 과반 ${Math.floor(N / 2) + 1}표</p>
        </div>
        <section class="cs-result" data-result hidden>
          <span class="cs-rstamp ${stampCls}">${esc(stampTxt)}</span>
          <div class="cs-rbody">
            <p class="cs-order">${orderHtml}</p>
            ${v.reason ? `<p class="cs-reason"><b>이유</b> ${esc(v.reason)}</p>` : ''}
          </div>
        </section>
        <div class="cs-foot" data-foot hidden><button type="button" class="btn primary" data-close>닫기</button><button type="button" class="btn" data-again>연출 다시 보기</button></div>
      </div>
      <div class="cs-vig" aria-hidden="true"></div>
      <div class="cs-black on" data-black aria-hidden="true"><span>……</span></div>
      <div class="cs-big" data-big hidden aria-hidden="true">
        <div class="cs-bigstamp ${stampCls}${stampTxt.length > 4 ? ' long' : ''}" data-bigstamp>${esc(stampTxt)}</div>
        <div class="cs-roul" data-roul hidden>${ROUL.map((s) => `<span data-rc>${esc(s)}</span>`).join('')}</div>
        <div class="cs-bigsent" data-bigsent hidden><b>${esc(sentLine.a)}</b><span>${esc(sentLine.b)}</span></div>
      </div>`;
    guardImgs(root);
    bindMute(root, sfx);
    sh.onClose(() => { R.stop(); sfx.silence(); setTimeout(() => sfx.close(), 500); });
    root.addEventListener('pointerdown', () => sfx.ensure(), { once: true });
    root.querySelector('[data-skip]').addEventListener('click', skip);
    root.querySelector('[data-close]').addEventListener('click', () => sh.close());
    root.querySelector('[data-again]').addEventListener('click', () => { sfx.ensure(); build(); play(); });
    root.querySelector('[data-skip]').focus({ preventScroll: true });
  }

  const $ = (s) => root.querySelector(s);
  const ch = (k) => root.querySelector(`[data-ch="${k}"]`);
  const cap = (t, big) => { const e = $('[data-cap]'); e.textContent = t; e.classList.toggle('big', !!big); e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); };

  /* 득표 막대 */
  const shown = { plaintiff: 0, defendant: 0, none: 0 };
  function paintBars() {
    ['plaintiff', 'defendant', 'none'].forEach((k) => {
      const bar = $(`[data-bar="${k}"]`);
      bar.querySelector('.cs-fill').style.width = N ? `${(shown[k] / N) * 100}%` : '0%';
      bar.querySelector('[data-n]').textContent = String(shown[k]);
      bar.classList.toggle('lead', N > 0 && shown[k] * 2 > N);
    });
  }

  /* 배심원 팻말 */
  let lastJ = '';
  function pickJuror() {
    const pool = JURORS.filter((k) => k !== lastJ);
    lastJ = pool[Math.floor(Math.random() * pool.length)];
    return lastJ;
  }
  function raise(jk, key) {
    const el = ch(jk);
    el.querySelector('.cs-sign')?.remove();
    const s = document.createElement('b');
    s.className = `cs-sign ${key ? 'k-' + key : 'k-blank'}`;
    s.textContent = key ? VOTE_LABEL[key] : '?';
    el.appendChild(s);
    el.classList.add('up');
    el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
    return s;
  }
  function lower(jk, sign, ms) {
    R.later(() => { sign.classList.add('out'); }, ms - 260);
    R.later(() => { sign.remove(); ch(jk).classList.remove('up'); }, ms);
  }

  /* 당사자 반응: 표를 받은 쪽이 움찔, 더 많이 받은 쪽은 식은땀 */
  function tension(key) {
    if (key !== 'plaintiff' && key !== 'defendant') return;
    const el = ch(key);
    el.classList.remove('flinch'); void el.offsetWidth; el.classList.add('flinch');
    const lead = shown.plaintiff === shown.defendant ? '' : shown.plaintiff > shown.defendant ? 'plaintiff' : 'defendant';
    PARTY.forEach((k) => ch(k).classList.toggle('drip', k === lead));
  }
  function closeUp(on) {
    const box = $('[data-closeup]');
    if (!box) return;
    if (on && box.querySelectorAll('.cs-cu:not(.gone)').length === 0) return;
    box.classList.toggle('on', on);
    if (!on) box.querySelectorAll('.cs-cu').forEach((e) => e.classList.remove('hot'));
  }
  function hot(k) { root.querySelectorAll('.cs-cu').forEach((e) => e.classList.toggle('hot', e.dataset.cu === k)); }

  async function reveal() {
    if (N === 0) { cap('접수된 유효표가 없습니다'); await R.wait(1100); return; }
    const delays = N < 3 ? Array(N).fill(620) : revealDelays(N, 9600);
    for (let i = 0; i < N; i++) {
      const key = plan.order[i];
      const jk = pickJuror();
      let sign;
      if (i === plan.dec && N >= 3) {
        // 과반 직전: 슬로모션 + 심장박동 + 페이크(팻말을 뒤집기 전에 멈칫)
        root.classList.add('slow');
        cap(plan.win ? '다음 한 표로 과반이 갈립니다…' : '마지막 한 표입니다…', true);
        closeUp(true);
        sfx.beat(); hot('plaintiff'); await R.wait(520);
        sfx.beat(); hot('defendant'); await R.wait(520);
        sign = raise(jk, null);
        sfx.riser(0.9);
        hot('plaintiff'); await R.wait(470);
        hot('defendant'); await R.wait(480);
        closeUp(false);
        sign.className = `cs-sign k-${key} flip`;
        sign.textContent = VOTE_LABEL[key];
        const fl = $('[data-flash]');
        fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
        sfx.ding(); shakeRoot(root);
        shown[key]++; paintBars(); tension(key);
        cap(plan.win ? `${VOTE_LABEL[key]} 과반 달성` : `${VOTE_LABEL[key]} +1`, true);
        root.classList.remove('slow');
        lower(jk, sign, 900);
        await R.wait(1000);
        continue;
      }
      sign = raise(jk, key);
      sfx.tick(i / Math.max(1, N - 1));
      shown[key]++; paintBars(); tension(key);
      cap(`${i + 1}번째 표 · ${VOTE_LABEL[key]}`);
      lower(jk, sign, Math.min(620, delays[i] + 200));
      await R.wait(delays[i]);
    }
  }

  function applyReactions() {
    PARTY.forEach((k) => ch(k)?.classList.remove('fidget', 'shake', 'drip', 'flinch'));
    Object.entries(reactMap(guiltyKey)).forEach(([k, v]) => ch(k)?.classList.add(...v.trim().split(/\s+/)));
    if (guiltyKey) root.querySelector(`.cs-pl-${guiltyKey === 'plaintiff' ? 'p' : 'd'}`)?.classList.add('guilty');
  }

  function toFinal(keepSound) {
    ended = true;
    R.stop();
    if (!keepSound) sfx.silence();
    root.classList.remove('slow', 'cs-shake');
    JURORS.forEach((k) => { const e = ch(k); e.querySelector('.cs-sign')?.remove(); e.classList.remove('up', 'hop'); });
    root.querySelector('.cs-stage').classList.remove('hide-sign');
    ['plaintiff', 'defendant', 'none'].forEach((k) => (shown[k] = tg[k]));
    paintBars();
    $('[data-cap]').textContent = '';
    $('[data-black]').classList.remove('on');
    $('[data-big]').hidden = true;
    closeUp(false);
    applyReactions();
    $('[data-result]').hidden = false;
    $('[data-foot]').hidden = false;
    $('[data-skip]').hidden = true;
    root.classList.add('done');
    $('[data-close]').focus({ preventScroll: true });
  }
  function skip() { if (!ended) toFinal(); }

  /* 형량 룰렛: 칸이 빠르게 돌다가 실제 형량(sentence) 칸에 정확히 멈춘다 */
  async function roulette() {
    const box = $('[data-roul]');
    const cells = [...box.querySelectorAll('[data-rc]')];
    const t = ROUL.indexOf(sentence);
    const start = Math.floor(Math.random() * ROUL.length);
    const S = 15 + ((((t - start - 15) % 4) + 4) % 4); // (start + S) % 4 === t
    box.hidden = false;
    cap('형량은…', true);
    for (let k = 1; k <= S; k++) {
      const i = (start + k) % ROUL.length;
      cells.forEach((e, n) => e.classList.toggle('on', n === i));
      sfx.tick(k / S);
      await R.wait(55 + 280 * Math.pow(k / S, 3));
    }
    cells.forEach((e, n) => { e.classList.toggle('on', n === t); e.classList.toggle('hit', n === t); });
    sfx.ding(); shakeRoot(root);
    await R.wait(450);
  }

  async function run() {
    try {
      await R.wait(250);
      // 암전 → 판사 입장
      cap('……');
      await R.wait(1000);
      $('[data-black]').classList.remove('on');
      ch('judge').classList.add('enter');
      sfx.whoosh();
      cap('재판장 입장', true);
      await R.wait(1100);
      // 의사봉 쿵 쿵 쿵
      cap('판결을 선고합니다', true);
      for (let i = 0; i < 3; i++) {
        const j = ch('judge');
        j.classList.remove('bang'); void j.offsetWidth; j.classList.add('bang');
        sfx.gavel(); shakeRoot(root);
        await R.wait(i < 2 ? 520 : 700);
      }
      // 표 공개
      root.querySelector('.cs-stage').classList.add('hide-sign');
      cap('배심원 표를 공개합니다', true);
      await R.wait(650);
      await reveal();
      // 결과
      cap('');
      sfx.drumroll(1.0);
      root.classList.add('dim');
      await R.wait(1050);
      root.classList.remove('dim');
      const big = $('[data-big]');
      big.hidden = false;
      big.classList.add('go');
      sfx.stamp(); shakeRoot(root);
      applyReactions();
      confetti(root, guiltyKey ? 22 : 28);
      await R.wait(1150);
      if (guiltyKey && ROUL.includes(sentence)) await roulette();
      $('[data-bigsent]').hidden = false;
      sfx.gavel(); shakeRoot(root);
      await R.wait(1000);
      sfx.fanfare();
      if (guiltyKey) sfx.sad(1.1);
      await R.wait(600);
      toFinal(true);
    } catch (e) {
      if (e !== CANCEL) { console.error(e); if (root && root.isConnected) toFinal(); }
    }
  }

  function play() {
    if (reduce) { toFinal(); return; }
    sfx.ensure();
    run();
  }

  build();
  play();
  return () => sh.close();
}
