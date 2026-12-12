// #/court 재판소 — 사건 목록 + 절차 안내. 다른 재판 화면이 쓰는 도우미도 여기서 내보낸다.
import { store, SENTENCES, SENTENCE_INFO } from '../store.js';
import { esc, toast, chip, fmtWhen } from '../ui.js';

export const STEPS = ['접수', '입장 발표', '증거 제출', '배심원 질의', '익명 투표', '선고'];
export const OPEN_STATUS = ['접수', '변론', '투표'];

/* ---------- 한글 조사 ---------- */
function lastCode(word) {
  const s = String(word || '').trim();
  return s ? s.charCodeAt(s.length - 1) : 0;
}
// 받침 여부: 1=있음, 0=없음, -1=한글 아님
function batchim(word) {
  const c = lastCode(word);
  if (c < 0xac00 || c > 0xd7a3) return -1;
  return (c - 0xac00) % 28 === 0 ? 0 : 1;
}
/** josa('철수','을/를') → '철수를' ; 한글이 아니면 '을(를)'식으로 */
export function josa(word, pair) {
  const [a, b] = pair.split('/');
  const h = batchim(word);
  if (h === -1) return `${word}${a}(${b})`;
  return word + (h ? a : b);
}
/** 형량 뒤 '로/으로' (ㄹ 받침은 '로') */
export function ro(word) {
  const c = lastCode(word);
  if (c < 0xac00 || c > 0xd7a3) return `${word}(으)로`;
  const jong = (c - 0xac00) % 28;
  return word + (jong === 0 || jong === 8 ? '로' : '으로');
}

/* ---------- 상태·판결 표시 ---------- */
export function stampHtml(c, extra = '') {
  const map = {
    접수: ['pending', '접수'],
    변론: ['pending', '변론'],
    투표: ['pending', '투표 중'],
    선고: [verdictKind(c.verdict) === 'innocent' || verdictKind(c.verdict) === 'pending' ? 'innocent' : 'guilty', '선고'],
    기각: ['innocent', '기각'],
  };
  const [cls, label] = map[c.status] || ['pending', esc(c.status)];
  return `<span class="stamp ${cls} ${extra}">${label}</span>`;
}

/** 'plaintiff' | 'defendant' (유죄 쪽) | 'innocent' (죄 없음) | 'pending' (미확정) */
export function verdictKind(v) {
  if (!v) return 'pending';
  if (v.guilty === 'plaintiff' || v.guilty === 'defendant') return v.guilty;
  const t = v.tallyGuilty || {};
  const valid = Number(v.valid) || 0;
  if (v.sentence === '무죄' && valid >= 3 && (t.none || 0) * 2 > valid) return 'innocent';
  return 'pending';
}

export function sentenceText(name) {
  const info = SENTENCE_INFO && SENTENCE_INFO[name];
  return info ? `${name}(${info.punish})` : String(name || '');
}

export function resultLine(c) {
  if (c.status === '기각') return '기각 · 접수가 반려되었습니다';
  if (c.status !== '선고') return '';
  const v = c.verdict;
  const k = verdictKind(v);
  if (k === 'plaintiff') return `원고 유죄 · ${sentenceText(v.sentence)}`;
  if (k === 'defendant') return `피고 유죄 · ${sentenceText(v.sentence)}`;
  if (k === 'innocent') return '쌍방 무죄 · 혐의 없음';
  return '징계 미확정';
}

export function remainText(iso) {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return '투표 시간 종료';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}일 ${h}시간 남음`;
  if (h > 0) return `${h}시간 ${mm}분 남음`;
  return `${Math.max(mm, 1)}분 남음`;
}

/* ---------- 목록 화면 ---------- */
function caseCard(c) {
  const open = OPEN_STATUS.includes(c.status);
  const line = resultLine(c);
  const vote =
    c.status === '투표'
      ? `<p class="ct-card-vote"><span class="ct-mono ct-remain" data-end="${esc(c.voteEndsAt || '')}">${esc(remainText(c.voteEndsAt))}</span><span class="ct-dot"></span>현재 <b class="ct-mono">${Number(c.voteCount) || 0}</b>표</p>`
      : '';
  return `<a class="card link paper ct-case" href="#/court/${encodeURIComponent(c.id)}">
    <div class="ct-case-top">
      <span class="serif ct-no">${esc(c.no)}</span>
      ${stampHtml(c, 'ct-mini')}
    </div>
    <h3 class="serif ct-case-title">${esc(c.title)}</h3>
    <div class="ct-case-chips">${chip(esc(c.charge), open ? 'pink' : 'gray')}</div>
    <p class="ct-case-vs">원고 <b>${esc(c.plaintiff?.nick)}</b> <i>vs</i> 피고 <b>${esc(c.defendant?.nick)}</b></p>
    ${vote}
    ${line ? `<p class="ct-case-result">${esc(line)}</p>` : ''}
    <p class="ct-case-date">${esc(fmtWhen(c.createdAt))} 접수</p>
  </a>`;
}

function lawHtml() {
  const steps = STEPS.map((s, i) => `<li><b class="ct-mono">${i + 1}</b><span>${esc(s)}</span></li>`).join('');
  const sentences = SENTENCES.map((s, i) => {
    const info = SENTENCE_INFO[s] || {};
    return `<li class="ct-law-s ct-sev${i}"><b class="serif">${esc(s)}</b><span><em>${esc(info.punish || '')}</em>${info.desc ? ` — ${esc(info.desc)}` : ''}</span></li>`;
  }).join('');
  return `<details class="ct-law paper">
    <summary><span class="serif">본 법정의 절차와 형량 안내</span><i class="ct-chev" aria-hidden="true"></i></summary>
    <div class="ct-law-body">
      <h3 class="h3 serif">재판 절차</h3>
      <ol class="ct-steps-list">${steps}</ol>
      <p class="meta">사건 당사자는 투표권이 없으며, 이해관계가 없는 모임원이 배심원으로 참여합니다. 유효 투표의 과반수를 기준으로 판결하며, 과반수에 도달하지 못하면 징계를 확정하지 않습니다.</p>
      <h3 class="h3 serif">형량</h3>
      <ul class="ct-sentences">${sentences}</ul>
      <p class="meta">허위 신고, 증거 조작, 여론 조작 및 재판 이후 보복 행위 역시 재판 대상입니다. 모임장과 운영진도 예외가 아닙니다.</p>
    </div>
  </details>`;
}

let timer = null;
function stopTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}

export async function render(root, params) {
  stopTimer();
  let cases = [];
  let loadErr = null;
  try {
    cases = (await store.listCases()) || [];
  } catch (e) {
    loadErr = e;
    toast(e.message, 'err');
  }
  cases = [...cases].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const sets = {
    open: cases.filter((c) => OPEN_STATUS.includes(c.status)),
    done: cases.filter((c) => !OPEN_STATUS.includes(c.status)),
  };
  let tab = 'open';
  let shown = { open: 8, done: 8 };

  root.innerHTML = `<div class="page court">
    <header class="page-head ct-head cs-banner">
      <img class="cs-banner-bg" src="assets/court/courtroom.webp" alt="" draggable="false">
      <img class="cs-banner-judge" src="assets/court/judge.png" alt="" draggable="false">
      <p class="ct-eyebrow serif">TROLL SUPREME COURT</p>
      <h1 class="title">TROLL 사법부 ⚖️</h1>
      <p class="sub">게임에서 트롤은 허용하되, 인성에서 트롤은 허용하지 않습니다.</p>
      <div class="ct-head-act"><a class="btn primary" href="#/court/new">사건 접수</a></div>
    </header>
    ${lawHtml()}
    <div class="tabs ct-tabs" role="tablist">
      <button class="tab on" role="tab" aria-selected="true" data-tab="open" type="button">진행 중 <span class="ct-mono ct-n">${sets.open.length}</span></button>
      <button class="tab" role="tab" aria-selected="false" data-tab="done" type="button">끝난 사건 <span class="ct-mono ct-n">${sets.done.length}</span></button>
    </div>
    <section class="ct-list" id="ct-list" aria-live="polite"></section>
  </div>`;

  const listEl = root.querySelector('#ct-list');

  function paint() {
    const arr = sets[tab];
    if (loadErr) {
      listEl.innerHTML = `<div class="empty"><p>본 법정의 서류 창고가 잠시 닫혀 있습니다.</p><p class="meta">새로고침 후 다시 열람해 주시기 바랍니다.</p></div>`;
      return;
    }
    if (!arr.length) {
      listEl.innerHTML =
        tab === 'open'
          ? `<div class="empty"><p>현재 계류 중인 사건이 없습니다. 평화로운 법정입니다.</p><p class="meta">억울한 일이 있다면 [사건 접수]를 눌러 주십시오.</p></div>`
          : `<div class="empty"><p>아직 선고된 사건이 없습니다.</p><p class="meta">첫 판결은 역사에 기록될 것입니다.</p></div>`;
      return;
    }
    const part = arr.slice(0, shown[tab]);
    listEl.innerHTML =
      `<div class="ct-cards">${part.map(caseCard).join('')}</div>` +
      (arr.length > part.length ? `<button class="more btn ghost block" type="button" data-more>더 보기 (${arr.length - part.length}건 남음)</button>` : '');
  }

  function tick() {
    root.querySelectorAll('.ct-remain').forEach((el) => {
      el.textContent = remainText(el.dataset.end);
    });
  }

  root.querySelector('.ct-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    root.querySelectorAll('.ct-tabs .tab').forEach((t) => {
      const on = t === b;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    paint();
  });
  listEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) {
      shown[tab] += 8;
      paint();
    }
  });

  paint();

  if (sets.open.some((c) => c.status === '투표')) {
    timer = setInterval(() => {
      if (!root.isConnected) return stopTimer();
      tick();
    }, 60000);
    window.addEventListener('hashchange', stopTimer, { once: true });
  }
}
