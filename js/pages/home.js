import { store } from '../store.js';
import { getMe, esc, chip, timeAgo, fmtWhen, avatar } from '../ui.js';

const safe = p => p.then(v => v || []).catch(() => null);

function seats(p) {
  const n = Math.max(p.slots || 0, (p.members || []).length);
  let h = '';
  for (let i = 0; i < n; i++) h += `<span class="seat${i < (p.members || []).length ? ' on' : ''}"></span>`;
  return `<span class="seats" role="img" aria-label="${(p.members || []).length}명 / ${p.slots}자리">${h}</span>`;
}

function partyCard(p, i) {
  const href = p.kind === 'aram' ? '#/aram' : `#/games/${encodeURIComponent(p.game || '')}`;
  const left = Math.max(0, (p.slots || 0) - (p.members || []).length);
  const war = p.kind === 'aram' && p.mode === '내전';
  const ms = (p.members || []).map(m => m.nick);
  const names = ms.length ? ms.slice(0, 5).join(', ') + (ms.length > 5 ? ` 외 ${ms.length - 5}명` : '') : '';
  return `<a class="card link party-card rise" style="--i:${i}" href="${href}">
    <div class="party-top">${p.kind === 'aram' ? chip('증바람', 'pink') : chip(p.game || '종합게임', 'yellow')}${war ? chip('내전 5 대 5', 'red') : ''}${left ? chip(`${left}자리 남음`, 'mint') : chip('만석', 'gray')}</div>
    <h3 class="h3">${esc(p.title)}</h3>
    <div class="meta">${p.startsAt ? esc(fmtWhen(p.startsAt)) : '시간 미정'} · 방장 ${esc(p.host?.nick || '?')}</div>
    ${names ? `<div class="meta">참석 ${esc(names)}</div>` : ''}
    <div class="party-foot">${seats(p)}<span class="meta">${(p.members || []).length}/${p.slots}</span></div>
  </a>`;
}

function caseCard(c, i) {
  return `<a class="paper case-mini rise" style="--i:${i}" href="#/court/${encodeURIComponent(c.id)}">
    <span class="no">사건 ${esc(c.no)}</span>
    <h3 class="h3">${esc(c.title)}</h3>
    <div class="versus-line">원고 <b>${esc(c.plaintiff?.nick)}</b> 대 피고 <b>${esc(c.defendant?.nick)}</b></div>
    <div class="meta" style="margin-top:8px">${chip(c.charge || '기타', 'red')} ${chip(c.status, c.status === '투표' ? 'pink' : 'gray')} · ${esc(timeAgo(c.createdAt))}</div>
  </a>`;
}

function postRow(p, i) {
  const href = `#/post/${encodeURIComponent(p.id)}`;
  return `<a class="row post-row rise" style="--i:${i}" href="${href}">
    ${avatar(p.author?.nick, true)}
    <div class="row-main"><h3 class="h3">${esc(p.title)}</h3>
      <div class="meta">${esc(p.author?.nick)} · ${esc(timeAgo(p.createdAt))}</div></div>
    <div class="row-side">${chip(p.game || '종합게임', 'yellow')}
      <span class="meta">좋아요 ${p.likes || 0} · 댓글 ${p.commentCount || 0}</span></div>
  </a>`;
}

const fail = '<div class="empty"><b>불러오다 던졌어요</b>잠시 후 새로고침해 주세요.</div>';

export async function render(root, params = []) {
  const me = getMe();
  if (params[0] === 'shuffle' && !document.querySelector('.sf-root')) {
    const { openShuffle } = await import('../shuffle.js');
    if (location.hash !== '#/shuffle') return;
    if (!document.querySelector('.sf-root')) openShuffle({title:'바로 섞기',members:[]}, {quick:true});
  }
  root.innerHTML = `
  <div class="page">
    <section class="hero">
      <div class="hero-art rise" style="--i:1">
        <div class="pic"><img src="assets/troll-cover.webp" alt="증바람 모임 TROLL 대표 그림 — 울다 웃는 치비 챔피언들이 PC방에서 증바람 중" width="1254" height="1254" fetchpriority="high"></div>
        <span class="chip yellow tag">ㅋㅋㅋㅋㅋ</span>
        <span class="chip pink tag two">인생 낭비 중</span>
      </div>
      <div>
        <span class="hero-kicker rise" style="--i:2">게임은 즐겁게, 인성은 정상적으로</span>
        <h1 class="rise" style="--i:3">게임에서 <em>트롤</em>은 허용하되,<br>인성에서 <s>트롤</s>은<br>허용하지 않습니다</h1>
        <p class="rise" style="--i:4">증바람(증강 무작위 총력전)을 즐기는 친목 게임 모임. 실력보다 인성과 재미, 그리고 싸우면 정식으로 재판까지 합니다.</p>
        <div class="hero-cta rise" style="--i:5">
          <a class="btn primary" href="#/aram">같이 할 사람 찾기</a>
          <a class="btn" href="#/rules">공지 읽어보기</a>
        </div>
      </div>
    </section>
    <div id="hm-body"></div>
  </div>`;

  const body = root.querySelector('#hm-body');
  const [aram, game, cases, gp] = await Promise.all([
    safe(store.listParties({ kind: 'aram' })),
    safe(store.listParties({ kind: 'game' })),
    me ? safe(store.listCases()) : [],
    safe(store.listPosts({ board: 'game' })),
  ]);

  const open = [...(aram || []), ...(game || [])].filter(p => !p.closed)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 4);
  const running = (cases || []).filter(c => c.status !== '선고' && c.status !== '기각').slice(0, 3);
  const posts = (gp || []).filter(p => p.board !== 'aram').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
  let n = 0;

  const sect = (title, link, linkLabel, inner) => `<section class="sect">
    <div class="sect-head"><h2 class="h2">${title}</h2><a class="btn ghost sm" href="${link}">${linkLabel}</a></div>${inner}</section>`;

  let html = '';
  html += sect('지금 모집 중인 판', '#/aram', '증바람 가기',
    aram === null && game === null ? fail
      : open.length ? `<div class="grid2">${open.map(p => partyCard(p, n++)).join('')}</div>`
        : `<div class="empty"><b>아직 아무도 없어요</b>첫 판 열어주실 분?<br><a class="btn primary" href="#/aram?new=party">판 열러 가기</a></div>`);
  html += sect('최근 글', '#/games?tab=post', '종합게임 가기',
    gp === null ? fail
      : posts.length ? `<div class="list">${posts.map(p => postRow(p, n++)).join('')}</div>`
        : `<div class="empty"><b>아직 종합게임에 글이 없어요</b>첫 글의 주인공이 되어 보세요.<br><a class="btn primary" href="#/games?new=post">글 쓰러 가기</a></div>`);

  if (running.length || cases === null) html += sect('진행 중인 재판', '#/court', '재판소 가기',
    cases === null ? fail
      : running.length ? `<div class="grid3">${running.map(c => caseCard(c, n++)).join('')}</div>`
        : `<div class="empty"><b>법정이 한가합니다</b>다들 사이좋게 지내나 봐요. 수상할 정도로.<br><a class="btn ghost" href="#/court">재판소 구경하기</a></div>`);
  const intro = [
    ['01', '증바람', '증강 무작위 총력전만 한다. 이상한 증강도, 웃다 진 판도 죄가 아닙니다.', '#/aram', 'sticker'],
    ['02', '종합게임', '배그, 좀보이드 등 롤 말고도 놀 게임은 많다. 종합게임에서 파티를 모집하고 글을 남겨요.', '#/games', 'sticker alt'],
    ['03', '모임재판', '싸우면 배심원 투표로 정식 재판. 모임장도 피고석에 앉습니다.', '#/court', 'sticker'],
  ];
  html += `<section class="sect"><div class="sect-head"><h2 class="h2">여기서 하는 짓</h2></div>
    <div class="grid3">${intro.map(([no, t, d, h, cls], i) => `<a class="card ${cls} link rise" style="--i:${n + i}" href="${h}">
      <div class="intro-no">${no}</div><h3 class="h3" style="font:400 24px/1.3 var(--f-title)">${t}</h3><p class="meta" style="font-size:15px;margin:6px 0 0">${d}</p></a>`).join('')}</div></section>`;

  body.innerHTML = html;
  body.querySelector('.sect-head a').insertAdjacentHTML('beforebegin','<a class="btn sm shuffle-link" href="#/shuffle">팀 섞기</a>');
}
