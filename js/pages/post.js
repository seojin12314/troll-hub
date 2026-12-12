// 글 보기: #/post/<id>
import { store } from '../store.js';
import { esc, toast, openModal, timeAgo, nav, needLogin, avatar, linkify } from '../ui.js';

export async function render(root, params = []) {
  const id = decodeURIComponent(params[0] || '');
  root.innerHTML = '<div class="page pl-page"><p class="meta">불러오는 중…</p></div>';
  let post, me;
  try {
    [post, me] = await Promise.all([store.getPost(id), store.me().catch(() => null)]);
  } catch (e) {
    root.innerHTML = `<div class="page pl-page"><div class="empty"><p>${esc(e.message || '글이 사라졌어요. 증발했나봐요.')}</p><a class="btn primary" href="#/aram">목록으로</a></div></div>`;
    return;
  }
  if (!post) {
    root.innerHTML = '<div class="page pl-page"><div class="empty"><p>이 글은 없어요. 누가 지웠거나 원래 없었거나.</p><a class="btn primary" href="#/aram">목록으로</a></div></div>';
    return;
  }
  const back = post.board === 'aram' ? '#/aram' : (post.game ? '#/games/' + encodeURIComponent(post.game) : '#/games');
  const backLabel = post.board === 'aram' ? '증바람으로' : (post.game ? post.game + ' 목록으로' : '종합게임으로');
  const canDelete = !!me && (me.id === post.author.id || me.role === 'admin');
  const comments = post.comments || [];

  root.innerHTML = `
    <div class="page pl-page pl-read">
      <a class="pl-back" href="${back}">← ${esc(backLabel)}</a>
      <article class="card pl-article">
        <h1 class="title pl-read-title">${esc(post.title)}</h1>
        <div class="pl-author">${avatar(post.author.nick, true)}<span><b>${esc(post.author.nick)}</b><br><span class="meta">${esc(timeAgo(post.createdAt))}${post.game && post.board === 'game' ? ' · ' + esc(post.game) : ''}</span></span></div>
        <div class="pl-text">${linkify(post.body)}</div>
        ${post.image ? `<img class="pl-photo" src="${esc(post.image)}" alt="첨부 사진" loading="lazy">` : ''}
        <div class="pl-actions">
          <button class="btn sm ${post.likedByMe ? 'primary' : 'ghost'}" data-like aria-pressed="${!!post.likedByMe}">좋아요 <span class="pl-num">${post.likes || 0}</span></button>
          ${canDelete ? '<button class="btn sm danger" data-del>삭제</button>' : ''}
        </div>
      </article>
      <section class="pl-comments">
        <h2 class="h2">댓글 <span class="pl-num">${comments.length}</span></h2>
        <div class="list pl-clist">
          ${comments.length ? comments.map(c => `
            <div class="row pl-comment">
              <div class="row-main"><div class="pl-cmeta">${avatar(c.author.nick, true)} <b>${esc(c.author.nick)}</b> <span class="meta">${esc(timeAgo(c.createdAt))}</span></div>
              <div class="pl-ctext">${linkify(c.body)}</div></div>
            </div>`).join('') : '<p class="meta">아직 댓글이 없어요. 첫 ㅋㅋ를 남겨주세요.</p>'}
        </div>
        <form class="pl-cform stack" novalidate>
          <textarea class="textarea" name="body" rows="3" maxlength="500" placeholder="댓글 남기기" aria-label="댓글"></textarea>
          <div class="spread"><span class="hint">예의는 놓지 말기.</span><button class="btn primary sm" type="submit">댓글 달기</button></div>
        </form>
      </section>
    </div>`;

  const again = () => render(root, params);
  root.querySelector('[data-like]').addEventListener('click', async () => {
    if (!(await needLogin())) return;
    try { await store.toggleLike(post.id); again(); } catch (e) { toast(e.message, 'err'); }
  });
  const del = root.querySelector('[data-del]');
  if (del) del.addEventListener('click', () => {
    const close = openModal({
      title: '글 삭제', body: '<p>정말 지울까요? 되돌릴 수 없어요.</p>',
      actions: [
        { label: '취소', kind: 'ghost', onClick: () => {} },
        { label: '삭제', kind: 'danger', onClick: async () => {
          try { await store.deletePost(post.id); toast('지웠어요.'); nav(back); }
          catch (e) { toast(e.message, 'err'); }
        } }
      ]
    });
  });
  const form = root.querySelector('.pl-cform');
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const body = form.elements.body.value.trim();
    if (!(await needLogin())) return;
    if (!body) { toast('빈 댓글은 투명 인간이에요.', 'err'); return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try { await store.addComment(post.id, body); again(); }
    catch (e) { toast(e.message, 'err'); btn.disabled = false; }
  });
}
