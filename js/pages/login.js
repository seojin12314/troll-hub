import { store, TIERS } from '../store.js';
import { esc, toast, nav } from '../ui.js';

const GOLD = TIERS.indexOf('골드');

export async function render(root,params=[]) {
  let me = null;
  try { me = await store.me(); } catch { /* 비로그인 취급 */ }
  if (me) {
    root.innerHTML = `<div class="page"><div class="login-wrap"><div class="empty"><b>이미 입장하셨어요</b>${esc(me.nick)}님, 문 앞에서 뭐 하세요.<br><a class="btn primary" href="#/">홈으로</a></div></div></div>`;
    return;
  }
  let mode = params[0] === 'signup' ? 'up' : 'in';
  const tierOpts = TIERS.map(t => `<option>${esc(t)}</option>`).join('');

  const draw = () => {
    root.innerHTML = `
    <div class="page"><div class="login-wrap">
      <div class="page-head"><h1 class="title">${mode === 'in' ? '로그인' : '가입'} <span class="kk">ㅋㅋ</span></h1>
        <p class="sub">${mode === 'in' ? '닉네임과 비밀번호만 있으면 됩니다. 가입할 때 사용한 닉네임을 입력하세요.' : '인성 하나 들고 오세요. 나머지는 모임이 알아서 합니다.'}</p></div>
      <div class="tabs" role="tablist" style="margin-bottom:16px">
        <button type="button" class="tab${mode === 'in' ? ' on' : ''}" role="tab" aria-selected="${mode === 'in'}" data-m="in">로그인</button>
        <button type="button" class="tab${mode === 'up' ? ' on' : ''}" role="tab" aria-selected="${mode === 'up'}" data-m="up">가입</button>
      </div>
      <form class="card static login-card stack" id="f" novalidate>
        <div class="field"><label for="nick">닉네임</label><input class="input" id="nick" name="nick" autocomplete="username" maxlength="16" required placeholder="소환사명이나 편한 이름"></div>
        <div class="field"><label for="pw">비밀번호</label><input class="input" id="pw" name="pw" type="password" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" required placeholder="${mode === 'up' ? '6자 이상' : ''}">${mode === 'up' ? '<span class="hint">비밀번호를 잊으셨다면 운영진에게 초기화를 문의하세요.</span>' : ''}</div>
        ${mode === 'up' ? `
        <div class="field"><span class="lab" id="g-l">성별</span>
          <div class="radios" role="radiogroup" aria-labelledby="g-l">
            <label><input type="radio" name="gender" value="남"><span>남</span></label>
            <label><input type="radio" name="gender" value="여"><span>여</span></label>
          </div></div>
        <div class="field"><label for="tier">현재 티어</label>
          <select class="select" id="tier" name="tier"><option value="">지금 티어를 골라 주세요</option>${tierOpts}</select>
          <div class="rule-box" id="rule">가입 조건 : 남성은 현재 티어 <b>골드 이상</b>, 여성은 티어 제한 없음. 실력보다 인성이 먼저입니다.</div></div>
        <div class="field"><label for="peak">최대 티어</label>
          <select class="select" id="peak" name="peak"><option value="">역대 가장 높았던 티어</option>${tierOpts}</select>
          <span class="hint">살면서 한 번이라도 찍어본 가장 높은 티어. 시즌 보상 받은 그 순간이면 됩니다.</span></div>
        <div class="field"><label for="feel">증바람 체감 티어</label>
          <select class="select" id="feel" name="feel"><option value="">증바람에서의 나는…</option>${tierOpts}</select>
          <span class="hint">증바람에서만큼은 내가 이 정도다, 하는 본인 입으로 하는 자기 평가. 팀 섞을 때 참고합니다. 틀려도 책임은 안 묻습니다.</span></div>
        <label class="check"><input type="checkbox" name="agree" id="agree"><span>모임 <a href="#/rules" target="_blank" rel="noopener">공지사항(운영 규칙)</a>을 읽었고 동의합니다.</span></label>` : ''}
        ${mode === 'in' ? '<details class="hint"><summary>비밀번호를 잊으셨나요?</summary>운영진에게 닉네임과 함께 초기화를 요청해 주세요. 기존 비밀번호는 보내지 마세요.</details>' : ''}
        <p class="hint err" id="err" role="alert" hidden></p>
        <button class="btn primary block" type="submit" id="go">${mode === 'in' ? '입장하기' : '가입하고 입장'}</button>
      </form>
    </div></div>`;

    root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.m; draw(); }));
    const f = root.querySelector('#f');
    const err = root.querySelector('#err');
    const rule = root.querySelector('#rule');
    const showErr = m => { err.textContent = m; err.hidden = !m; };

    const checkTier = () => {
      if (!rule) return true;
      const g = f.gender.value, t = f.tier.value;
      const bad = g === '남' && t && TIERS.indexOf(t) < GOLD;
      rule.classList.toggle('bad', !!bad);
      rule.innerHTML = bad
        ? `<b>앗, 남성은 현재 티어 골드 이상부터 가입할 수 있어요.</b><br>${esc(t)}는 아직 한 끗 모자랍니다. 티어를 올려서 다시 오시면 환영합니다.`
        : '가입 조건 : 남성은 현재 티어 <b>골드 이상</b>, 여성은 티어 제한 없음. 실력보다 인성이 먼저입니다.';
      return !bad;
    };
    if (rule) { f.addEventListener('change', checkTier); }

    f.addEventListener('submit', async e => {
      e.preventDefault();
      showErr('');
      const nick = f.nick.value.trim(), password = f.pw.value;
      if (!nick || !password) return showErr('닉네임과 비밀번호를 모두 적어 주세요.');
      const btn = root.querySelector('#go');
      try {
        if (mode === 'up') {
          if (nick.length < 2) return showErr('닉네임은 두 글자 이상으로 부탁드려요.');
          if (password.length < 6) return showErr('비밀번호는 6자 이상이어야 해요.');
          if (!f.gender.value) return showErr('성별을 골라 주세요.');
          if (!f.tier.value) return showErr('현재 티어를 골라 주세요.');
          if (!f.peak.value) return showErr('최대 티어를 골라 주세요.');
          if (!f.feel.value) return showErr('증바람 체감 티어를 골라 주세요.');
          const UNR = TIERS.indexOf('언랭크'), ci = TIERS.indexOf(f.tier.value), pi = TIERS.indexOf(f.peak.value);
          if (ci !== UNR && pi !== UNR && pi < ci) return showErr('최대 티어가 현재 티어보다 낮을 수는 없어요. 둘 중 하나를 다시 골라 주세요.');
          if (!checkTier()) return showErr('남성은 골드 티어 이상만 가입할 수 있어요. 공지 01을 확인해 주세요.');
          if (!f.agree.checked) return showErr('공지사항에 동의해야 가입할 수 있어요.');
          btn.disabled = true;
          await store.signUp({ nick, password, tier: f.tier.value, peakTier: f.peak.value, feelTier: f.feel.value, gender: f.gender.value, agree: true });
          toast('가입 완료. 인생 낭비 모임에 오신 걸 환영합니다');
        } else {
          btn.disabled = true;
          await store.signIn({ nick, password });
          toast(`${nick}님, 어서 오세요`);
        }
        const next = new URLSearchParams(location.hash.split('?')[1]).get('next');
        nav(next?.startsWith('#/') ? next : '#/');
      } catch (er) {
        btn.disabled = false;
        showErr(er.message || '앗, 입장 실패. 다시 한 번 해주세요.');
      }
    });
    const first = root.querySelector('#nick'); if (first) first.focus({ preventScroll: true });
  };
  draw();
}
