import { store } from '../store.js';
import { esc, chip, avatar, openModal, toast, timeAgo } from '../ui.js';

const PAGE = 8;
const ymd = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };

const tc = (label, val, color) => `<span class="chip ${color} pl-tchip"><i class="pl-tl">${esc(label)}</i>${esc(val || '미정')}</span>`;

function row(m) {
  const chips = [tc('현재', m.tier, 'gray'), tc('최대', m.peakTier || m.tier, 'gray'), tc('체감', m.feelTier || m.tier, 'pink')];
  if (m.role === 'admin') chips.push(chip('운영진', 'yellow'));
  if (m.status === 'banned') chips.push(chip('영구 추방', 'red'));
  else if (m.status === 'suspended') chips.push(chip(m.suspendedUntil ? `활동 정지 ~${ymd(m.suspendedUntil)}` : '활동 정지', 'red'));
  const n = (m.records || []).length;
  const rec = n ? `<button type="button" class="chip pink" data-rec="${esc(m.id)}" aria-label="${esc(m.nick)} 전과 기록 보기">전과 ${n}범</button>` : '';
  return `<div class="row member-row${m.status === 'banned' ? ' gone' : ''}">
    ${avatar(m.nick)}
    <div class="row-main"><span class="nick">${esc(m.nick)}</span><span class="meta">${ymd(m.joinedAt)} 가입</span></div>
    <div class="row-side">${chips.join('')}${rec}</div>
  </div>`;
}

export async function render(root) {
  const me = await store.me().catch(()=>null);
  if (me?.status !== 'active' && me?.role !== 'admin') {
    root.innerHTML = '<div class="page"><div class="empty"><b>모임원 전용 명단</b>활동 중인 모임원만 볼 수 있어요.<br><a class="btn primary" href="#/login?next=%23%2Fmembers">로그인</a></div></div>';
    return;
  }
  root.innerHTML = `<div class="page"><div class="page-head"><h1 class="title">모임원 <span class="kk">ㅋㅋㅋ</span></h1>
    <p class="sub">인생을 낭비하러 모인 사람들. 정지·추방·전과 기록도 숨기지 않고 공개합니다.</p></div><div id="mm"></div></div>`;
  const box = root.querySelector('#mm');
  let list;
  try { list = await store.listMembers(); }
  catch (e) { box.innerHTML = `<div class="empty"><b>명단이 도망갔어요</b>${esc(e.message || '잠시 후 다시 시도해 주세요.')}</div>`; return; }
  if (!list.length) { box.innerHTML = `<div class="empty"><b>아직 아무도 없어요</b>첫 모임원이 되어 보실래요?<br><a class="btn primary" href="#/login">가입하기</a></div>`; return; }

  let shown = PAGE;
  const draw = () => {
    box.innerHTML = `<p class="meta" style="margin-bottom:10px">모임원 ${list.length}명</p>
      <div class="list">${list.slice(0, shown).map(row).join('')}</div>
      ${list.length > shown ? `<div class="spread" style="justify-content:center;margin-top:12px"><button type="button" class="more" id="more">더 보기 (${list.length - shown}명 남음)</button></div>` : ''}`;
    const more = box.querySelector('#more');
    if (more) more.addEventListener('click', () => { shown += PAGE; draw(); });
    box.querySelectorAll('[data-rec]').forEach(b => b.addEventListener('click', () => {
      const m = list.find(x => x.id === b.dataset.rec);
      if (!m) return toast('기록을 못 찾았어요', 'err');
      const items = (m.records || []).map(r => `<li><a href="#/court/${encodeURIComponent(r.caseId)}" data-close>
        <span class="serif"><b>${esc(r.caseNo)}</b></span><span>${chip(r.sentence, r.sentence === '최고형' || r.sentence === '중범죄' ? 'red' : 'yellow')} <span class="meta">${esc(ymd(r.date))}</span></span></a></li>`).join('');
      const close = openModal({
        title: `${m.nick}님의 전과 ${m.records.length}범`,
        body: `<p class="meta" style="margin-bottom:12px">사건 번호를 누르면 재판 기록으로 이동합니다.</p><ul class="rec-list">${items}</ul>`,
        actions: [{ label: '닫기', kind: 'ghost' }],
      });
      document.querySelectorAll('.modal [data-close]').forEach(a => a.addEventListener('click', () => close()));
    }));
  };
  draw();

  // 운영 기록 (누구나 볼 수 있는 최근 10건)
  if (typeof store.listAdminLog !== 'function') return;
  try {
    const log = (await store.listAdminLog()).slice(0, 10);
    if (!log.length) return;
    const det = document.createElement('details');
    det.className = 'ad-pub';
    det.innerHTML = `<summary>운영 기록 (최근 ${log.length}건)</summary>
      <p class="meta">운영진이 직접 한 조치는 전부 여기에 공개됩니다.</p>
      <div class="list">${log.map(l => `<div class="row ad-row ad-log"><div class="row-main">
        <div class="ad-chips">${chip(l.action, 'gray')}<b>${esc(l.target || '')}</b></div>
        <div class="meta">${esc(l.by)} · ${esc(timeAgo(l.at))}</div>
        ${l.detail ? `<div class="ad-detail">${esc(l.detail)}</div>` : ''}</div></div>`).join('')}</div>`;
    root.querySelector('.page').appendChild(det);
  } catch { /* 기록을 못 불러와도 명단은 그대로 */ }
}
