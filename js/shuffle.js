// 팀 섞기: 화면 전체를 덮는 연출. openShuffle(party, {onSaved}) / 저장된 결과 재생은 {replay:{a,b,method}}
// 결과는 연출 시작 전에 미리 계산하고, 연출은 그것을 보여주기만 한다(건너뛰어도 같은 결과).
import { store, TIERS } from './store.js';
import { esc, toast, avatar } from './ui.js';
import { FX } from './shuffle-fx.js';

/* <pure> */
const MID_SCORE = 4.5; // 손님·티어 없음·언랭크는 중간 점수
const RANKED = ['아이언', '브론즈', '실버', '골드', '플래티넘', '에메랄드', '다이아몬드', '마스터 이상'];

function scoreOf(tier) {
  const i = RANKED.indexOf(tier);
  return i < 0 ? MID_SCORE : i + 1;
}

function shortName(s) { return [...String(s == null ? '' : s).trim()].slice(0, 10).join(''); }

// 표시 이름은 1~10자, 중복이면 숫자를 붙여 구분
function uniqueLabels(names) {
  const used = new Set();
  return names.map(raw => {
    let base = shortName(raw) || '이름없음';
    let label = base, n = 2;
    while (used.has(label.toLowerCase())) {
      const suf = String(n++);
      label = [...base].slice(0, 10 - suf.length).join('') + suf;
    }
    used.add(label.toLowerCase());
    return label;
  });
}

function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// people: [{name, score}] → {a:[이름], b:[이름], sa, sb}
function computeTeams(people, method, rng = Math.random) {
  const n = people.length;
  const small = Math.floor(n / 2);
  let smallIdx;
  if (method === 'balance' && n >= 2) {
    const total = people.reduce((s, p) => s + p.score, 0);
    const cands = [];
    let best = Infinity;
    for (let mask = 0; mask < (1 << n); mask++) {
      let c = 0, s = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) { c++; s += people[i].score; }
      if (c !== small) continue;
      const d = Math.abs(s + (n % 2 ? MID_SCORE : 0) - (total - s)); // 적은 쪽은 중간 점수 한 명치 보정
      cands.push([mask, d]);
      if (d < best) best = d;
    }
    const pool = cands.filter(c => c[1] <= best + 1); // 거의 균형인 조합 중 무작위
    const pick = pool[Math.floor(rng() * pool.length)][0];
    smallIdx = [];
    for (let i = 0; i < n; i++) if (pick & (1 << i)) smallIdx.push(i);
  } else {
    smallIdx = shuffled(people.map((_, i) => i), rng).slice(0, small);
  }
  const sset = new Set(smallIdx);
  const smallTeam = people.filter((_, i) => sset.has(i));
  const bigTeam = people.filter((_, i) => !sset.has(i));
  const smallIsA = rng() < 0.5; // 홀수일 때 어느 팀이 1명 많은지도 무작위
  const A = smallIsA ? smallTeam : bigTeam;
  const B = smallIsA ? bigTeam : smallTeam;
  return {
    a: A.map(p => p.name), b: B.map(p => p.name),
    sa: A.reduce((s, p) => s + p.score, 0), sb: B.reduce((s, p) => s + p.score, 0),
  };
}

// 공개 순서: 마지막 두 명은 서로 다른 팀(가능하면), 나머지는 무작위
function buildOrder(teams, rng = Math.random) {
  const A = teams.a.map(name => ({ name, team: 'a' }));
  const B = teams.b.map(name => ({ name, team: 'b' }));
  if (!A.length || !B.length) return shuffled([...A, ...B], rng);
  const la = A.splice(Math.floor(rng() * A.length), 1)[0];
  const lb = B.splice(Math.floor(rng() * B.length), 1)[0];
  const rest = shuffled([...A, ...B], rng);
  return [...rest, ...(rng() < 0.5 ? [la, lb] : [lb, la])];
}

const NAME_PAIRS = [
  ['던지는 쪽', '받는 쪽'], ['이길 팀', '이긴 줄 아는 팀'], ['캐리 예정', '탑승 예정'],
  ['오늘 내가 캐리', '오늘도 내가 짐'], ['초반 강팀', '후반 강팀'], ['먼저 닉 부르는 쪽', '먼저 탈주하는 쪽'],
  ['핑 장인단', '채팅 장인단'], ['증강 믿는 쪽', '증강 탓하는 쪽'], ['심장 약한 쪽', '심장 튼튼한 쪽'],
  ['억울한 팀', '당연한 팀'], ['이번엔 진짜 이김', '이번에도 이김(착각)'], ['라인전 승리팀', '한타 승리팀(희망)'],
  ['안 싸우는 팀', '싸우다 지는 팀'], ['탱커 없는 쪽', '딜러 없는 쪽'], ['웃다 지는 쪽', '울다 이기는 쪽'],
];
function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function teamNames(seed) {
  const i = seed == null ? Math.floor(Math.random() * NAME_PAIRS.length) : hashStr(seed) % NAME_PAIRS.length;
  const p = NAME_PAIRS[i];
  const flip = seed == null ? Math.random() < 0.5 : (hashStr('f' + seed) & 1) === 1;
  return flip ? [p[1], p[0]] : [p[0], p[1]];
}
/* </pure> */

/* ---------- 소리 (Web Audio 직접 합성, 외부 음원 없음) ---------- */
function makeSfx() {
  let ctx = null, master = null, noiseBuf = null;
  let muted = false;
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
      master.gain.setValueAtTime(0, now + 0.35);
      master.gain.linearRampToValueAtTime(muted ? 0 : LEVEL, now + 0.4);
    },
    close() { try { if (ctx) ctx.close(); } catch { /* 무시 */ } ctx = null; },
    tick(p = 0) { tone({ type: 'square', f: 760 + p * 140, d: 0.045, g: 0.1 }); },
    ding() { tone({ type: 'triangle', f: 1175, d: 0.28, g: 0.25 }); tone({ type: 'sine', f: 1760, t: 0.03, d: 0.3, g: 0.12 }); },
    whoosh() { noise({ type: 'bandpass', f: 400, f2: 2600, d: 0.34, g: 0.2, q: 2 }); },
    thud() {
      tone({ type: 'sine', f: 170, f2: 42, d: 0.32, g: 0.7 });
      noise({ type: 'lowpass', f: 420, d: 0.2, g: 0.45 });
      tone({ type: 'square', f: 95, f2: 50, d: 0.12, g: 0.12 });
    },
    beat() {
      tone({ type: 'sine', f: 78, f2: 42, d: 0.2, g: 0.6 });
      tone({ type: 'sine', f: 72, f2: 40, t: 0.19, d: 0.22, g: 0.42 });
    },
    riser(d = 1.2) { tone({ type: 'sawtooth', f: 110, f2: 880, d, g: 0.1, a: d * 0.9 }); },
    drumroll(d = 1.2) {
      let t = 0;
      while (t < d) {
        noise({ type: 'bandpass', f: 220, d: 0.05, t, g: 0.1 + 0.25 * (t / d), q: 0.8 });
        t += 0.1 - 0.075 * (t / d);
      }
      tone({ type: 'sawtooth', f: 90, f2: 400, d, g: 0.07, a: d * 0.9 });
    },
    clack() { // 룰렛 바늘이 못에 걸리는 소리
      noise({ type: 'bandpass', f: 2600, d: 0.03, g: 0.32, q: 3 });
      tone({ type: 'triangle', f: 540 + Math.random() * 60, f2: 420, d: 0.05, g: 0.16 });
    },
    roll(p = 0) { // 구슬이 트랙을 구르는 소리: 빠를수록 높고 촘촘
      noise({ type: 'bandpass', f: 500 + 1100 * p, d: 0.07, g: 0.09 + 0.05 * p, q: 2 });
      tone({ type: 'triangle', f: 160 + 220 * p, d: 0.05, g: 0.04 });
    },
    pin() { // 칸막이에 딱
      noise({ type: 'bandpass', f: 3800, d: 0.025, g: 0.3, q: 4 });
      tone({ type: 'triangle', f: 1700 + Math.random() * 200, f2: 900, d: 0.07, g: 0.14 });
    },
    drop() { // 쏙 들어감
      tone({ type: 'sine', f: 720, f2: 240, d: 0.16, g: 0.3 });
      noise({ type: 'bandpass', f: 3200, d: 0.03, g: 0.25, q: 4 });
      tone({ type: 'triangle', f: 1400, t: 0.09, d: 0.1, g: 0.12 });
    },
    rtick() { tone({ type: 'square', f: 880 + Math.random() * 120, d: 0.02, g: 0.05 }); },
    clunk() { // 릴이 철컥 멈춤
      tone({ type: 'square', f: 170, f2: 62, d: 0.13, g: 0.3 });
      noise({ type: 'lowpass', f: 900, d: 0.09, g: 0.35 });
    },
    tension() { tone({ type: 'triangle', f: 196, f2: 392, d: 0.9, g: 0.09, a: 0.7 }); },
    lever() {
      tone({ type: 'sawtooth', f: 240, f2: 90, d: 0.3, g: 0.12 });
      noise({ type: 'bandpass', f: 600, f2: 200, d: 0.25, g: 0.18, q: 1.5 });
      tone({ type: 'square', f: 120, f2: 60, t: 0.32, d: 0.1, g: 0.2 });
    },
    jackpot() { // 맞춰졌을 때 번쩍이는 차임(돈 소리 아님)
      [988, 1319, 1568, 1976, 2637].forEach((f, i) => tone({ type: 'square', f, t: i * 0.06, d: 0.14, g: 0.09 }));
      [1319, 1976].forEach(f => tone({ type: 'sine', f, t: 0.34, d: 0.6, g: 0.16, a: 0.01 }));
    },
    flip() { noise({ type: 'bandpass', f: 3200, f2: 1200, d: 0.11, g: 0.26, q: 1.2 }); tone({ type: 'triangle', f: 300, f2: 160, d: 0.08, g: 0.12 }); },
    deal() { noise({ type: 'bandpass', f: 1800, f2: 4200, d: 0.08, g: 0.16, q: 1.5 }); },
    fanfare() {
      [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'square', f, t: i * 0.12, d: 0.2, g: 0.16 }));
      [523, 659, 784, 1047].forEach(f => tone({ type: 'sawtooth', f, t: 0.52, d: 0.95, g: 0.1, a: 0.02 }));
      tone({ type: 'sine', f: 262, t: 0.52, d: 1, g: 0.3 });
    },
  };
}

/* ---------- 드립 자막 ---------- */
const DRIP = [
  '어… 이 조합 괜찮나?', '한쪽에 고수가 몰리는 느낌인데요', '벌써 채팅창이 싸늘합니다', '이 판, 누가 먼저 탈주할까요',
  '운명은 때로 잔인합니다', '지금 표정 관리 하시는 분 계시죠?', '서로 눈 마주치지 마세요', '팀 구성은 원래 사고입니다',
  '이쯤 되면 증강이 문제가 아닙니다', '누군가의 오늘 밤이 결정됩니다', '양심에 손을 얹어도 소용없어요', '쉿. 이 분위기를 즐기세요',
  '여기서 핑 찍는 사람이 범인입니다', '벌써 누가 탓할지 정해졌습니다',
];
const HANG = ['…어? 저쪽 아니에요?', '잠깐만요, 이거 넘어가는데', '설마 저쪽으로…?', '아 흔들린다, 흔들려'];
const AFTERFAKE = ['낚였죠? ㅋㅋㅋ', '안 넘어갔습니다. 아쉽네요', '심장 괜찮으세요?'];
const REACT = [
  n => `${n}님 입성. 도망은 안 됩니다`, n => `${n}, 팀 배정 완료. 환불은 없습니다`, n => `${n}님 합류. 박수 대신 ㅋㅋㅋ`,
  n => `${n}, 이제 와서 표정 바꿔도 소용없어요`, n => `${n}님, 오늘 컨디션이 중요해졌습니다`,
];

/* ---------- 연출 목록 ---------- */
const FX_KINDS = ['pinball', 'swirl', 'roulette', 'slot', 'cards'];
const FX_NAME = { pinball: '네온 핀볼', swirl: '스티커 소용돌이', roulette: '룰렛', slot: '슬롯머신', cards: '카드 딜링' };
const FX_ICON = {
  pinball: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 10v36l16 12M58 10v36L42 58" stroke="var(--pink)" stroke-width="5" fill="none"/><path d="M16 8L32 23L20 36L37 48" fill="none" stroke="var(--yellow)" stroke-width="3"/><g fill="var(--mint)"><circle cx="18" cy="24" r="4"/><circle cx="46" cy="24" r="4"/><circle cx="32" cy="36" r="4"/></g><circle cx="40" cy="48" r="9" fill="var(--yellow)"/></svg>',
  swirl: '<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#000" stroke-width="2.5" stroke-linejoin="round"><rect x="6" y="10" width="28" height="15" rx="4" transform="rotate(-14 20 17)" style="fill:var(--pink)"/><rect x="30" y="22" width="28" height="15" rx="4" transform="rotate(12 44 29)" style="fill:var(--yellow)"/><rect x="10" y="42" width="28" height="15" rx="4" transform="rotate(-6 24 49)" style="fill:var(--mint)"/></g></svg>',
  roulette: '<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#000" stroke-width="2" stroke-linejoin="round"><path d="M32 32L32 6A26 26 0 0 1 54.5 19Z" style="fill:var(--pink)"/><path d="M32 32L54.5 19A26 26 0 0 1 54.5 45Z" style="fill:var(--mint)"/><path d="M32 32L54.5 45A26 26 0 0 1 32 58Z" style="fill:var(--pink)"/><path d="M32 32L32 58A26 26 0 0 1 9.5 45Z" style="fill:var(--mint)"/><path d="M32 32L9.5 45A26 26 0 0 1 9.5 19Z" style="fill:var(--pink)"/><path d="M32 32L9.5 19A26 26 0 0 1 32 6Z" style="fill:var(--mint)"/><circle cx="32" cy="32" r="5" style="fill:var(--yellow)"/><path d="M32 12L27 1H37Z" style="fill:var(--yellow)"/></g></svg>',
  slot: '<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#000" stroke-width="2.5" stroke-linejoin="round"><rect x="5" y="12" width="44" height="40" rx="6" style="fill:var(--bg3)"/><rect x="9" y="22" width="11" height="20" rx="2" style="fill:var(--pink)"/><rect x="21" y="22" width="11" height="20" rx="2" style="fill:var(--mint)"/><rect x="33" y="22" width="12" height="20" rx="2" style="fill:var(--yellow)"/><path d="M54 40V20" stroke-width="3.5"/><circle cx="54" cy="16" r="5.5" style="fill:var(--red)"/></g></svg>',
  cards: '<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#000" stroke-width="2.5" stroke-linejoin="round"><rect x="8" y="12" width="26" height="38" rx="4" transform="rotate(-12 21 31)" style="fill:var(--bg3)"/><rect x="28" y="12" width="26" height="38" rx="4" transform="rotate(10 41 31)" style="fill:var(--mint)"/></g><text x="41" y="39" text-anchor="middle" transform="rotate(10 41 31)" style="font:800 20px var(--f-title);fill:#000">B</text><text x="19" y="38" text-anchor="middle" transform="rotate(-12 21 31)" style="font:800 20px var(--f-title);fill:var(--yellow)">?</text></svg>',
  random: '<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#000" stroke-width="2.5" stroke-linejoin="round"><rect x="10" y="10" width="44" height="44" rx="9" transform="rotate(-8 32 32)" style="fill:var(--yellow)"/></g><g transform="rotate(-8 32 32)" style="fill:#000"><circle cx="22" cy="22" r="4"/><circle cx="42" cy="22" r="4"/><circle cx="32" cy="32" r="4"/><circle cx="22" cy="42" r="4"/><circle cx="42" cy="42" r="4"/></g></svg>',
};
const FX_OPTS = [
  ['pinball', '네온 핀볼', '핀을 튕겨 팀에 착지'],
  ['swirl', '소용돌이', '이름표가 휘몰아치다 쾅'],
  ['roulette', '룰렛', '쇠구슬이 떨어진 칸이 내 팀'],
  ['slot', '슬롯머신', '릴이 철컥, 팀이 맞춰진다'],
  ['cards', '카드 딜링', '뒤집어야 팀이 보인다'],
  ['random', '랜덤', '다섯 가지 중 하나'],
];

/* ---------- 본체 ---------- */
const CANCEL = Symbol('cancel');
const REDUCE = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
const tr = (x, y, r, s) => `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${s})`;
const colorOf = name => { let h = 0; for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) % 5; return h; };
const TEAM_LABEL = { a: 'A', b: 'B' };

export function openShuffle(party, opts = {}) {
  const members = party.members || [];
  const replay = opts.replay || null;
  const canSave = !replay && !opts.quick;
  const sfx = makeSfx();

  const root = document.createElement('div');
  root.className = 'sf-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '팀 섞기');
  root.tabIndex = -1;
  root.innerHTML = '<div class="sf-view"></div>';
  const view = root.firstElementChild;
  const prevFocus = document.activeElement;
  document.body.appendChild(root);
  document.documentElement.classList.add('sf-lock');

  const S = {
    checked: new Set(members.map(m => m.id)),
    guests: [],
    way: 'random',
    fx: 'pinball',
    last: null,       // 마지막 결과 {teams, method, people}
    stopShow: null,   // 진행 중 연출 취소 함수
    closed: false,
  };

  function close() {
    if (S.closed) return;
    S.closed = true;
    if (S.stopShow) S.stopShow();
    sfx.silence(); setTimeout(() => sfx.close(), 500);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', close);
    window.removeEventListener('resize', onResize);
    document.documentElement.classList.remove('sf-lock');
    root.remove();
    if (opts.quick && location.hash === '#/shuffle') location.replace('#/');
    if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch { /* 무시 */ } }
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...root.querySelectorAll('button, input, [tabindex="0"]')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  let onResizeFn = null;
  function onResize() { if (onResizeFn) onResizeFn(); }
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', close);
  window.addEventListener('resize', onResize);

  /* ===== 준비 화면 ===== */
  function currentPeople() {
    const ms = members.filter(m => S.checked.has(m.id));
    const names = [...ms.map(m => m.nick), ...S.guests];
    const labels = uniqueLabels(names);
    return names.map((_, i) => ({
      name: labels[i],
      score: i < ms.length ? scoreOf(ms[i].feelTier || ms[i].tier) : MID_SCORE,
      guest: i >= ms.length,
    }));
  }
  const total = () => S.checked.size + S.guests.length;

  function showPrep() {
    S.stopShow = null;
    view.className = 'sf-view';
    view.innerHTML = `
    <div class="sf-prep"><div class="sf-panel">
      <div class="sf-ph"><h2 class="sf-h">팀 섞기 <small>2–10명</small></h2><button type="button" class="btn sm ghost" data-x>닫기</button></div>
      <p class="meta sf-sub">${opts.quick ? '바로 섞기 · 결과는 이 화면에서만 볼 수 있어요.' : esc(party.title) + ' · 체크한 멤버가 참가해요.'}</p>
      <div class="sf-roster"><div class="sf-sec" ${opts.quick ? 'hidden' : ''}><h3 class="h3">참가 멤버</h3><div class="sf-picks" data-picks></div></div>
      <div class="sf-sec"><h3 class="h3">${opts.quick ? '참가자' : '손님 추가'}</h3>
        <form class="sf-guestform" novalidate>
          <input class="input" name="g" aria-label="참가자 이름" autocomplete="off" placeholder="닉네임을 쉼표로 구분해 입력">
          <button class="btn sm" type="submit">추가</button>
        </form>
        <div class="sf-guests" data-guests></div>
        <p class="hint">한 명당 10자까지 · 쉼표나 줄바꿈으로 여러 명을 추가해요.</p>
        ${opts.quick ? '<button type="button" class="btn sm ghost" data-sample>예시 10명 채우기</button>' : '<p class="hint">손님은 중간 점수로 계산해요.</p>'}
        <button type="button" class="btn sm ghost" data-clear>입력한 이름 지우기</button>
      </div>
      </div><div class="sf-options"><div class="sf-sec" ${opts.quick ? 'hidden' : ''}><h3 class="h3">팀 배정 방식</h3>
        <div class="sf-ways" role="radiogroup" aria-label="섞는 방식">
          <label class="sf-way"><input type="radio" name="way" value="random"><span><b>완전 랜덤</b><em>운명에 맡긴다</em></span></label>
          <label class="sf-way"><input type="radio" name="way" value="balance"><span><b>체감 티어 균형</b><em>팀 점수 차이를 줄여요</em></span></label>
        </div>
      </div>
      <div class="sf-sec"><h3 class="h3">게임 선택</h3>
        <div class="sf-fxs" role="radiogroup" aria-label="섞는 연출">
          ${FX_OPTS.map(([v, n, d]) => `<label class="sf-fxo ${v}"><input type="radio" name="fx" value="${v}"><span><i class="sf-fxo-ic">${FX_ICON[v]}</i><b>${n}</b><em>${d}</em></span></label>`).join('')}
        </div>
      </div>
      </div><div class="sf-dock"><p class="sf-count" data-count role="status"></p>
      <div class="sf-ph-foot"><button type="button" class="btn primary" data-go>섞기 시작</button></div></div>
    </div></div>`;
    const picks = view.querySelector('[data-picks]');
    const gbox = view.querySelector('[data-guests]');
    const count = view.querySelector('[data-count]');
    view.scrollTop = 0;
    const go = view.querySelector('[data-go]');

    const drawCount = () => {
      const n = total();
      view.querySelector('[data-clear]').hidden = !S.guests.length;
      const sample = view.querySelector('[data-sample]');
      if (sample) sample.hidden = !!n;
      const big = Math.ceil(n / 2), sm = Math.floor(n / 2);
      count.textContent = n < 2 ? `${n}명 · 최소 2명 필요` : `${n}명 → ${big === sm ? `${big} 대 ${sm}` : `${big} 대 ${sm}`}`;
      go.disabled = n < 2;
    };
    const drawPicks = () => {
      picks.innerHTML = members.length ? members.map(m => `
        <label class="sf-pick"><input type="checkbox" value="${esc(m.id)}" ${S.checked.has(m.id) ? 'checked' : ''}>
          ${avatar(m.nick, true)}<span class="sf-pick-n">${esc(m.nick)}</span>
          <span class="sf-pick-t">${esc(m.feelTier || m.tier || '티어 미정')}</span></label>`).join('')
        : '<p class="meta">참석자가 없어요.</p>';
      picks.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        if (inp.checked) {
          if (total() >= 10) { inp.checked = false; toast('최대 10명까지만 섞을 수 있어요.', 'err'); return; }
          S.checked.add(inp.value);
        } else S.checked.delete(inp.value);
        drawCount();
      }));
    };
    const drawGuests = () => {
      gbox.innerHTML = S.guests.map((g, i) => `<span class="sf-guest"><span>${esc(g)}</span><button type="button" data-rm="${i}" aria-label="${esc(g)} 빼기">×</button></span>`).join('');
      gbox.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { S.guests.splice(Number(b.dataset.rm), 1); drawGuests(); drawCount(); }));
    };
    view.querySelector('[data-sample]')?.addEventListener('click', () => {
      S.guests = ['감자','모찌','새벽반','탱커요','핑장인','딸기','구름','막판만','두부','점멸없음'];
      drawGuests(); drawCount();
    });
    view.querySelector('[data-clear]').onclick = () => { S.guests = []; drawGuests(); drawCount(); };
    drawPicks(); drawGuests(); drawCount();

    view.querySelectorAll('[name=way]').forEach(r => {
      r.checked = r.value === S.way;
      r.addEventListener('change', () => { S.way = r.value; });
    });
    view.querySelectorAll('[name=fx]').forEach(r => {
      r.checked = r.value === S.fx;
      r.addEventListener('change', () => { S.fx = r.value; });
    });
    view.querySelector('[name=g]').addEventListener('paste', e => {
      const text = e.clipboardData?.getData('text');
      if (text && /[\r\n]/.test(text)) {
        e.preventDefault();
        e.target.setRangeText(text.trim().replace(/[\r\n]+/g, ','), e.target.selectionStart, e.target.selectionEnd, 'end');
      }
    });
    view.querySelector('.sf-guestform').addEventListener('submit', e => {
      e.preventDefault();
      const inp = e.target.elements.g;
      const batch = inp.value.split(/[,，]/).map(n=>n.trim()).filter(Boolean);
      const v = batch.length;
      if (!v) return toast('손님 이름을 적어 주세요.', 'err');
      if (batch.some(n=>[...n].length > 10)) return toast('이름은 10자까지예요.', 'err');
      if (total() + v > 10) return toast('최대 10명까지만 섞을 수 있어요.', 'err');
      const taken = [...members.filter(m => S.checked.has(m.id)).map(m => m.nick), ...S.guests].map(x => shortName(x).toLowerCase());
      if (new Set([...taken, ...batch.map(n=>n.toLowerCase())]).size !== taken.length + v) return toast('같은 이름이 이미 있어요.', 'err');
      S.guests.push(...batch); inp.value = ''; drawGuests(); drawCount(); inp.focus();
    });
    view.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close));
    go.addEventListener('click', () => {
      if (total() < 2) return toast('최소 2명이 필요해요.', 'err');
      sfx.ensure(); // 사용자 클릭 안에서 소리 시작
      startNew();
    });
    go.focus({ preventScroll: true });
  }

  /* ===== 결과 계산 + 연출 시작 ===== */
  function startNew() {
    const people = currentPeople();
    let teams;
    try { teams = computeTeams(people, S.way); }
    catch (e) { toast(e.message || '섞다가 넘어졌어요. 다시 해봐요.', 'err'); return; }
    const scoreOfName = new Map(people.map(p => [p.name, p.score]));
    S.last = { teams, method: S.way, names: teamNames(teams.a.concat(['|'], teams.b).join(',')), scoreOfName, saved: false };
    play(S.last, false);
  }

  function play(result, skipIntro) {
    if (S.stopShow) S.stopShow();
    if (REDUCE() || skipIntro) { showResult(result, false); return; }
    // 저장된 팀 다시 보기는 준비 화면이 없으니 무작위 연출
    const want = replay ? 'random' : S.fx;
    const fx = FX_KINDS.includes(want) ? want : pickOne(FX_KINDS);
    result.fx = fx;
    showStage(result, fx);
  }

  /* ===== 연출 ===== */
  function showStage(result, fx = 'swirl') {
    const { teams, method, names } = result;
    const isSwirl = fx === 'swirl' || !FX[fx];
    const order = buildOrder(teams);
    const N = order.length;
    const R = N - 2; // 일반 공개 인원(마지막 두 명은 특별 연출)
    view.scrollTop = 0;
    view.className = 'sf-view sf-view-stage' + (isSwirl ? '' : ' sf-fx sf-fx-' + fx);
    view.innerHTML = `
      <div class="sf-top">
        <span class="sf-prog pl-num" data-prog>0/${N}</span>
        <span class="sf-method">${method === 'balance' ? '체감 티어 균형' : '완전 랜덤'} · ${FX_NAME[isSwirl ? 'swirl' : fx]}</span>
        <span class="sf-top-gap"></span>
        <button type="button" class="btn sm ghost" data-mute aria-pressed="${sfx.muted}">${sfx.muted ? '소리 꺼짐' : '소리 켜짐'}</button>
        <button type="button" class="btn sm" data-skip>건너뛰기</button>
      </div>
      <div class="sf-stage">
        <section class="sf-board a" data-board="a"><h3><i>A</i><span data-tn="a"></span></h3><div class="sf-slots" data-slots="a"></div></section>
        <div class="sf-arena" data-arena>${isSwirl ? '' : '<div class="sf-fxbox" data-box></div>'}<div class="sf-cap" data-cap aria-live="polite"></div></div>
        <section class="sf-board b" data-board="b"><h3><i>B</i><span data-tn="b"></span></h3><div class="sf-slots" data-slots="b"></div></section>
      </div>
      <div class="sf-black" data-black><span>……</span></div>`;
    const stage = view.querySelector('.sf-stage');
    const arena = view.querySelector('[data-arena]');
    const cap = view.querySelector('[data-cap]');
    const black = view.querySelector('[data-black]');
    const prog = view.querySelector('[data-prog]');
    const boards = { a: view.querySelector('[data-board=a]'), b: view.querySelector('[data-board=b]') };
    view.querySelector('[data-tn=a]').textContent = names[0];
    view.querySelector('[data-tn=b]').textContent = names[1];
    const slots = { a: [], b: [] };
    ['a', 'b'].forEach(t => {
      const box = view.querySelector(`[data-slots=${t}]`);
      box.innerHTML = teams[t].map(() => '<div class="sf-slot"><span class="sf-slot-n">?</span></div>').join('');
      slots[t] = [...box.children];
    });
    const used = { a: 0, b: 0 };
    let placed = 0;

    /* 취소·대기 도구 */
    let cancelled = false;
    const waiters = new Set();
    const anims = new Set();
    const tweens = new Set();
    let raf = 0, capT = 0;
    const wait = ms => new Promise((res, rej) => {
      if (cancelled) return rej(CANCEL);
      const w = { rej, t: setTimeout(() => { waiters.delete(w); res(); }, ms) };
      waiters.add(w);
    });
    function stopAll() {
      if (cancelled) return;
      cancelled = true;
      cancelAnimationFrame(raf);
      clearTimeout(capT);
      waiters.forEach(w => { clearTimeout(w.t); w.rej(CANCEL); });
      waiters.clear();
      anims.forEach(a => { try { a.cancel(); } catch { /* 무시 */ } });
      anims.clear();
      tweens.forEach(o => { cancelAnimationFrame(o.id); o.rej(CANCEL); });
      tweens.clear();
      sfx.silence();
      onResizeFn = null;
    }
    S.stopShow = stopAll;
    const anim = (el, kf, o) => new Promise((res, rej) => {
      if (cancelled) return rej(CANCEL);
      const a = el.animate(kf, { fill: 'forwards', ...o });
      anims.add(a);
      a.onfinish = () => {
        anims.delete(a);
        try { a.commitStyles(); } catch { /* 무시 */ }
        try { a.cancel(); } catch { /* 무시 */ }
        res();
      };
      a.oncancel = () => rej(CANCEL);
    });

    // 프레임마다 fn(0~1)을 부르는 시간 진행. 취소되면 CANCEL
    const tween = (ms, fn) => new Promise((res, rej) => {
      if (cancelled) return rej(CANCEL);
      const o = { rej, id: 0 };
      tweens.add(o);
      const t0 = performance.now();
      const step = now => {
        if (cancelled) return;
        const u = Math.min(1, (now - t0) / ms);
        try { fn(u); } catch (e) { tweens.delete(o); rej(e); return; }
        if (u < 1) o.id = requestAnimationFrame(step); else { tweens.delete(o); res(); }
      };
      o.id = requestAnimationFrame(step);
    });
    const bg = p => { p.catch(() => {}); return p; };

    /* 자막 */
    function say(text, o = {}) {
      cap.textContent = text;
      cap.className = 'sf-cap' + (o.big ? ' big' : '') + (o.keep ? ' keep' : '');
      void cap.offsetWidth;
      cap.classList.add('pop');
    }
    const dripPool = [];
    const nextDrip = () => { if (!dripPool.length) dripPool.push(...DRIP.slice().sort(() => Math.random() - 0.5)); return dripPool.pop(); };

    /* 이름표 */
    const vert = () => window.matchMedia('(max-width: 719px)').matches;
    const SPOT = () => (vert() ? 1.35 : 1.7);
    let cx = 0, cy = 0, RAD = 100;
    const tags = !isSwirl ? [] : order.map(item => {
      const el = document.createElement('div');
      el.className = `sf-tag c${colorOf(item.name)}`;
      el.innerHTML = `<span class="sf-tag-n"></span><small class="sf-tag-b"></small>`;
      el.firstChild.textContent = item.name;
      stage.appendChild(el);
      return { ...item, el, state: 'orbit', th: rnd(0, 6.28), rf: rnd(0.55, 1.08), w: rnd(0.8, 1.3) * (Math.random() < 0.5 ? 1 : -1), r0: rnd(-12, 12), x: 0, y: 0, r: 0, s: 0.9 };
    });
    const byName = new Map(tags.map(t => [t.name, t]));
    function layout() {
      const sr = stage.getBoundingClientRect(), ar = arena.getBoundingClientRect();
      cx = ar.left + ar.width / 2 - sr.left;
      cy = ar.top + ar.height / 2 - sr.top;
      RAD = Math.min(ar.width, ar.height) / 2 * 0.78;
      tags.forEach(t => { t.el.style.left = cx + 'px'; t.el.style.top = cy + 'px'; });
    }
    onResizeFn = layout;
    layout();

    /* 궤도 루프 */
    let speed = 0.3, spread = 1, tSpeed = 0.3, tSpread = 1, idleS = 0.9, last = performance.now();
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const k = Math.min(1, dt * 2.5);
      speed += (tSpeed - speed) * k; spread += (tSpread - spread) * k;
      for (const t of tags) {
        if (t.state !== 'orbit') continue;
        t.th += t.w * speed * dt;
        const rr = RAD * spread * t.rf;
        t.x = Math.cos(t.th) * rr; t.y = Math.sin(t.th) * rr * 0.82;
        t.r = t.r0 + Math.sin(t.th * 2) * 16; t.s = idleS;
        t.el.style.transform = tr(t.x, t.y, t.r, t.s);
      }
      raf = requestAnimationFrame(frame);
    }
    if (isSwirl) raf = requestAnimationFrame(frame);
    tags.forEach(t => { t.el.style.transform = tr(0, 0, 0, 0.1); t.el.style.opacity = '0'; });

    /* 보조 연출 */
    function shake() {
      root.classList.remove('sf-shake'); void root.offsetWidth; root.classList.add('sf-shake');
      setTimeout(() => root.classList.remove('sf-shake'), 420);
    }
    function ring(el, cls = '') {
      const sr = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
      const d = document.createElement('div');
      d.className = 'sf-ring ' + cls;
      d.style.left = (r.left + r.width / 2 - sr.left) + 'px';
      d.style.top = (r.top + r.height / 2 - sr.top) + 'px';
      stage.appendChild(d);
      setTimeout(() => d.remove(), 700);
    }
    function setHot(team) {
      boards.a.classList.toggle('hot', team === 'a' || team === 'both');
      boards.b.classList.toggle('hot', team === 'b' || team === 'both');
    }
    function fill(slot, name, team) {
      slot.classList.add('on', 'sf-stampin');
      slot.firstChild.textContent = name;
      ring(slot, team);
      placed++; prog.textContent = `${placed}/${N}`;
    }
    async function fly(tag, team, from) {
      const slot = slots[team][used[team]++];
      const sr = stage.getBoundingClientRect(), r = slot.getBoundingClientRect();
      const dx = r.left + r.width / 2 - sr.left - cx, dy = r.top + r.height / 2 - sr.top - cy;
      sfx.whoosh();
      await anim(tag.el, [{ transform: tr(from.x, from.y, from.r || 0, from.s) }, { transform: tr(dx, dy, 0, 0.8) }],
        { duration: 400, easing: 'cubic-bezier(.7,0,1,.5)' });
      tag.el.style.display = 'none'; tag.state = 'gone';
      fill(slot, tag.name, team);
      shake(); sfx.thud();
    }

    /* 룰렛: 두 팀 보드가 번갈아 깜빡이다 점점 느려지고, 가끔 한 번 멈칫 */
    async function roulette(tag, T, fake) {
      const sp = SPOT(), lean = vert() ? 34 : 70;
      const pos = t => (vert() ? [0, t === 'a' ? -lean : lean] : [t === 'a' ? -lean : lean, 0]);
      let k = Math.max(6, Math.round(T * 7));
      const seq = []; let cur = tag.team;
      for (let j = k - 1; j >= 0; j--) { seq[j] = cur; cur = cur === 'a' ? 'b' : 'a'; }
      const ws = []; for (let j = 0; j < k - 1; j++) ws.push(0.35 + 2.4 * Math.pow(j / (k - 1), 2));
      const extra = fake ? 0.75 : 0;
      const sum = ws.reduce((s, w, j) => s + (fake && j === k - 2 ? 0 : w), 0);
      const scale = (T - extra) / sum;
      for (let j = 0; j < k; j++) {
        const t = seq[j];
        setHot(t);
        const [px, py] = pos(t);
        tag.el.style.transform = tr(px, py, t === 'a' ? -9 : 9, sp);
        sfx.tick(j / k);
        if (j === k - 1) break;
        if (fake && j === k - 2) {
          say(pickOne(HANG));
          tag.el.classList.add('quiver');
          await wait(extra * 1000);
          tag.el.classList.remove('quiver');
        } else {
          await wait(Math.max(55, ws[j] * scale * 1000));
        }
      }
      sfx.ding();
      if (fake) say(pickOne(AFTERFAKE));
      tag.el.style.transform = tr(0, 0, 0, sp);
      tag.el.classList.add('locked');
      await wait(260);
    }

    async function regular(i, item) {
      const tag = byName.get(item.name);
      const sp = SPOT();
      say(i === R - 1 && R > 1 ? '슬슬 판이 보입니다. 그리고 남은 건 단 둘…' : nextDrip());
      tag.state = 'held';
      tag.el.classList.add('held'); tag.el.style.opacity = '1';
      tag.el.style.zIndex = '12';
      await anim(tag.el, [{ transform: tr(tag.x, tag.y, tag.r, tag.s) }, { transform: tr(0, 0, 0, sp) }], { duration: 280, easing: 'cubic-bezier(.2,1.4,.4,1)' });
      const T = R <= 1 ? 1.3 : 0.8 + 1.4 * (i / (R - 1));
      await roulette(tag, T, i > 0 && Math.random() < 0.8);
      setHot(null);
      tag.el.classList.remove('held');
      await fly(tag, item.team, { x: 0, y: 0, r: 0, s: sp });
      boards[item.team].classList.add('hit'); setTimeout(() => boards[item.team].classList.remove('hit'), 300);
      say(pickOne(REACT)(item.name));
      await wait(250);
    }

    async function finale(pair) {
      const sc = N <= 4 ? 0.75 : 1;
      const A = pair.find(p => p.team === 'a'), B = pair.find(p => p.team === 'b');
      const two = Math.random() < 0.5 ? [A, B] : [B, A];
      const tA = byName.get(two[0].name), tB = byName.get(two[1].name);
      root.classList.add('sf-dim');
      say('마지막 운명', { big: true, keep: true });
      sfx.riser(1.1 * sc);
      const ys = [-64, 64], sp = vert() ? 1.1 : 1.25;
      [tA, tB].forEach(t => { t.state = 'held'; t.el.style.opacity = '1'; t.el.style.zIndex = '12'; });
      await Promise.all([tA, tB].map((t, i) => anim(t.el, [{ transform: tr(t.x, t.y, t.r, t.s) }, { transform: tr(0, ys[i], i ? 4 : -4, sp) }], { duration: 700 * sc, easing: 'cubic-bezier(.2,.9,.3,1)' })));
      say(`${tA.name} 그리고 ${tB.name}. 자리는 둘, 팀도 둘.`, { keep: true });
      // 슬로 모션 느낌: 심장 박동 + 이름표 두근
      [tA, tB].forEach(t => t.el.classList.add('beat'));
      const beats = Math.max(2, Math.round(4 * sc));
      for (let i = 0; i < beats; i++) { sfx.beat(); await wait(i < beats - 1 ? 520 : 400); }
      say('어느 쪽일까요…', { keep: true });
      await wait(450 * sc);
      // 암전
      sfx.drumroll(1.5 * sc);
      black.classList.add('on');
      await wait(520);
      [tA, tB].forEach(t => t.el.classList.remove('beat'));
      setHot('both');
      await wait(1000 * sc);
      // 동시 공개
      black.classList.remove('on');
      black.classList.add('flash');
      setTimeout(() => black.classList.remove('flash'), 300);
      sfx.fanfare();
      [tA, tB].forEach((t, i) => {
        t.el.classList.add('rev', 'team-' + t.team);
        t.el.querySelector('.sf-tag-b').textContent = `${TEAM_LABEL[t.team]}팀 · ${names[t.team === 'a' ? 0 : 1]}`;
        t.el.style.transform = tr(0, ys[i], 0, sp * 1.15);
      });
      shake();
      say('동시 공개!', { big: true });
      await wait(1100 * sc);
      setHot(null);
      root.classList.remove('sf-dim');
      await Promise.all([tA, tB].map((t, i) => fly(t, t.team, { x: 0, y: ys[i], r: 0, s: sp * 1.15 })));
      await wait(200);
    }

    // 어느 요소(릴 창·카드·이름판)에서든 이름 스티커를 떼어 팀 보드 칸으로 날려 보낸다
    async function launch(name, team, fromEl, o = {}) {
      const slot = slots[team][used[team]++];
      const sr = stage.getBoundingClientRect(), fr = fromEl.getBoundingClientRect(), r = slot.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = `sf-tag rev team-${team}`;
      el.innerHTML = '<span class="sf-tag-n"></span>';
      el.firstChild.textContent = name;
      el.style.left = (fr.left + fr.width / 2 - sr.left) + 'px';
      el.style.top = (fr.top + fr.height / 2 - sr.top) + 'px';
      el.style.transform = tr(0, 0, 0, 1);
      el.style.zIndex = '30';
      stage.appendChild(el);
      if (o.onStart) o.onStart();
      const dx = r.left + r.width / 2 - (fr.left + fr.width / 2), dy = r.top + r.height / 2 - (fr.top + fr.height / 2);
      sfx.whoosh();
      try {
        await anim(el, [{ transform: tr(0, 0, 0, 1) }, { transform: tr(dx, dy, 0, 0.8) }], { duration: 320, easing: 'cubic-bezier(.7,0,1,.5)' });
      } finally { el.remove(); }
      fill(slot, name, team);
      shake(); sfx.thud();
      boards[team].classList.add('hit'); setTimeout(() => boards[team].classList.remove('hit'), 300);
    }
    function flash() {
      black.classList.remove('on'); black.classList.add('flash');
      setTimeout(() => black.classList.remove('flash'), 300);
    }

    async function runFx() {
      const box = view.querySelector('[data-box]');
      const c = {
        box, root, black, teams, names, order, N, R, sfx, say, wait, anim, tween, launch, flash, bg,
        setHot, shake, ring, colorOf, shuffled: arr => shuffled(arr, Math.random),
        nextDrip, hang: () => pickOne(HANG), afterFake: () => pickOne(AFTERFAKE), react: n => pickOne(REACT)(n),
      };
      try {
        await FX[fx](c);
        say('대진표 완성!', { big: true });
        sfx.fanfare();
        await wait(900);
        stopAll();
        showResult(result, true);
      } catch (e) {
        if (e !== CANCEL) { console.error(e); stopAll(); showResult(result, false); }
      }
    }

    async function run() {
      try {
        say('자, 운명의 시간입니다');
        await wait(60);
        for (let i = 0; i < tags.length; i++) {
          const t = tags[i];
          t.el.style.opacity = '1';
          // 등장: 중앙에서 튀어나옴(궤도 루프가 곧 위치를 이어받는다)
          t.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: 'none' });
          if (i % 2 === 0) await wait(Math.max(25, 300 / N));
        }
        // 소용돌이
        const vms = 1800 + 110 * N;
        sfx.riser(vms / 1000);
        tSpeed = 7; tSpread = 0.3; idleS = 1;
        await wait(vms * 0.6);
        tSpread = 0.14; tSpeed = 9;
        await wait(vms * 0.4);
        sfx.whoosh();
        tSpeed = 0.4; tSpread = 0.95; idleS = 0.72;
        tags.forEach(t => t.el.classList.add('dim'));
        await wait(500);
        for (let i = 0; i < R; i++) {
          const item = order[i];
          byName.get(item.name).el.classList.remove('dim');
          await regular(i, item);
          await wait(120);
        }
        tags.forEach(t => t.el.classList.remove('dim'));
        await finale(order.slice(R));
        say('대진표 완성!', { big: true });
        sfx.fanfare();
        await wait(900);
        stopAll();
        showResult(result, true);
      } catch (e) {
        if (e !== CANCEL) { console.error(e); stopAll(); showResult(result, false); }
      }
    }

    view.querySelector('[data-skip]').addEventListener('click', () => { stopAll(); showResult(result, false); });
    const mute = view.querySelector('[data-mute]');
    mute.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      mute.textContent = sfx.muted ? '소리 꺼짐' : '소리 켜짐';
      mute.setAttribute('aria-pressed', String(sfx.muted));
    });
    view.querySelector('[data-skip]').focus({ preventScroll: true });
    if (isSwirl) run(); else runFx();
  }

  /* ===== 결과(대진표 스티커판) ===== */
  function showResult(result, celebrate) {
    if (S.stopShow) S.stopShow();
    S.stopShow = null;
    onResizeFn = null;
    root.classList.remove('sf-dim', 'sf-shake');
    const { teams, method, names } = result;
    const list = t => teams[t].map((n, i) => `<li class="sf-res-n c${colorOf(n)}" style="--r:${(i % 2 ? 1 : -1) * (1 + (i % 3) * 0.6)}deg"><span>${esc(n)}</span></li>`).join('');
    const scoreLine = method === 'balance' && result.teams.sa != null
      ? `<p class="meta sf-bal">체감 점수 ${result.teams.sa.toFixed(1)} : ${result.teams.sb.toFixed(1)} · 합계 차이 ${Math.abs(teams.sa - teams.sb).toFixed(1)}</p>` : '';
    const saved = !!result.saved;
    view.className = 'sf-view sf-view-result';
    view.innerHTML = `
      <div class="sf-res">
        <div class="sf-res-head">
          <h2 class="sf-h">${replay ? '저장된 대진표' : '대진표 완성'}</h2>
          <p class="meta">${esc(party.title)} · ${method === 'balance' ? '체감 티어 균형' : '완전 랜덤'}</p>
          ${scoreLine}
        </div>
        <div class="sf-versus">
          <section class="sf-team a"><h3><i>A</i><span>${esc(names[0])}</span><b class="pl-num">${teams.a.length}</b></h3><ul>${list('a')}</ul></section>
          <div class="sf-vs" aria-hidden="true">VS</div>
          <section class="sf-team b"><h3><i>B</i><span>${esc(names[1])}</span><b class="pl-num">${teams.b.length}</b></h3><ul>${list('b')}</ul></section>
        </div>
        <div class="sf-res-foot">
          ${canSave ? `<button type="button" class="btn primary" data-save ${saved ? 'disabled' : ''}>${saved ? '확정됨' : '이 팀으로 확정'}</button>` : ''}
          <button type="button" class="btn ${canSave ? '' : 'primary'}" data-copy>팀 명단 복사</button>
          <button type="button" class="btn" data-again>${replay ? '연출 다시 보기' : '다시 섞기'}</button>
          <button type="button" class="btn ghost" data-x>닫기</button>
        </div>
        ${canSave ? '<p class="hint sf-hint">확정을 눌러야 모집 카드에 저장돼요. 안 누르면 이 화면과 함께 사라집니다.</p>' : ''}
      </div>`;
    if (celebrate) { confetti(); sfx.thud(); }
    view.querySelector('[data-x]').addEventListener('click', close);
    view.querySelector('[data-again]').addEventListener('click', () => {
      if (replay) { sfx.ensure(); play(result, false); return; }
      showPrep(); // 준비 화면으로: 사람·방식·연출을 다시 고를 수 있다
    });
    view.querySelector('[data-copy]').onclick = async () => {
      const text = 'A팀 · ' + teams.a.join(', ') + '\nB팀 · ' + teams.b.join(', ');
      try { await navigator.clipboard.writeText(text); toast('팀 명단을 복사했어요'); }
      catch { window.prompt('팀 명단을 직접 복사해 주세요', text); }
    };
    const sv = view.querySelector('[data-save]');
    if (sv) sv.addEventListener('click', async () => {
      if (typeof store.saveTeams !== 'function') { toast('팀 저장 기능이 아직 준비되지 않았어요.', 'err'); return; }
      sv.disabled = true;
      try {
        const updated = await store.saveTeams(party.id, { a: teams.a, b: teams.b, method });
        result.saved = true;
        sv.textContent = '확정됨';
        toast('팀 확정. 이제 도망은 없습니다.');
        if (opts.onSaved) opts.onSaved(updated);
      } catch (e) {
        sv.disabled = false;
        toast(e.message || '저장하다 넘어졌어요. 다시 눌러 봐요.', 'err');
      }
    });
    (sv && !sv.disabled ? sv : view.querySelector('[data-again]')).focus({ preventScroll: true });
  }

  function confetti() {
    if (REDUCE()) return;
    const box = document.createElement('div');
    box.className = 'sf-confetti';
    let h = '';
    for (let i = 0; i < 70; i++) {
      h += `<i class="k${i % 4}" style="left:${rnd(0, 100).toFixed(1)}%;--d:${rnd(0, 0.9).toFixed(2)}s;--t:${rnd(2.2, 3.8).toFixed(2)}s;--w:${rnd(-80, 80).toFixed(0)}px;--rot:${rnd(180, 900).toFixed(0)}deg"></i>`;
    }
    box.innerHTML = h;
    root.appendChild(box);
    setTimeout(() => box.remove(), 5000);
  }

  /* 시작 */
  root.focus({ preventScroll: true });
  if (replay) {
    const teams = { a: (replay.a || []).slice(), b: (replay.b || []).slice() };
    const seed = teams.a.concat(['|'], teams.b).join(',');
    S.last = { teams, method: replay.method === 'balance' ? 'balance' : 'random', names: teamNames(seed), saved: true };
    sfx.ensure();
    play(S.last, false);
  } else {
    showPrep();
  }
  return close;
}

// 저장된 결과를 연출로 다시 보기(저장 안 함)
export function replayShuffle(party) {
  if (!party || !party.teams) return null;
  return openShuffle(party, { replay: party.teams });
}
