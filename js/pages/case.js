// #/court/<id> 사건 화면 — 판결문 머리, 대결판, 법정 기록, 투표함, 판결문, 운영진 진행
import { store, SENTENCES, SENTENCE_INFO } from '../store.js';
import { esc, toast, openModal, fmtWhen, avatar, chip, linkify } from '../ui.js';
import { STEPS, josa, ro, sentenceText, verdictKind, remainText } from './court.js';
import { stageHtml, mountStage, closeCourtStage } from '../court-stage.js';

const TYPE_LABEL = { statement: '입장', evidence: '증거', question: '질문', answer: '답변' };
const GUILTY_OPT = [
  { v: 'plaintiff', t: '원고', d: '원고 쪽 잘못이 더 큽니다' },
  { v: 'defendant', t: '피고', d: '피고 쪽 잘못이 더 큽니다' },
  { v: 'none', t: '둘 다 죄 없음', d: '징계는 필요하지 않습니다' },
];
const SIDE_NAME = { plaintiff: '원고', defendant: '피고' };

let timer = null;
function stopTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}

const safeUrl = (u) => (typeof u === 'string' && /^(https?:\/\/|data:image\/|blob:)/i.test(u) ? u : '');
const mono = (n) => `<span class="ct-mono">${Number(n) || 0}</span>`;

/* ---------- 조각 html ---------- */
function headHtml(c) {
  const stampCls =
    c.status === '선고'
      ? ['innocent', 'pending'].includes(verdictKind(c.verdict)) ? 'innocent' : 'guilty'
      : c.status === '기각' ? 'innocent' : 'pending';
  const stampTxt = c.status === '투표' ? '투표 중' : c.status;
  return `<section class="paper ct-docket">
    <div class="ct-docket-top">
      <span class="serif ct-no">사건번호 ${esc(c.no)}</span>
      <span class="stamp ${stampCls} ct-mini">${esc(stampTxt)}</span>
    </div>
    <h1 class="serif ct-docket-title">${esc(c.title)}</h1>
    <div class="ct-docket-meta">${chip(esc(c.charge), 'pink')}<span class="meta">${esc(fmtWhen(c.createdAt))} 접수</span></div>
    ${progressHtml(c.status)}
  </section>`;
}

function progressHtml(status) {
  const st = (i) => {
    if (status === '선고') return 'done';
    if (status === '기각') return i === 0 ? 'done' : 'todo';
    if (status === '접수') return i === 0 ? 'now' : 'todo';
    if (status === '변론') return i === 0 ? 'done' : i <= 3 ? 'now' : 'todo';
    if (status === '투표') return i <= 3 ? 'done' : i === 4 ? 'now' : 'todo';
    return 'todo';
  };
  const note = {
    접수: '운영진이 접수 사건을 검토하고 있습니다.',
    변론: '입장 발표·증거 제출·배심원 질의가 진행 중입니다.',
    투표: '배심원 익명 투표가 진행 중입니다.',
    선고: '최종 판결이 선고되었습니다.',
    기각: '본 사건은 기각되어 재판이 열리지 않았습니다.',
  }[status];
  return `<ol class="ct-progress" aria-label="재판 진행 단계">${STEPS.map(
    (s, i) => `<li class="${st(i)}"${st(i) === 'now' ? ' aria-current="step"' : ''}><span class="ct-pdot ct-mono">${i + 1}</span><span class="ct-plabel">${esc(s)}</span></li>`
  ).join('')}</ol><p class="meta ct-pnote">${esc(note || '')}</p>`;
}

function recordHtml(r) {
  const side = ['plaintiff', 'defendant', 'juror'].includes(r.side) ? r.side : 'juror';
  const sideTxt = side === 'plaintiff' ? '원고' : side === 'defendant' ? '피고' : '배심원';
  const link = safeUrl(r.link);
  const img = safeUrl(r.image);
  return `<article class="record ${side}">
    <header class="ct-rhead">
      <span class="ct-rtype">${esc(TYPE_LABEL[r.type] || r.type)}</span>
      <span class="ct-rwho">${r.anon ? '' : esc(sideTxt) + ' '}<b>${esc(r.author?.nick)}</b>${r.mine ? ' <span class="chip gray">내 질문</span>' : ''}${r.realAuthor ? ` <span class="chip yellow" title="운영진에게만 보입니다">운영진만 보임 · ${esc(r.realAuthor.nick)}</span>` : ''}</span>
      <time class="meta">${esc(fmtWhen(r.createdAt))}</time>
    </header>
    ${r.body ? `<p class="ct-rbody">${linkify(r.body)}</p>` : ''}
    ${link ? `<a class="ct-rlink" href="${esc(link)}" target="_blank" rel="noopener">증거 링크 열기 ↗<span>${esc(link.length > 60 ? link.slice(0, 57) + '…' : link)}</span></a>` : ''}
    ${img ? `<button class="ct-rimg" type="button" data-img="${esc(img)}" aria-label="증거 사진 크게 보기"><img src="${esc(img)}" alt="제출된 증거 사진" loading="lazy"></button>` : ''}
  </article>`;
}

function tallyRows(obj, labels, total) {
  return labels
    .map(([k, label]) => {
      const n = Number(obj?.[k]) || 0;
      const pct = total ? Math.round((n / total) * 100) : 0;
      return `<div class="tally"><span class="ct-tl">${esc(label)}</span><div class="bar"><i style="width:${pct}%"></i></div><span class="ct-tn ct-mono">${n}표 <small>${pct}%</small></span></div>`;
    })
    .join('');
}

/* 판결문 주문 문장 (판결문 종이와 선고 연출이 같이 쓴다) */
function orderHtml(c) {
  const v = c.verdict || {};
  const kind = verdictKind(v);
  let order;
  if (kind === 'plaintiff' || kind === 'defendant') {
    const nick = c[kind]?.nick || '';
    const sName = v.sentence;
    const punish = SENTENCE_INFO[sName]?.punish || '';
    const suffix = josa(nick, '을/를').slice(nick.length);
    order = `${SIDE_NAME[kind]} <b>${esc(nick)}</b>${esc(suffix)} <em>${esc(sName)}</em>${esc(ro(sName).slice(String(sName).length))} 판단하여 <em>${esc(punish)}</em>에 처한다.`;
  } else if (kind === 'innocent') {
    order = `원고와 피고 모두 <em>무죄</em>로 판단하여 징계하지 아니한다.`;
  } else {
    order = `본 사건에 대한 징계를 <em>확정하지 아니한다</em>.`;
  }
  return order;
}

function verdictHtml(c) {
  const v = c.verdict || {};
  const kind = verdictKind(v);
  const valid = Number(v.valid) || 0;
  const tg = v.tallyGuilty || {};
  const ts = v.tallySentence || {};
  const gTotal = (tg.plaintiff || 0) + (tg.defendant || 0) + (tg.none || 0);
  const sTotal = Object.values(ts).reduce((a, b) => a + (Number(b) || 0), 0);
  const sentCls = kind === 'plaintiff' || kind === 'defendant' ? 'guilty' : 'innocent';
  const order = orderHtml(c);
  const stampTxt = kind === 'innocent' ? '무죄' : kind === 'pending' ? '미확정' : '유죄';
  return `<section class="paper ct-verdict">
    <p class="ct-eyebrow serif">판 결 문</p>
    <p class="serif ct-vcase">사건 ${esc(c.no)} · ${esc(c.title)}</p>
    <div class="ct-vmain">
      <h2 class="serif ct-order"><span class="ct-order-k">주 문</span>${order}</h2>
      <span class="stamp ${sentCls} ct-slam ct-big" role="img" aria-label="${esc(stampTxt)} 도장">${esc(stampTxt)}</span>
    </div>
    ${v.reason ? `<p class="serif ct-reason"><b>이 유 </b>${linkify(v.reason)}</p>` : ''}
    <p class="serif ct-valid">본 법정에 접수된 유효표는 총 ${mono(valid)}표입니다.</p>
    <h3 class="h3 serif">누구 잘못이 더 큰가</h3>
    <div class="ct-tallies">${tallyRows(tg, [['plaintiff', '원고'], ['defendant', '피고'], ['none', '죄 없음']], gTotal)}</div>
    <h3 class="h3 serif">형량</h3>
    <div class="ct-tallies">${tallyRows(ts, SENTENCES.map((s) => [s, s]), sTotal)}</div>
    <p class="meta ct-vnote">본 판결은 배심원 익명 투표의 결과이며, 개별 표는 영구히 공개되지 않습니다.</p>
  </section>`;
}

/* ---------- 메인 ---------- */
export async function render(root, params) {
  stopTimer();
  closeCourtStage();
  const id = params && params[0];
  const y = window.scrollY;

  let c, me = null;
  try {
    me = await store.me();
  } catch (e) {}
  try {
    c = await store.getCase(id);
  } catch (e) {
    toast(e.message, 'err');
  }
  if (!c) {
    root.innerHTML = `<div class="page court"><a class="ct-back meta" href="#/court">← 재판소로 돌아가기</a>
      <div class="empty"><p>해당 사건번호의 서류를 찾을 수 없습니다.</p><p class="meta">주소를 다시 확인하시거나 재판소 목록에서 찾아 주십시오.</p></div></div>`;
    return;
  }

  const isParty = !!me && (me.id === c.plaintiff?.id || me.id === c.defendant?.id);
  const isAdmin = !!me && me.role === 'admin';
  const final = c.status === '선고' || c.status === '기각';
  const rerender = async () => {
    await render(root, params);
  };
  const records = [...(c.records || [])].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  /* 운영진 진행 */
  let adminHtml = '';
  if (isAdmin && !isParty && !final) {
    const btns = {
      접수: `<button class="btn primary" data-adm="변론" type="button">재판 개정 (변론 시작)</button><button class="btn danger" data-adm="기각" type="button">기각</button>`,
      변론: `<button class="btn primary" data-adm="투표" type="button">투표 시작</button>`,
      투표: `<button class="btn primary" data-adm="close" type="button">투표 마감하고 선고</button>`,
    }[c.status];
    adminHtml = `<section class="card ct-admin"><p class="h3">운영진 진행석</p><p class="meta">본 사건의 당사자가 아닌 운영진만 재판을 진행할 수 있습니다.</p><div class="ct-admin-act">${btns || ''}</div></section>`;
  }

  /* 기록 쓰기 */
  let writeHtml = '';
  if (!final) {
    if (!me) {
      writeHtml = `<section class="card ct-write"><p class="h3">기록 작성</p><p class="meta">로그인하면 배심원으로 질문할 수 있어요. <a href="#/login">로그인하러 가기</a></p></section>`;
    } else {
      const types = isParty
        ? [['statement', '입장 발표'], ['evidence', '증거 제출'], ['answer', '질문에 답변']]
        : [['question', '질문']];
      writeHtml = `<section class="card ct-write"><form id="ct-rec" class="stack" novalidate>
        <p class="h3">${isParty ? '당사자 기록 작성' : '배심원 질의'}</p>
        <p class="meta">${isParty ? '당사자는 성실히 답변하시오. 사실과 다른 기록은 그 자체로 재판 대상입니다.' : '배심원은 사실관계 확인을 위한 질문을 남길 수 있습니다. 질문은 익명(익명 배심원 N)으로 올라가며, 누가 썼는지는 당사자가 아닌 운영진만 확인할 수 있습니다. 상대를 몰아세우는 질문은 삼가 주십시오.'}</p>
        ${types.length > 1 ? `<div class="field"><label for="cr-type">종류</label><select class="select" id="cr-type">${types.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>` : `<input type="hidden" id="cr-type" value="question">`}
        <div class="field"><label for="cr-body">내용</label><textarea class="textarea" id="cr-body" rows="4" maxlength="2000" placeholder="${isParty ? '입장, 증거 설명, 또는 답변을 적어 주십시오.' : '궁금한 사실관계를 적어 주십시오.'}"></textarea></div>
        ${isParty ? `<div class="ct-ev" id="cr-ev">
          <div class="field"><label for="cr-link">증거 링크 <span class="hint">(선택, 증거 제출 시)</span></label><input class="input" id="cr-link" inputmode="url" placeholder="https://" autocomplete="off"></div>
          <div class="field"><label for="cr-img">사진 1장 <span class="hint">(선택)</span></label><input class="input" id="cr-img" type="file" accept="image/*"></div>
        </div>` : ''}
        <div><button class="btn primary" type="submit" id="cr-go">기록에 올리기</button></div>
      </form></section>`;
    }
  }

  /* 투표함 */
  let voteHtml = '';
  if (c.status === '투표') {
    if (isParty) {
      voteHtml = `<section class="paper ct-ballot"><p class="h2 serif">투표함</p><p class="serif">당사자는 투표권이 없습니다. 배심원의 현명한 판단을 기다려 주십시오.</p>
        <p class="meta ct-vstat">${mono(c.voteCount)}표 접수 · <span class="ct-remain" data-end="${esc(c.voteEndsAt || '')}">${esc(remainText(c.voteEndsAt))}</span></p></section>`;
    } else if (!me) {
      voteHtml = `<section class="paper ct-ballot"><p class="h2 serif">투표함</p><p class="serif">배심원 투표는 로그인한 모임원만 할 수 있습니다. <a href="#/login">로그인하러 가기</a></p>
        <p class="meta ct-vstat">${mono(c.voteCount)}표 접수 · <span class="ct-remain" data-end="${esc(c.voteEndsAt || '')}">${esc(remainText(c.voteEndsAt))}</span></p></section>`;
    } else {
      voteHtml = `<section class="paper ct-ballot" id="ct-ballot"></section>`;
    }
  }

  const bodyHtml = `<section class="card ct-story"><p class="h3">사건 경위</p><p class="ct-story-body">${linkify(c.body || '')}</p></section>`;
  const recsHtml = `<section class="ct-court"><h2 class="h2">법정 기록 <small class="ct-mono">${records.length}</small></h2>
    ${records.length ? `<div class="ct-records">${records.map(recordHtml).join('')}</div>` : `<div class="empty"><p>아직 법정 기록이 없습니다.</p><p class="meta">${final ? '기록 없이 종결된 사건입니다.' : '원고와 피고의 입장 발표를 기다리고 있습니다.'}</p></div>`}
  </section>`;

  root.innerHTML = `<div class="page court ct-casepage">
    <a class="ct-back meta" href="#/court">← 재판소로 돌아가기</a>
    ${stageHtml(c, records)}
    ${headHtml(c)}
    ${c.status === '선고' ? verdictHtml(c) : ''}
    ${adminHtml}
    ${voteHtml}
    ${bodyHtml}
    ${recsHtml}
    ${writeHtml}
  </div>`;
  window.scrollTo(0, y);

  /* 법정 무대: 버튼 연결 + 처음 보는 선고면 연출 자동 재생 */
  mountStage(root, c, records, { orderHtml });

  /* 증거 사진 크게 */
  root.onclick = (e) => {
    const b = e.target.closest('[data-img]');
    if (!b) return;
    openModal({ title: '증거 사진', body: `<div class="ct-bigimg"><img src="${esc(b.dataset.img)}" alt="제출된 증거 사진 확대"></div>`, actions: [{ label: '닫기', kind: 'ghost' }] });
  };

  /* 기록 쓰기 */
  const form = root.querySelector('#ct-rec');
  if (form) {
    const typeEl = form.querySelector('#cr-type');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const go = form.querySelector('#cr-go');
      const body = form.querySelector('#cr-body').value.trim();
      const link = (form.querySelector('#cr-link')?.value || '').trim();
      const file = form.querySelector('#cr-img')?.files?.[0];
      if (!body && !link && !file) return toast('기록할 내용을 입력해 주십시오.', 'err');
      if (link && !/^https?:\/\//i.test(link)) return toast('증거 링크는 http:// 또는 https:// 로 시작해야 합니다.', 'err');
      go.disabled = true;
      try {
        const image = file ? await store.uploadImage(file) : '';
        await store.addRecord(c.id, { type: typeEl.value, body, link, image });
        toast('기록이 법정에 제출되었습니다.');
        await rerender();
      } catch (err) {
        toast(err.message, 'err');
        go.disabled = false;
      }
    });
  }

  /* 운영진 진행 (확인 모달) */
  root.querySelectorAll('[data-adm]').forEach((b) => {
    b.addEventListener('click', () => {
      const act = b.dataset.adm;
      const txt = {
        변론: ['재판 개정', '본 사건의 재판을 개정하고 변론을 시작합니다. 원고와 피고가 입장과 증거를 제출할 수 있게 됩니다.'],
        기각: ['사건 기각', '본 사건을 기각합니다. 재판이 열리지 않으며 되돌릴 수 없습니다.'],
        투표: ['투표 시작', '배심원 투표를 시작합니다. 시작 시점부터 48시간 뒤 투표가 마감됩니다.'],
        close: ['투표 마감과 선고', '지금 투표를 마감하고 판결을 선고합니다. 선고 후에는 되돌릴 수 없습니다.'],
      }[act];
      const close = openModal({
        title: txt[0],
        body: `<p>${esc(txt[1])}</p><p class="meta">진행하시겠습니까?</p>`,
        actions: [
          { label: '취소', kind: 'ghost', onClick: () => close && close() },
          {
            label: '진행합니다',
            kind: act === '기각' ? 'danger' : 'primary',
            onClick: async () => {
              try {
                if (act === 'close') await store.closeVote(c.id);
                else await store.setCaseStatus(c.id, act);
                close && close();
                toast('본 법정이 진행 사항을 기록했습니다.');
                await rerender();
              } catch (err) {
                toast(err.message, 'err');
              }
            },
          },
        ],
      });
    });
  });

  /* 투표함 */
  const ballot = root.querySelector('#ct-ballot');
  if (ballot) mountBallot(ballot, c, rerender);

  /* 남은 시간 갱신 */
  if (c.status === '투표') {
    timer = setInterval(() => {
      if (!root.isConnected) return stopTimer();
      const end = new Date(c.voteEndsAt).getTime();
      if (end && end <= Date.now()) {
        stopTimer();
        rerender();
        return;
      }
      root.querySelectorAll('.ct-remain').forEach((el) => (el.textContent = remainText(el.dataset.end)));
    }, 60000);
    window.addEventListener('hashchange', stopTimer, { once: true });
  }
}

/* ---------- 투표 상자 ---------- */
function mountBallot(el, c, rerender) {
  const mine = c.myVote || null;
  const sel = { guilty: mine?.guilty || null, sentence: mine?.sentence || null };
  let editing = !mine;
  const stat = `<p class="meta ct-vstat">현재 ${mono(c.voteCount)}표 접수 · <span class="ct-remain" data-end="${esc(c.voteEndsAt || '')}">${esc(remainText(c.voteEndsAt))}</span> · 득표 현황은 선고 때 공개됩니다</p>`;
  const anon = `<p class="meta ct-anon">투표는 익명이며 개별 표는 누구에게도 공개되지 않습니다.</p>`;

  function paint() {
    if (!editing) {
      const g = mine.guilty;
      const line =
        g === 'none'
          ? '둘 다 죄 없음 (징계 불필요)'
          : `${SIDE_NAME[g]} 잘못이 더 큼 · ${sentenceText(mine.sentence)}`;
      el.innerHTML = `<p class="h2 serif">투표함</p>
        <div class="ct-mine"><span class="stamp pending ct-mini ct-slam">투표 완료</span><p class="serif">나의 표: <b>${esc(line)}</b></p></div>
        <button class="btn ghost" type="button" data-re>다시 투표</button>${stat}${anon}`;
      el.querySelector('[data-re]').addEventListener('click', () => {
        editing = true;
        paint();
      });
      return;
    }
    const showSent = sel.guilty === 'plaintiff' || sel.guilty === 'defendant';
    const ready = sel.guilty === 'none' || (showSent && sel.sentence && sel.sentence !== '무죄');
    el.innerHTML = `<p class="h2 serif">투표함</p>
      <p class="serif ct-q">1단계. 누구 잘못이 더 큽니까?</p>
      <div class="ct-choices" role="radiogroup" aria-label="누구 잘못이 더 큽니까">
        ${GUILTY_OPT.map((o) => `<button type="button" role="radio" aria-checked="${sel.guilty === o.v}" class="ct-choice ${o.v}${sel.guilty === o.v ? ' on' : ''}" data-g="${o.v}"><b class="serif">${o.t}</b><span>${o.d}</span></button>`).join('')}
      </div>
      ${
        showSent
          ? `<p class="serif ct-q">2단계. 형량을 정해 주십시오.</p>
        <div class="ct-sent" role="radiogroup" aria-label="형량">
          ${SENTENCES.filter((s) => s !== '무죄').map((s) => `<button type="button" role="radio" aria-checked="${sel.sentence === s}" class="ct-choice ct-sentc${sel.sentence === s ? ' on' : ''}" data-s="${esc(s)}"><b class="serif">${esc(s)}</b><span><em>${esc(SENTENCE_INFO[s]?.punish || '')}</em>${SENTENCE_INFO[s]?.desc ? ' — ' + esc(SENTENCE_INFO[s].desc) : ''}</span></button>`).join('')}
        </div>`
          : sel.guilty === 'none'
            ? `<p class="meta ct-auto">형량은 자동으로 '무죄'로 기록됩니다.</p>`
            : ''
      }
      <div class="ct-ballot-act">
        <button class="btn primary" type="button" data-cast ${ready ? '' : 'disabled'}>익명으로 투표</button>
        ${mine ? '<button class="btn ghost" type="button" data-cancel>취소</button>' : ''}
      </div>
      ${stat}${anon}`;
    el.querySelectorAll('[data-g]').forEach((b) =>
      b.addEventListener('click', () => {
        sel.guilty = b.dataset.g;
        if (sel.guilty === 'none') sel.sentence = '무죄';
        else if (sel.sentence === '무죄') sel.sentence = null;
        paint();
      })
    );
    el.querySelectorAll('[data-s]').forEach((b) =>
      b.addEventListener('click', () => {
        sel.sentence = b.dataset.s;
        paint();
      })
    );
    el.querySelector('[data-cancel]')?.addEventListener('click', () => {
      editing = false;
      paint();
    });
    el.querySelector('[data-cast]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        await store.castVote(c.id, { guilty: sel.guilty, sentence: sel.guilty === 'none' ? '무죄' : sel.sentence });
        toast('투표가 접수되었습니다. 본 법정이 익명으로 보관합니다.');
        await rerender();
      } catch (err) {
        toast(err.message, 'err');
        paint();
      }
    });
  }
  paint();
}
