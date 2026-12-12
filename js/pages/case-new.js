// #/court/new 사건 접수 (로그인 필요)
import { store, CHARGES } from '../store.js';
import { esc, toast, nav, needLogin } from '../ui.js';

export async function render(root, params) {
  let me = null;
  try {
    me = await store.me();
  } catch (e) {
    /* 아래에서 로그인 안내 */
  }
  if (!me) {
    needLogin();
    return;
  }

  let members = [];
  try {
    members = ((await store.listMembers()) || []).filter((m) => m.id !== me.id && m.status !== 'banned');
  } catch (e) {
    toast(e.message, 'err');
  }

  root.innerHTML = `<div class="page court">
    <a class="ct-back meta" href="#/court">← 재판소로 돌아가기</a>
    <header class="page-head ct-head">
      <p class="ct-eyebrow serif">APPLICATION FOR TRIAL</p>
      <h1 class="title">사건 접수 신청서</h1>
      <p class="sub">본 법정은 접수된 사건을 공정하게 다루겠습니다. 신청인은 성실히 작성하시오.</p>
    </header>

    <form class="paper ct-form stack" id="ct-new" novalidate>
      <div class="ct-warn" role="note">
        <b class="serif">경고</b>
        <p>허위 신고도 재판 대상입니다. 없는 일을 꾸미거나 증거를 조작하면 신고인이 피고석에 앉게 됩니다.</p>
      </div>

      <div class="field">
        <label for="cn-title">사건 제목</label>
        <input class="input" id="cn-title" maxlength="60" placeholder="예) 증바람 중 템트리 관련 언행 건" autocomplete="off" required>
        <p class="hint">한 줄로 간단명료하게 적어 주십시오. (60자 이내)</p>
      </div>

      <div class="field">
        <label for="cn-charge">혐의</label>
        <select class="select" id="cn-charge">
          ${(CHARGES || []).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </select>
        <p class="hint">공지 03의 금지 행위 중 가장 가까운 항목을 고르십시오.</p>
      </div>

      <div class="field">
        <label for="cn-def">피고</label>
        <select class="select" id="cn-def">
          <option value="">피고를 선택하십시오</option>
          ${members.map((m) => `<option value="${esc(m.id)}">${esc(m.nick)}</option>`).join('')}
        </select>
        ${members.length ? '' : '<p class="hint">선택할 수 있는 다른 모임원이 아직 없습니다.</p>'}
      </div>

      <div class="field">
        <label for="cn-body">사건 경위</label>
        <textarea class="textarea" id="cn-body" rows="9" maxlength="3000" placeholder="언제, 어디서, 무슨 일이 있었는지 사실 위주로 적어 주십시오. 감정 표현은 최소한으로."></textarea>
        <p class="hint">증거(링크·사진)는 접수 후 사건 화면에서 제출할 수 있습니다.</p>
      </div>

      <div class="ct-form-act">
        <button class="btn primary" type="submit" id="cn-go">사건 접수하기</button>
        <a class="btn ghost" href="#/court">취소</a>
      </div>
    </form>
  </div>`;

  const form = root.querySelector('#ct-new');
  const go = root.querySelector('#cn-go');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.querySelector('#cn-title').value.trim();
    const charge = form.querySelector('#cn-charge').value;
    const defendantId = form.querySelector('#cn-def').value;
    const body = form.querySelector('#cn-body').value.trim();
    if (!title) return toast('사건 제목을 적어 주십시오.', 'err');
    if (!defendantId) return toast('피고를 선택해 주십시오.', 'err');
    if (!body) return toast('사건 경위를 적어 주십시오.', 'err');
    go.disabled = true;
    try {
      const c = await store.fileCase({ title, charge, defendantId, body });
      toast('사건이 접수되었습니다. 본 법정이 검토를 시작합니다.');
      nav(c && c.id ? `#/court/${c.id}` : '#/court');
    } catch (err) {
      toast(err.message, 'err');
      go.disabled = false;
    }
  });
}
