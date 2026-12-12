// 종합게임 화면: #/games, #/games/<게임>
import { store } from '../store.js';
import { esc, openModal, nav, toast } from '../ui.js';
import { renderBoard } from './aram.js';

function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }

export async function render(root, params = []) {
  const game = params[0] ? decode(params[0]) : '';
  root.innerHTML = `
    <div class="page pl-page">
      <header class="page-head pl-head">
        <h1 class="title pl-bigtitle">${game ? esc(game) : '종합게임'}</h1>
        <p class="sub">${game ? '이 게임 하는 사람, 여기 붙어요.' : '증바람 말고도 우리는 논다. 배그든 좀보이드든 일단 모여요.'}</p>
      </header>
      <nav class="pl-gchips" aria-label="게임 고르기"></nav>
      <div class="pl-board"></div>
    </div>`;

  let games = [];
  try { games = await store.listGames(); } catch (e) { toast(e.message, 'err'); }
  const nameSet = games.map(g => g.name);
  const total = games.reduce((s, g) => s + (g.posts || 0) + (g.parties || 0), 0);
  const chips = root.querySelector('.pl-gchips');
  const items = [`<a class="chip pl-gchip ${!game ? 'on pink' : 'gray'}" href="#/games" ${!game ? 'aria-current="page"' : ''}>전체 <span class="pl-num">${total}</span></a>`];
  const shown = game && !nameSet.includes(game) ? [...games, { name: game, posts: 0, parties: 0 }] : games;
  shown.forEach(g => {
    const on = g.name === game;
    items.push(`<a class="chip pl-gchip ${on ? 'on pink' : 'gray'}" href="#/games/${encodeURIComponent(g.name)}" ${on ? 'aria-current="page"' : ''}>${esc(g.name)} <span class="pl-num">${(g.posts || 0) + (g.parties || 0)}</span></a>`);
  });
  items.push('<button type="button" class="chip pl-gchip yellow pl-gadd">＋ 게임 추가</button>');
  chips.innerHTML = items.join('');
  chips.querySelector('.pl-gadd').addEventListener('click', () => {
    const form = document.createElement('form');
    form.className = 'stack pl-form';
    form.innerHTML = `<div class="field"><label>게임 이름</label><input class="input" name="g" maxlength="30" placeholder="예: 발로란트" autocomplete="off"><div class="hint">이름만 정하면 그 게임 방으로 가요. 첫 글이나 모집을 쓰면 칩이 생겨요.</div></div>
      <div class="pl-form-foot"><button type="button" class="btn ghost" data-cancel>취소</button><button class="btn primary" type="submit">만들러 가기</button></div>`;
    const close = openModal({ title: '게임 추가', body: form, actions: [] });
    form.querySelector('[data-cancel]').addEventListener('click', () => close());
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const name = form.elements.g.value.trim();
      if (!name) { toast('게임 이름이 비었어요.', 'err'); return; }
      close();
      nav('#/games/' + encodeURIComponent(name));
    });
    setTimeout(() => form.elements.g.focus(), 30);
  });

  await renderBoard(root.querySelector('.pl-board'), {
    key: 'games:' + game, kind: 'game', board: 'game', game: game || undefined,
    games: true, showGame: !game, maxSlots: 10, defaultSlots: 4,
    postTab: '게임 썰·자랑',
    partyEmpty: [game ? `${game} 같이 할 사람이 아직 없어요. 첫 판 열어주실 분?` : '아직 아무도 없어요. 첫 판 열어주실 분?', '판 열기'],
    postEmpty: [game ? `${game} 이야기가 아직 없어요. 첫 글의 주인공이 되어보세요.` : '조용하네요. 아무 게임 얘기나 던져봐요.', '글쓰기'],
    // 새 게임으로 글/모집을 쓰면 칩을 다시 그리려고 화면 전체를 다시 불러옴
    onWritten: g => {
      if (game && g === game) render(root, params);
      else if (g && !game) render(root, params);
      else nav('#/games/' + encodeURIComponent(g));
    }
  });
}
