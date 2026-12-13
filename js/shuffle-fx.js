// 팀 섞기 연출 모음: 룰렛 / 슬롯머신 / 카드 딜링.
// 결과(order: [{name, team}])는 shuffle.js 가 연출 전에 이미 계산해서 넘긴다. 여기서는 그걸 보여주기만 한다.
// 룰렛의 바늘·슬롯의 릴이 멈추는 자리는 order 의 팀에서 거꾸로 계산해서 정한다(보이는 색 = 실제 배정).
import { esc } from './ui.js';

const E = {
  outQuad: u => 1 - (1 - u) * (1 - u),
  outCubic: u => 1 - Math.pow(1 - u, 3),
  outQuart: u => 1 - Math.pow(1 - u, 4),
  inOut: u => (1 - Math.cos(Math.PI * u)) / 2,
  outBack: u => { const k = 1.9; return 1 + (k + 1) * Math.pow(u - 1, 3) + k * Math.pow(u - 1, 2); },
};
const mod = (x, m) => ((x % m) + m) % m;
const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
const tr = (x, y, r, s) => `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${s})`;

// 값 하나를 여러 구간(legs)으로 움직인다. leg: {to, ms, e, j, on}  to 없으면 제자리 대기(j = 떨림 폭)
function runLegs(c, from, legs, apply) {
  const segs = [];
  let a = from, t0 = 0;
  for (const l of legs) {
    const to = l.to == null ? a : l.to;
    segs.push({ a, to, t0, t1: t0 + l.ms, e: l.e || E.inOut, j: l.j || 0, on: l.on, fired: false });
    a = to; t0 += l.ms;
  }
  const total = t0;
  return c.tween(total, u => {
    const t = u * total;
    let si = segs.length - 1;
    for (let i = 0; i < segs.length; i++) if (t <= segs[i].t1) { si = i; break; }
    for (let i = 0; i <= si; i++) if (!segs[i].fired) { segs[i].fired = true; if (segs[i].on) segs[i].on(); }
    const s = segs[si];
    const lu = s.t1 > s.t0 ? Math.min(1, (t - s.t0) / (s.t1 - s.t0)) : 1;
    let v = s.a + (s.to - s.a) * s.e(lu);
    if (s.j && lu < 1) v += s.j * Math.sin(t * 0.11) * Math.sin(Math.PI * lu);
    apply(v);
  });
}

/* =========================== 룰렛 =========================== */
const WEDGES = 12, WDEG = 30;

function wheelSvg() {
  const R = 89;
  const pt = (a, r) => { const t = a * Math.PI / 180; return [r * Math.sin(t), -r * Math.cos(t)]; };
  let cells = '', pegs = '';
  for (let i = 0; i < WEDGES; i++) {
    const a0 = i * WDEG, a1 = a0 + WDEG;
    const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
    const d = `M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z`;
    const t = i % 2 ? 'b' : 'a';
    cells += `<g class="sf-rl-cell ${t}" data-i="${i}"><path class="cf" d="${d}"/><path class="ch" d="${d}"/><text transform="rotate(${a0 + 15}) translate(0 -62)" text-anchor="middle" dominant-baseline="central">${t === 'a' ? 'A' : 'B'}</text></g>`;
    const [px, py] = pt(a0, R - 3);
    pegs += `<circle class="sf-rl-peg" cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="2.6"/>`;
  }
  return `<svg class="sf-rl-wheel" viewBox="-90 -90 180 180" aria-hidden="true">
    <defs><pattern id="sf-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="7" style="fill:var(--line)"/></pattern></defs>
    ${cells}${pegs}<circle r="15" class="sf-rl-hub"/><circle r="5" class="sf-rl-hub2"/></svg>`;
}
function ringSvg() {
  let b = '';
  for (let i = 0; i < 24; i++) {
    const t = i * 15 * Math.PI / 180;
    b += `<circle class="sf-rl-bulb ${i % 2 ? 'o' : 'e'}" cx="${(94.5 * Math.sin(t)).toFixed(2)}" cy="${(-94.5 * Math.cos(t)).toFixed(2)}" r="2.7"/>`;
  }
  return `<svg class="sf-rl-ring" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="98" class="sf-rl-rim"/>${b}</svg>`;
}

function ballsSvg() {
  const g = (id, a, b) => `<radialGradient id="${id}" cx="35%" cy="30%" r="75%"><stop offset="0" style="stop-color:#fff"/><stop offset=".35" style="stop-color:${a}"/><stop offset="1" style="stop-color:${b}"/></radialGradient>`;
  const ball = (i, id) => `<g class="sf-ball" data-b="${i}" transform="translate(0 0)" style="display:none"><ellipse class="sh" cx="2.2" cy="3" rx="5.3" ry="4.3"/><circle class="bd" r="5.2" fill="url(#${id})"/><circle class="hl" cx="-1.8" cy="-1.9" r="1.5"/></g>`;
  return `<svg class="sf-rl-balls" viewBox="-100 -100 200 200" aria-hidden="true"><defs>${g('sf-bs', 'var(--paper)', 'var(--mute)')}${g('sf-bg', 'var(--yellow)', 'var(--bg3)')}</defs>${ball(0, 'sf-bs')}${ball(1, 'sf-bg')}</svg>`;
}

// 쇠구슬 룰렛: 원판은 시계 방향, 구슬은 바깥 트랙을 반대로 돌다 안쪽으로 내려와 칸막이에 튕기고 한 칸에 든다.
// 각도는 모두 시계 방향(위=0). ψ = 구슬의 원판 기준 각도(칸 i = 30i~30i+30). 멈출 ψ 는 미리 정해진 팀의 칸 안으로 역산한다.
const R_TRACK = 92.5, R_POCKET = 81, SPIN_W = 38;
const targetPsi = (psi0, k, off, mt) => { const m = k * 30 + off; return m + 360 * Math.floor((psi0 - mt - m) / 360); };

async function roulette(c) {
  const { box, N, order, sfx, wait, say } = c;
  const small = N <= 4;
  box.innerHTML = `<div class="sf-rl">
    <div class="sf-rl-box">${ringSvg()}${wheelSvg()}${ballsSvg()}
      <div class="sf-nm sf-rl-pop" data-ball="silver"></div><div class="sf-nm sf-rl-pop sf-rl-pop2" data-ball="gold"></div>
    </div>
    <div class="sf-rl-plate"><div class="sf-nm" data-ball="silver"></div><div class="sf-nm sf-rl-pn2" data-ball="gold"></div></div>
  </div>`;
  const wb = box.querySelector('.sf-rl-box'), wheel = box.querySelector('.sf-rl-wheel');
  const pop = box.querySelector('.sf-rl-pop'), pop2 = box.querySelector('.sf-rl-pop2');
  const pn = box.querySelector('.sf-rl-plate .sf-nm'), pn2 = box.querySelector('.sf-rl-pn2');
  const cells = [...box.querySelectorAll('.sf-rl-cell')];
  pn.style.visibility = 'hidden'; pop.style.opacity = '0'; pn2.style.display = 'none'; pop2.style.opacity = '0';
  const left = { a: c.teams.a.length, b: c.teams.b.length };
  const teamOfCell = i => (i % 2 ? 'b' : 'a');
  const balls = [0, 1].map(i => ({ el: box.querySelector(`.sf-ball[data-b="${i}"]`), mode: 'off', psi: 0, hop: null, big: false }));

  // 원판은 계속 돈다(시계 방향). 들어가 있는 구슬은 원판과 같이 돈다.
  const th0 = rnd(0, 360), tw = performance.now();
  const th = () => th0 + SPIN_W * (performance.now() - tw) / 1000;
  const place = (b, phi, r, s = 1) => {
    const t = phi * Math.PI / 180;
    b.el.setAttribute('transform', `translate(${(r * Math.sin(t)).toFixed(2)} ${(-r * Math.cos(t)).toFixed(2)}) scale(${s.toFixed(2)})`);
  };
  c.bg(c.tween(1e9, () => {
    const t = th();
    wheel.style.transform = `rotate(${(t % 360).toFixed(2)}deg)`;
    for (const b of balls) if (b.mode === 'ride') place(b, t + b.psi, R_POCKET);
  }));
  const hopOf = (b, now) => {
    if (!b.hop) return [0, 1];
    const u = (now - b.hop.t0) / b.hop.dur;
    if (u >= 1) { b.hop = null; return [0, 1]; }
    const h = Math.sin(Math.PI * u);
    return [b.hop.amp * h, 1 + 0.025 * b.hop.amp * h];
  };
  function lock(team) {
    cells.forEach((g, i) => { if (teamOfCell(i) === team) g.classList.add('lock'); });
    sfx.clunk();
  }

  // 구슬 한 개: 트랙 → 낙하 → 칸막이 튕김. makeLegs(psi0) → {legs, psiF}
  async function roll(b, phi0, T1, makeLegs) {
    b.mode = 'fly'; b.hop = null; b.el.style.display = '';
    const d1 = 360 * (1 + 1.8 * T1 / 1000);
    const e1 = u => u * (2 - 0.7 * u) / 1.3; // 끝에서 완전히 멈추지 않고 속도가 남은 채 떨어진다
    let lastRoll = 0;
    await runLegs(c, phi0, [{ to: phi0 - d1, ms: T1, e: e1 }], v => {
      place(b, v, R_TRACK);
      const t = performance.now(), sp = 1 - Math.min(1, (phi0 - v) / d1);
      if (t - lastRoll > 60 + 170 * (1 - sp)) { lastRoll = t; sfx.roll(sp); }
    });
    const p1 = phi0 - d1;
    sfx.pin();
    await runLegs(c, p1, [{ to: p1 - 130, ms: 330, e: E.outQuad }], v => {
      const f = (p1 - v) / 130;
      place(b, v, R_TRACK - (R_TRACK - R_POCKET) * E.inOut(Math.min(1, f)));
    });
    const psi0 = p1 - 130 - th();
    const { legs, psiF } = makeLegs(psi0);
    b.mode = 'bounce';
    let prevC = Math.floor(mod(psi0, 360) / 30), lastPin = 0;
    await runLegs(c, psi0, legs, v => {
      const now = performance.now();
      const ci = Math.floor(mod(v, 360) / 30);
      if (ci !== prevC) {
        const locked = left[teamOfCell(ci)] === 0 || left[teamOfCell(prevC)] === 0; // 뚜껑 덮인 칸이면 크게 튕겨 나온다
        const amp = (locked || b.big) ? 12 : Math.min(7, 1.5 + Math.abs(v - psiF) / 20);
        b.hop = { t0: now, amp, dur: (locked || b.big) ? 270 : 170 };
        b.big = false;
        prevC = ci;
        if (now - lastPin > 25) { lastPin = now; sfx.pin(); }
      }
      const [dr, s] = hopOf(b, now);
      place(b, th() + v, R_POCKET + dr, s);
      b.psi = v;
    });
    b.psi = psiF; b.mode = 'ride';
  }
  const trouble = () => { say(c.hang()); sfx.tension(); };
  const settle = (k, team) => {
    cells[k].classList.add('win');
    sfx.drop();
    c.ring(wb, team);
  };

  async function spinOne(it, i) {
    const team = it.team, other = team === 'a' ? 'b' : 'a';
    const par = team === 'a' ? 0 : 1;
    const k = pickOne([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(x => x % 2 === par));
    const u = N > 3 ? Math.min(1, i / (N - 3)) : 0;
    const sc = small ? 0.8 : 1;
    const T1 = (400 + 200 * u) * sc, T2 = (450 + 450 * u) * sc;
    let kind = 'plain';
    if (i > 0) {
      const r = Math.random();
      if (left[other] === 0) kind = r < 0.55 ? 'eject' : 'plain';
      else kind = r < 0.2 ? 'return' : r < 0.45 ? 'cross' : 'plain';
    }
    const jit = rnd(-4, 4);
    await roll(balls[0], rnd(0, 360), T1, psi0 => {
      const F = targetPsi(psi0, k, 15 + jit, 260);
      let legs;
      if (kind === 'return') legs = [ // 반대 칸으로 넘어갈 듯 칸막이 턱까지 갔다가 되돌아온다
        { to: F - 13.4 - jit, ms: T2 * 0.7, e: E.outCubic },
        { ms: 300, j: 0.5, on: trouble },
        { to: F, ms: 400, e: E.outBack }];
      else if (kind === 'cross') legs = [ // 반대색 칸 턱에 걸렸다가 넘어간다
        { to: F + 16.4 - jit, ms: T2 * 0.7, e: E.outCubic },
        { ms: 450, j: 0.5, on: trouble },
        { to: F, ms: 520, e: E.inOut }];
      else if (kind === 'eject') legs = [ // 뚜껑 덮인 칸에서 튕겨 나온다
        { to: F + 30 - jit, ms: T2 * 0.65, e: E.outCubic },
        { ms: 220, j: 0.4, on: () => { say('뚜껑 닫힌 칸! 튕겨 나옵니다'); sfx.tension(); } },
        { to: F, ms: 600, e: E.inOut }];
      else legs = [
        { to: F - 6, ms: T2, e: E.outQuart },
        { to: F, ms: 200, e: E.inOut }];
      return { legs, psiF: F };
    });
    settle(k, team);
    if (kind === 'return') say(c.afterFake());
    else if (kind === 'cross') say('넘어갔다!');
    return k;
  }

  say('룰렛 가동. 쇠구슬이 팀을 정합니다');
  sfx.riser(0.7);
  await c.anim(wb, [{ transform: 'scale(.5) rotate(-35deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.2,1.3,.4,1)' });
  for (let i = 0; i < N - 2; i++) {
    const it = order[i];
    say(c.nextDrip());
    pn.textContent = it.name; pn.style.visibility = 'hidden';
    pop.textContent = it.name;
    sfx.whoosh();
    await c.anim(pop, [
      { transform: tr(0, 0, -6, 0.3), opacity: 0 },
      { transform: tr(0, 0, 2, 1.25), opacity: 1, offset: 0.6 },
      { transform: tr(0, 0, 0, 1.05), opacity: 1 }], { duration: 180, easing: 'ease-out' });
    await wait(80);
    c.bg(c.anim(pop, [{ opacity: 1 }, { opacity: 0 }], { duration: 140 }));
    pn.style.visibility = 'visible';
    pn.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 160, easing: 'ease-out' });
    const k = await spinOne(it, i);
    c.setHot(it.team);
    await wait(130);
    await c.launch(it.name, it.team, pn, { onStart: () => { pn.style.visibility = 'hidden'; balls[0].el.style.display = 'none'; balls[0].mode = 'off'; } });
    cells[k].classList.remove('win');
    c.setHot(null);
    left[it.team]--;
    if (left[it.team] === 0) {
      lock(it.team);
      say(`${it.team === 'a' ? 'A' : 'B'}팀 마감. 뚜껑이 닫혔어요`);
      await wait(380);
    } else say(c.react(it.name));
    await wait(60);
  }

  // 마지막 둘: 은구슬(첫째)과 금구슬(둘째)이 동시에 굴러간다. 은구슬이 둘째 칸에 먼저 들어갈 듯하다 튕겨 나와 자리가 바뀐다.
  const [p, q] = order.slice(N - 2);
  const sc = small ? 0.85 : 1;
  say('마지막 둘, 구슬 두 개가 동시에 굴러갑니다', { big: true });
  sfx.drumroll(1.4);
  pn.textContent = p.name; pn2.textContent = q.name; pop.textContent = p.name; pop2.textContent = q.name;
  pn.style.visibility = 'hidden'; pn2.style.visibility = 'hidden'; pn2.style.display = '';
  sfx.whoosh();
  await Promise.all([[pop, -34], [pop2, 34]].map(([el, y]) => c.anim(el, [
    { transform: tr(0, y, -4, 0.3), opacity: 0 },
    { transform: tr(0, y, 2, 1.1), opacity: 1, offset: 0.6 },
    { transform: tr(0, y, 0, 1), opacity: 1 }], { duration: 260, easing: 'ease-out' })));
  await wait(500);
  c.bg(c.anim(pop, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 }));
  c.bg(c.anim(pop2, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 }));
  pn.style.visibility = 'visible'; pn2.style.visibility = 'visible';
  const same = p.team === q.team, d = same ? 2 : 1;
  const parP = p.team === 'a' ? 0 : 1;
  const kP = pickOne([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(x => x % 2 === parP));
  const kQ = (kP + d) % 12;
  const GAP = 70, T1 = 800 * sc, T2 = 1200 * sc;
  const phi0 = rnd(0, 360);
  const baseOf = psi0P => { const FP = targetPsi(psi0P, kP, 15, 300); return { FP, C: FP + 30 * d }; };
  await Promise.all([
    roll(balls[0], phi0, T1, psi0 => {
      const { FP, C } = baseOf(psi0);
      return { psiF: FP, legs: [
        { to: C + 1, ms: T2, e: E.outCubic },
        { ms: 800 * sc, j: 0.5, on: trouble },
        { to: FP, ms: 800 * sc, e: E.inOut, on: () => { balls[0].big = true; say('튕겨 나옵니다!'); sfx.tension(); } }] };
    }),
    roll(balls[1], phi0 + GAP, T1, psi0 => {
      const { C } = baseOf(psi0 - GAP);
      return { psiF: C, legs: [
        { to: C + 17, ms: T2 * 1.04, e: E.outCubic },
        { ms: 900 * sc, j: 0.4 },
        { to: C, ms: 800 * sc, e: E.inOut }] };
    }),
  ]);
  settle(kP, p.team); cells[kQ].classList.add('win');
  say(`${p.name}은 ${p.team === 'a' ? 'A' : 'B'}팀, ${q.name}은 ${q.team === 'a' ? 'A' : 'B'}팀. 동시에 쾅!`, { big: true });
  c.setHot('both');
  await wait(600);
  c.setHot(null);
  await Promise.all([c.launch(p.name, p.team, pn, { onStart: () => { pn.style.visibility = 'hidden'; balls[0].el.style.display = 'none'; balls[0].mode = 'off'; } }),
    c.launch(q.name, q.team, pn2, { onStart: () => { pn2.style.visibility = 'hidden'; balls[1].el.style.display = 'none'; balls[1].mode = 'off'; } })]);
}

/* =========================== 슬롯머신 =========================== */
async function slot(c) {
  const { box, N, order, sfx, wait, say } = c;
  const small = N <= 4;
  const R = N - 2;
  const pool = order.map(o => o.name);
  box.innerHTML = `<div class="sf-sl">
    <div class="sf-sl-title" data-lights><i></i><i></i><i></i><b>TEAM SLOT</b><i></i><i></i><i></i></div>
    <div class="sf-sl-machine">
      <div class="sf-sl-reels">
        <div class="sf-sl-win n"><div class="sf-sl-strip"></div></div>
        <div class="sf-sl-win t"><div class="sf-sl-strip"></div></div>
        <div class="sf-sl-win t"><div class="sf-sl-strip"></div></div>
        <div class="sf-sl-line" aria-hidden="true"></div>
      </div>
      <div class="sf-sl-lever" aria-hidden="true"><i class="sf-sl-arm"></i><i class="sf-sl-ball"></i></div>
    </div>
    <div class="sf-sl-info" data-info></div>
  </div>`;
  const machine = box.querySelector('.sf-sl-machine'), sl = box.querySelector('.sf-sl');
  const wins = [...box.querySelectorAll('.sf-sl-win')];
  const strips = wins.map(w => w.firstElementChild);
  const arm = box.querySelector('.sf-sl-arm'), ball = box.querySelector('.sf-sl-ball');
  const info = box.querySelector('[data-info]');
  const nameCell = n => `<div class="sf-sl-c"><span class="sf-nm c${c.colorOf(n)}">${esc(n)}</span></div>`;
  const symCell = t => `<div class="sf-sl-c"><span class="sf-sl-sym ${t}">${t === 'a' ? 'A' : 'B'}</span></div>`;
  const vsCell = v => `<div class="sf-sl-c"><span class="sf-sl-sym vs">${v ? 'VS' : '?'}</span></div>`;
  const cur = [nameCell(pickOne(pool)), symCell('a'), symCell('b')];
  let lastTick = 0;

  function setStrip(i, items) {
    strips[i].innerHTML = '<div class="sf-sl-c"></div>' + items.join('') + '<div class="sf-sl-c"></div>';
    strips[i].style.transform = 'translateY(0)';
    strips[i].dataset.len = String(items.length + 2);
  }
  function place(i, v) { strips[i].style.transform = `translateY(${(-v / Number(strips[i].dataset.len) * 100).toFixed(4)}%)`; }
  function pickNames(D, target) {
    const arr = [null];
    for (let n = 1; n <= D + 2; n++) {
      let nm, g = 0;
      do { nm = pickOne(pool); g++; } while (g < 12 && pool.length > 1 && (nm === arr[n - 1] || ((n === D - 1 || n === D + 1) && nm === target)));
      arr[n] = nm;
    }
    arr[D] = target;
    return arr;
  }
  function nameItems(D, target) { return pickNames(D, target).map((n, i) => (i === 0 ? cur[0] : nameCell(n))); }
  function symItems(D, team) {
    const other = team === 'a' ? 'b' : 'a';
    const out = [];
    for (let n = 0; n <= D + 2; n++) out.push(symCell(((D - n) % 2 === 0) ? team : other));
    return out;
  }
  function reel(i, items, D, legs) {
    setStrip(i, items.map((h, n) => (n === 0 ? cur[i] : h)));
    let prevR = 0;
    return runLegs(c, 0, legs, v => {
      place(i, v);
      strips[i].classList.toggle('fast', D - v > 2.5);
      const r = Math.round(v);
      if (i === 0 && r !== prevR) {
        prevR = r;
        const now = performance.now();
        if (now - lastTick > 45) { lastTick = now; sfx.rtick(); }
      }
    }).then(() => { cur[i] = items[D]; sfx.clunk(); });
  }
  const stopLegs = (D, t) => [
    { to: D - 0.35, ms: Math.max(300, t * 0.9), e: E.outQuad },
    { to: D + 0.12, ms: 110, e: E.outQuad },
    { to: D, ms: 120, e: E.inOut }];
  // 마지막 릴: 정답 칸을 지나 반대 칸으로 넘어갈 듯 뜸을 들이다 되돌아와 선다
  const hangLegs = (D, t, u) => [
    { to: D - 0.5, ms: Math.max(380, t * 0.9), e: E.outQuad },
    { to: D + (0.3 + 0.18 * u), ms: 430 + 120 * u, e: E.inOut, on: () => { sfx.tension(); } },
    { ms: 160 + 380 * u, j: 0.012 },
    { to: D, ms: 230, e: E.outBack }];
  function lever(slow) {
    const ms = slow ? 800 : 480;
    arm.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.5)' }, { transform: 'scaleY(1)' }], { duration: ms, easing: 'ease-in-out' });
    ball.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(135%)' }, { transform: 'translateY(0)' }], { duration: ms, easing: 'ease-in-out' });
    sfx.lever();
  }
  const setLights = on => sl.classList.toggle('run', on);
  const unwin = () => { wins.forEach(w => w.classList.remove('win', 'a', 'b')); machine.classList.remove('hit'); };

  async function pull(it, i) {
    const u = R > 1 ? i / (R - 1) : 0;
    const T = (600 + 700 * u) * (small ? 0.85 : 1);
    const team = it.team, D1 = Math.max(6, Math.round(10 * T * 0.55 / 1000 + 4)), D2 = Math.max(7, Math.round(10 * T * 0.78 / 1000 + 4)), D3 = Math.max(8, Math.round(10 * T / 1000 + 5));
    say(c.nextDrip());
    info.textContent = '';
    unwin(); setLights(true);
    lever(false);
    await wait(240);
    await Promise.all([
      reel(0, nameItems(D1, it.name), D1, stopLegs(D1, T * 0.55)),
      reel(1, symItems(D2, team), D2, stopLegs(D2, T * 0.78)),
      reel(2, symItems(D3, team), D3, hangLegs(D3, T, u)),
    ]);
    setLights(false);
    // 맞춰짐: 번쩍
    wins.forEach(w => w.classList.add('win', team));
    machine.classList.add('hit');
    sfx.jackpot();
    c.setHot(team); c.ring(wins[1], team);
    info.innerHTML = `<span class="sf-nm c${c.colorOf(it.name)}">${esc(it.name)}</span><b class="sf-sl-arrow">→</b><span class="sf-sl-sym ${team}">${team === 'a' ? 'A' : 'B'}팀</span>`;
    say(c.react(it.name));
    await wait(330);
    await c.launch(it.name, team, wins[0], { onStart: () => { /* 이름 스티커가 릴에서 떨어져 나감 */ } });
    c.setHot(null);
    unwin();
    await wait(50);
  }

  async function finale(pair) {
    const sc = small ? 0.75 : 1;
    const two = Math.random() < 0.5 ? pair : [pair[1], pair[0]]; // 왼쪽 릴 = two[0], 오른쪽 릴 = two[1]
    c.root.classList.add('sf-dim');
    say('마지막 둘. 한 번에 당깁니다', { big: true, keep: true });
    sfx.riser(1.4 * sc);
    info.textContent = ''; unwin(); setLights(true);
    lever(true);
    await wait(500 * sc);
    const D1 = 13, D2 = 15, D3 = 18;
    const vs = [];
    for (let n = 0; n <= D2 + 2; n++) vs.push(vsCell(((D2 - n) % 2) === 0));
    const t = 1400 * sc;
    await Promise.all([
      reel(0, nameItems(D1, two[0].name), D1, stopLegs(D1, t * 0.7)),
      reel(1, vs, D2, stopLegs(D2, t * 0.9)),
      reel(2, nameItems(D3, two[1].name), D3, hangLegs(D3, t, 1)),
    ].map(p => p));
    setLights(false);
    say(`${two[0].name} 그리고 ${two[1].name}. 자리는 둘, 팀도 둘.`, { keep: true });
    wins.forEach(w => w.classList.add('beat'));
    const beats = Math.max(2, Math.round(3 * sc));
    for (let i = 0; i < beats; i++) { sfx.beat(); await wait(i < beats - 1 ? 520 : 380); }
    say('어느 쪽일까요…', { keep: true });
    sfx.drumroll(1.4 * sc);
    c.black.classList.add('on');
    await wait(520);
    wins.forEach(w => w.classList.remove('beat'));
    c.setHot('both');
    await wait(900 * sc);
    // 두 창이 동시에 팀 색으로 뒤집힘
    [0, 2].forEach((wi, k) => {
      const it = two[k];
      const ov = document.createElement('div');
      ov.className = `sf-sl-rev ${it.team}`;
      ov.innerHTML = `<small>${esc(it.name)}</small><b>${it.team === 'a' ? 'A' : 'B'}팀</b>`;
      wins[wi].appendChild(ov);
      wins[wi].classList.add('win', it.team);
    });
    c.black.classList.remove('on');
    c.flash();
    sfx.fanfare(); sfx.jackpot();
    c.shake();
    say('동시 공개!', { big: true });
    await wait(1100 * sc);
    c.setHot(null);
    c.root.classList.remove('sf-dim');
    await Promise.all([0, 1].map(k => c.launch(two[k].name, two[k].team, wins[k * 2])));
    await wait(150);
  }

  say('슬롯머신 대기. 레버가 당겨집니다');
  sfx.riser(0.6);
  await c.anim(sl, [{ transform: 'translateY(30px) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,1.3,.4,1)' });
  setStrip(0, [cur[0]]); setStrip(1, [cur[1]]); setStrip(2, [cur[2]]);
  await wait(250);
  for (let i = 0; i < R; i++) await pull(order[i], i);
  await finale(order.slice(R));
}

/* =========================== 카드 딜링 =========================== */
async function cards(c) {
  const { box, N, order, sfx, wait, say } = c;
  const small = N <= 4;
  const R = N - 2;
  const rows = N <= 4 ? 1 : 2, cols = Math.ceil(N / rows);
  const perm = c.shuffled(order); // 테이블 자리는 공개 순서와 무관하게 섞어서 깐다
  const T = it => (it.team === 'a' ? 'A' : 'B');
  box.innerHTML = `<div class="sf-cd" style="--cols:${cols};--rows:${rows}">
    <div class="sf-cd-dealer"><div class="sf-cd-deck" data-deck><i></i><i></i><i></i></div><span>딜러</span></div>
    <div class="sf-cd-table">${perm.map(it => `<div class="sf-cd-slot"><div class="sf-card"><div class="sf-card-in">
      <div class="sf-card-f back"><span class="sf-card-n">${esc(it.name)}</span><b class="sf-card-q">?</b></div>
      <div class="sf-card-f front ${it.team}"><span class="sf-card-n">${esc(it.name)}</span><b class="sf-card-t">${T(it)}</b></div>
    </div></div></div>`).join('')}</div></div>`;
  const deck = box.querySelector('[data-deck]');
  const els = [...box.querySelectorAll('.sf-card')];
  const idx = new Map(perm.map((it, g) => [it, g]));
  const parts = it => { const e = els[idx.get(it)]; return { e, inner: e.firstElementChild }; };
  els.forEach(e => { e.style.opacity = '0'; });

  say('딜러가 카드를 깝니다');
  const dr = deck.getBoundingClientRect();
  for (let g = 0; g < N; g++) {
    const e = els[g], r = e.getBoundingClientRect();
    const dx = dr.left + dr.width / 2 - (r.left + r.width / 2), dy = dr.top + dr.height / 2 - (r.top + r.height / 2);
    c.bg(c.anim(e, [
      { transform: `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) rotate(${rnd(-40, 40).toFixed(0)}deg) scale(.55)`, opacity: 0.9 },
      { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.2,.8,.3,1)' }));
    sfx.deal();
    await wait(small ? 150 : 85);
  }
  await wait(450);

  const flipTo = (inner, from, to, ms, easing) => c.anim(inner, [{ transform: `rotateY(${from}deg)` }, { transform: `rotateY(${to}deg)` }], { duration: ms, easing });

  async function reveal(it, i) {
    const { e, inner } = parts(it);
    const u = R > 1 ? i / (R - 1) : 0;
    const fake = i > 0 && Math.random() < 0.5;
    say(i === R - 1 && R > 1 ? '슬슬 판이 보입니다. 그리고 남은 건 단 둘…' : c.nextDrip());
    e.classList.add('up');
    sfx.tick(0.3);
    await c.anim(e, [{ transform: 'none' }, { transform: 'translateY(-10px) scale(1.12)' }], { duration: 180, easing: 'ease-out' });
    await flipTo(inner, 0, 20, 200, 'ease-out'); // 모서리를 살짝 들춰봄
    await wait(110 + 380 * u);
    let from = 20;
    if (fake) {
      say(c.hang());
      sfx.tension();
      await flipTo(inner, 20, 84, 420, 'ease-in-out');
      e.classList.add('quiver');
      await wait(420);
      e.classList.remove('quiver');
      await flipTo(inner, 84, 12, 240, 'ease-out');
      say(c.afterFake());
      await wait(220);
      from = 12;
    }
    sfx.flip();
    await flipTo(inner, from, 180, 360, 'cubic-bezier(.3,.9,.4,1)');
    e.classList.add('shown');
    c.ring(e, it.team); c.setHot(it.team);
    say(c.react(it.name));
    await wait(300);
    await c.launch(it.name, it.team, e, { onStart: () => e.classList.add('gone') });
    c.setHot(null);
  }

  async function finale(pair) {
    const sc = small ? 0.75 : 1;
    const L = pair.map(it => ({ it, ...parts(it) }));
    c.root.classList.add('sf-dim');
    say('마지막 두 장', { big: true, keep: true });
    sfx.riser(1.2 * sc);
    L.forEach(x => x.e.classList.add('up'));
    await Promise.all(L.map(x => c.anim(x.e, [{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.22)' }], { duration: 600 * sc, easing: 'cubic-bezier(.2,.9,.3,1)' })));
    say(`${pair[0].name} 그리고 ${pair[1].name}. 자리는 둘, 팀도 둘.`, { keep: true });
    L.forEach(x => x.e.classList.add('beat'));
    const beats = Math.max(2, Math.round(3 * sc));
    for (let i = 0; i < beats; i++) { sfx.beat(); await wait(i < beats - 1 ? 520 : 380); }
    say('동시에, 천천히 뒤집습니다…', { keep: true });
    sfx.drumroll(1.7 * sc);
    await Promise.all(L.map(x => flipTo(x.inner, 0, 78, 1600 * sc, 'cubic-bezier(.4,0,.9,.6)')));
    L.forEach(x => x.e.classList.add('quiver'));
    await wait(650 * sc);
    L.forEach(x => x.e.classList.remove('quiver', 'beat'));
    c.flash();
    sfx.fanfare(); sfx.flip();
    await Promise.all(L.map(x => flipTo(x.inner, 78, 180, 420, 'cubic-bezier(.2,1.2,.4,1)')));
    L.forEach(x => x.e.classList.add('shown'));
    c.shake();
    c.setHot('both');
    say('동시 공개!', { big: true });
    await wait(1100 * sc);
    c.setHot(null);
    c.root.classList.remove('sf-dim');
    await Promise.all(L.map(x => c.launch(x.it.name, x.it.team, x.e, { onStart: () => x.e.classList.add('gone') })));
    await wait(150);
  }

  for (let i = 0; i < R; i++) await reveal(order[i], i);
  await finale(order.slice(R));
}

import { pinball } from './pinball.js';
export const FX = { pinball, roulette, slot, cards };
