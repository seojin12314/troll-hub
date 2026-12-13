// A short, optional game before the reveal. Never receives or alters teams.
const games = {
  pinball: ['중앙에 맞춰 공을 쏘세요', '발사!', '<div class="power"><i></i></div>'],
  roulette: ['화살표가 금색 칸에 오면 멈추세요', '멈춰!', '<div class="dial"><i></i></div>'],
  swirl: ['버튼을 연타해 회오리를 키우세요', '회오리 충전', '<div class="charge"><b>0 / 12</b></div>'],
  slot: ['별이 뜰 때마다 릴을 멈추세요', '릴 정지', '<div class="reels"><i></i><i></i><i></i></div>'],
  cards: ['금빛 에이스의 위치를 기억하세요', '', '<div class="guess"></div>'],
};

export async function challenge({arena, fx, sfx, wait}) {
  const [title, label, field] = games[fx];
  const game = document.createElement('section');
  game.className = 'mini';
  game.innerHTML = `<div class="mini-clock"><i></i></div>
    <h3>${title}</h3><div class="mini-field">${field}</div>
    <button type="button" class="btn mini-act">${label}</button>
    <small>팀 배정과 무관한 보너스 게임 · <button type="button" class="mini-pass">바로 추첨</button></small>`;
  arena.appendChild(game);
  const $ = s => game.querySelector(s);
  const action = $('.mini-act'), marker = $('.mini-field i');
  const clock = $('.mini-clock i');
  const start = performance.now(), limit = 5500;
  let score = 0, done = false, passed = false, hits = 0, accuracy = 0;
  const reels = [...game.querySelectorAll('.reels i')];
  const ace = Math.floor(Math.random()*3);
  const cards = [];
  if (fx === 'cards') {
    action.hidden = true;
    for(let i=0;i<3;i++) {
      const card = document.createElement('button');
      card.textContent = i===ace ? 'A' : '♠';
      card.className = i===ace ? 'gold' : '';
      card.disabled = true;
      card.setAttribute('aria-label', (i+1)+'번 카드');
      card.onclick = () => {
        if(done) return;
        score = i===ace ? 100 : 0;
        cards.forEach((el,j)=>{el.className=j===ace?'gold':'';el.textContent=j===ace?'A':'♠'});
        card.classList.add('picked');
        done = true;
      };
      $('.guess').appendChild(card);
      cards.push(card);
    }
  }
  $('.mini-pass').onclick = () => { passed = done = true; };
  action.onclick = () => {
    if (done) return;
    if (fx === 'swirl') {
      hits++;
      score = Math.round(hits*100/12);
      $('.charge b').textContent = hits+' / 12';
      $('.charge').style.setProperty('--filled',score+'%');
      sfx.tick(hits/12);
      done = hits===12;
    } else if (fx==='slot') {
      const reel = reels[hits++];
      reel.classList.add('locked');
      if(reel.textContent==='★') score += hits===3?34:33;
      sfx.tick(hits/3);
      done = hits===3;
    } else {
      score = Math.round(accuracy*100);
      done = true;
    }
  };
  let hidden = false;
  try {
    while(!done) {
      const ms = performance.now()-start;
      if(ms>=limit) break;
      clock.style.transform = 'scaleX('+(1-ms/limit)+')';
      if(fx==='pinball') {
        const x = Math.abs(ms/900%2-1);
        marker.style.left = (100*x)+'%';
        accuracy = 1-Math.abs(2*x-1);
      } else if(fx==='roulette') {
        const turn = (ms/1750+.5)%1;
        marker.style.transform = 'rotate('+turn+'turn)';
        accuracy = 1-2*Math.min(turn,1-turn);
      } else if(fx==='slot') {
        for(let i=hits;i<3;i++) reels[i].textContent = ['◆','★','♥'][Math.floor(ms/300+i)%3];
      } else if(fx==='cards' && !hidden && ms>=1150) {
        hidden = true;
        $('h3').textContent = '에이스는 어디에 있을까요?';
        cards.forEach(card=>{card.className='';card.textContent='?';card.disabled=false});
      }
      await wait(20);
    }
    if(passed || (!done && !hits)) return '';
    done = true;
    const result = score+'점';
    $('h3').textContent = (score>=90?'대성공! ':'보너스 ') + result;
    action.disabled = true;
    if(score>=90) sfx.ding(); else sfx.tick(.6);
    await wait(650);
    return result;
  } finally {
    game.remove();
  }
}
