// The draw already happened. Each route uses shuffled left/right bounces
// constrained to land in the assigned lane, including on replay.
export async function pinball({box, order, say, sfx, tween, launch, setHot, shuffled, wait}) {
  const pegs = [];
  for (let row = 0; row < 6; row++) {
    for (let j = -6 + row % 2; j <= 6; j += 2) {
      pegs.push(`<circle cx="${220+j*28}" cy="${86+row*55}" r="6" fill="var(--ink)" stroke="var(--line)" stroke-width="3"/>`);
    }
  }
  box.innerHTML = `<svg class="pin-field" viewBox="0 0 440 500" aria-hidden="true">
    <defs>
      <pattern id="pin-grid" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.2" fill="var(--line)"/></pattern>
      <radialGradient id="pin-glass" cx=".3" cy=".25" r=".8"><stop stop-color="white"/><stop offset=".45" stop-color="var(--yellow)"/><stop offset="1" stop-color="var(--pink)"/></radialGradient>
    </defs>
    <rect x="6" y="6" width="428" height="488" rx="40" fill="var(--bg)" stroke="var(--line)" stroke-width="5"/>
    <rect x="13" y="13" width="414" height="474" rx="36" fill="url(#pin-grid)"/>
    ${['pink','mint'].map((color,i)=>`<g transform="${i?'translate(440 0) scale(-1 1)':''}" fill="var(--${color})">
      <path d="M180 22H48Q22 22 22 50V390L50 418H207L220 396" fill="none" stroke="currentColor" style="color:var(--${color})" stroke-width="6" stroke-linejoin="round"/>
      <path d="M48 427H209V477H64L35 449Z"/><path d="M39 145l14 14-14 14v-8l6-6-6-6zm0 110 14 14-14 14v-8l6-6-6-6z"/>
      <path d="M60 45h90l-10 10H50Z" opacity=".5"/></g>`).join('')}
    <g fill="var(--bg)" font-size="32" font-weight="900" text-anchor="middle"><text x="130" y="462">A</text><text x="310" y="462">B</text></g>
    ${pegs.join('')}
    <path class="pin-tail" fill="none" stroke="var(--yellow)" stroke-linecap="round" stroke-width="5" opacity=".46"/>
    <circle class="pin-wave" r="0" stroke="var(--yellow)" stroke-width="2" fill="none"/>
    <circle class="pin-orb" cx="220" cy="28" r="12" fill="url(#pin-glass)"/>
  </svg>`;
  const ball = box.querySelector('.pin-orb'), trail = box.querySelector('.pin-tail'), wave = box.querySelector('.pin-wave');
  function at(el,x,y) { el.setAttribute('cx',x); el.setAttribute('cy',y); }
  for (const [i, item] of order.entries()) {
    say(item.name + ' 님은 어느 팀?', {keep:true});
    const side = item.team === 'a' ? -1 : 1;
    const moves = shuffled([1,1,1,1,-1,-1]).map(n=>n*side);
    const xs = [220];
    for (const step of moves) xs.push(xs.at(-1) + step*28);
    let last = -1;
    const tail = [];
    ball.style.opacity = 1;
    await tween(i >= order.length-2 ? 1850 : 1160, u=>{
      const t = Math.max(0, u)*7;
      const k = Math.min(6, Math.floor(t)), f = t-k;
      if(k!==last) {
        if(k) { at(wave,xs[k-1],86+(k-1)*55); sfx.tick(k/7); }
        last=k;
      }
      const x = k ? xs[k-1]+(xs[k]-xs[k-1])*f : 220;
      const y = k ? 68+(k-1)*55+(k===6 ? 98 : 55)*f-96*f*(1-f) : 28+40*f*f;
      at(ball,x,y);
      wave.setAttribute('r', k ? 7+20*f : 0);
      wave.style.opacity = 1-f;
      tail.push(x+','+y);
      if(tail.length>9) tail.shift();
      trail.setAttribute('d','M'+tail.join(' '));
    });
    setHot(item.team);
    sfx.ding();
    await launch(item.name,item.team,ball,{onStart(){ball.style.opacity=0;trail.setAttribute('d','')}});
    await wait(100);
    setHot(null);
  }
}
