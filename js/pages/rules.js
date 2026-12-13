// 모임 공지 전문 (원문: NOTICE.md)
import { esc } from '../ui.js';

const li = arr => `<ul class="checks">${arr.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;

const OFFENSES = [
  ['①', '여미새·남미새 행위', ['과도한 이성 접근 및 집착', '이성에 따른 태도 변화 및 편애', '상대방이 원하지 않는 플러팅 및 개인 연락']],
  ['②', '분란 조장 및 분노조절 실패', ['정치질, 이간질, 뒷담화, 편 가르기', '게임 중 과도한 분노 표출', '개인적인 감정을 모임 전체로 확산시키는 행위']],
  ['③', '고의적인 게임 방해', ['일부러 게임을 던지는 행위', '감정적인 탈주 및 잠수', '팀원의 게임 진행을 고의로 방해하는 행위']],
  ['④', '과도한 훈수 및 실력 비하', ['요청하지 않은 지속적인 훈수', '티어 및 게임 실력을 이유로 무시하는 행위', '패배의 책임을 특정인에게 전가하는 행위']],
  ['⑤', '선을 넘는 장난', ['성희롱 및 인신공격', '외모, 직업, 가족, 경제력 등에 대한 비하', '상대방이 불쾌감을 표현했음에도 지속하는 장난']],
  ['⑥', '친목질 및 파벌 형성', ['기존 친분을 이용한 신규 모임원 배척', '특정 모임원에 대한 집단 따돌림', '개인적인 갈등을 이유로 다른 모임원에게 편들기를 강요하는 행위']],
  ['⑦', '기타 금지 행위', ['무단 광고, 영업 및 종교 권유', '금전 대여 및 투자 권유', '동의 없는 개인정보, 사진 및 대화 내용 유출', '허위 사실 유포', '모임 내 갈등을 외부로 확산시키는 행위']],
];

const STEPS = ['사건 접수 및 재판 개정', '원고 및 피고의 입장 발표', '증거 자료 제출', '배심원 질의 및 사실관계 확인', '배심원 익명 투표', '최종 판결 및 형량 선고'];
const LADDER = [['무죄', '혐의 없음'], ['경범죄', '구두 경고'], ['일반 범죄', '공식 경고'], ['중범죄', '일정 기간 활동 정지'], ['최고형', '모임 영구 추방']];
const CHAPS = [['01', '가입 조건', 'c1'], ['02', '운영 방식', 'c2'], ['03', '금지 행위', 'c3'], ['04', '정모·벙개', 'c4'], ['05', '사법부', 'c5'], ['06', '기본 정신', 'c6']];

const head = (no, t) => `<div class="chap-head"><span class="chap-no" aria-hidden="true">${no}</span><h2 class="h2">${t}</h2></div>`;

export async function render(root) {
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <h1 class="title">TROLL | 증바람 모임 <span class="kk">공지사항</span></h1>
      <p class="sub"><b style="color:var(--ink)">게임은 즐겁게, 인성은 정상적으로.</b><br>
      TROLL은 리그 오브 레전드의 증바람(증강 무작위 총력전)을 즐기는 친목 게임 모임입니다.
      승패보다는 재미를 추구하며, 누구나 부담 없이 접속해서 함께 게임할 수 있는 모임을 지향합니다.</p>
    </div>
    <nav class="rules-nav" aria-label="장 바로가기">${CHAPS.map(([no, t, id]) => `<button type="button" data-go="${id}"><b>${no}</b>${t}</button>`).join('')}</nav>
    <div class="rules-shell">

      <section class="chapter" id="c1">${head('01', '가입 조건')}
        <div class="grid2">
          <div class="card sticker"><span class="chip pink">남성</span><p class="h2" style="margin:10px 0 0">골드 티어 이상</p></div>
          <div class="card sticker alt"><span class="chip mint">여성</span><p class="h2" style="margin:10px 0 0">티어 제한 없음</p></div>
        </div>
        <div class="card" style="margin-top:16px">${li([
          '기본적인 의사소통과 예의를 갖춘 사람', '승패에 과도하게 집착하지 않는 사람',
          '기존 모임원과 신규 모임원 모두 편하게 어울릴 수 있는 사람', '접속 시간 및 게임 참여 횟수 제한 없음', '디스코드 및 마이크 사용은 자유'])}</div>
        <p class="lead" style="margin-top:14px"><b>게임 실력보다 인성과 재미를 중요하게 생각합니다.</b></p>
      </section>

      <section class="chapter" id="c2">${head('02', '모임 운영 방식')}
        <div class="card">${li([
          '본 모임의 주력 게임은 증바람입니다.', '공식 내전은 소환사의 협곡이 아닌 증바람으로만 진행합니다.', '게임 참여 및 초대는 누구나 자유롭게 가능합니다.',
          '게임 참여를 강요하거나 불참을 이유로 불이익을 주지 않습니다.', '기존 모임원과 신규 모임원 사이에 차별을 두지 않습니다.',
          '게임 중 빈자리가 있다면 신규 모임원도 적극적으로 초대해 주세요.', '개인적으로 다른 게임을 즐기는 것은 자유입니다.'])}</div>
      </section>

      <section class="chapter" id="c3">${head('03', '모임 내 금지 행위')}
        <div class="grid2">${OFFENSES.map(([n, t, items]) => `<div class="card offense static"><span class="num" aria-hidden="true">${n}</span><h3 class="h3"><span class="sr" style="position:absolute;left:-9999px">${n} </span>${t}</h3>${li(items)}</div>`).join('')}</div>
      </section>

      <section class="chapter" id="c4">${head('04', '정모 및 벙개')}
        <div class="grid2">
          <div class="card static"><h3 class="h3"><span class="chip yellow">정모</span></h3>${li(['공식 정모는 운영진이 별도로 공지하는 경우에만 진행합니다.', '참석 여부는 개인의 자유입니다.'])}</div>
          <div class="card static"><h3 class="h3"><span class="chip pink">벙개</span></h3>${li([
            '모든 모임원은 자유롭게 벙개를 개최할 수 있습니다.', '식사, 술자리, PC방, 여행 등 종류에 제한을 두지 않습니다.', '벙개 참여는 자율이며 참석을 강요할 수 없습니다.',
            '비용 및 정산 방식은 사전에 참여자들과 협의해 주세요.',
            '벙개 운영 및 관리에 대한 책임은 벙주에게 있으며, 공식 모임은 개인 벙개에서 발생한 사건·사고에 대해 운영상 책임을 지지 않습니다.',
            '개인의 위법행위 및 과실에 대한 책임은 해당 당사자에게 있습니다.', '벙개에서 발생한 분쟁에 대해서도 당사자가 원할 경우 모임재판을 요청할 수 있습니다.'])}</div>
        </div>
      </section>

      <section class="chapter" id="c5">${head('05', 'TROLL 사법부')}
        <div class="paper">
          <p class="lead" style="color:var(--paper-ink)">모임 내 분란이나 규칙 위반이 발생할 경우, 모임재판이 개최될 수 있습니다.<br>
          모임장 개인의 독단적인 판단이 아닌 모임원들의 배심원 참여 및 투표를 통해 판결합니다.</p>
          <span class="stamp pending" style="font-size:16px">엄숙한 척 중</span>
        </div>
        <h3 class="sub-h">재판 진행 절차</h3>
        <ol class="steps">${STEPS.map(s => `<li>${s}</li>`).join('')}</ol>
        <p style="margin-top:14px">사건 당사자는 투표권이 없으며, 이해관계가 없는 모임원이 배심원으로 참여합니다.<br>
        유효 투표의 과반수를 기준으로 판결하며, 증거가 불충분하거나 과반수에 도달하지 못할 경우 징계를 확정하지 않습니다.</p>
        <h3 class="sub-h">형량</h3>
        <div class="ladder">${LADDER.map(([n, d], i) => `<div class="rung s${i + 1}"><span class="lv" aria-hidden="true">${i + 1}단계</span><b>${n}</b><span>${d}</span></div>`).join('')}</div>
        <div class="rule-box bad" style="margin-top:18px">허위 신고, 증거 조작, 여론 조작 및 재판 이후 보복 행위 역시 재판 대상입니다.<br>
        <b>모임장과 운영진 또한 재판 대상에서 제외되지 않습니다.</b></div>
        <p style="margin-top:16px"><a class="btn primary" href="#/court">재판소 구경하기</a></p>
      </section>

      <section class="chapter" id="c6">${head('06', 'TROLL 기본 정신')}
        <ul class="spirit-list">
          <li>게임을 못하는 것은 죄가 아닙니다.</li><li>이상한 증강을 고르는 것도 죄가 아닙니다.</li>
          <li>기상천외한 템트리를 가는 것도 죄가 아닙니다.</li><li>웃다가 게임을 지는 것도 죄가 아닙니다.</li>
          <li>재미없는 드립도 처벌하지 않습니다.</li><li class="warn">다만 재미없는 드립을 재미있다고 강요하지 마십시오.</li>
        </ul>
        <div class="spirit">
          <p class="big">게임에서 트롤은 허용하되,<br>인성에서 트롤은 허용하지 않습니다.</p>
          <p class="small">게임은 즐기려고 하는 것이지, 스트레스를 받으려고 하는 것이 아닙니다.<br>정신줄은 놓아도 예의는 놓지 맙시다.</p>
        </div>
      </section>
    </div>
    <div class="notice-end">
      <p class="h2" style="margin-bottom:6px">TROLL | 증바람에 인생을 낭비하는 사람들</p>
      <p class="meta">가입 시 위 운영 규칙에 동의한 것으로 간주합니다.</p>
      <p><a class="btn primary" href="#/login/signup">가입하러 가기</a></p>
    </div>
  </div>`;

  root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    const el = root.querySelector('#' + b.dataset.go);
    if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
}
