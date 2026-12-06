export function measureAnchors(samples){
 const cells=new Map(),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 for(const s of samples){const [x,y,z,r,g,b,sz]=s;if(!s.every(Number.isFinite)||z>3.5||z<-5.4||x<-2.2||x>2.3||y< -2.5||y>.65)continue;const k=[Math.floor(x/.36),Math.floor(y/.36),Math.floor(z/.42)].join(':');let c=cells.get(k);if(!c){c={p:[0,0,0],rgb:[0,0,0],n:0,sat:0,scale:0};cells.set(k,c)}c.n++;for(let j=0;j<3;j++){c.p[j]+=s[j];c.rgb[j]+=s[j+3]}c.sat+=Math.max(r,g,b)-Math.min(r,g,b);c.scale+=clamp(sz,-12,2);}
 const candidates=[...cells.values()].filter(c=>c.n>=5).map(c=>{c.p=c.p.map(v=>v/c.n);c.rgb=c.rgb.map(v=>v/c.n);c.sat/=c.n;c.scale/=c.n;c.rank=Math.log1p(c.n)*(1+.55*c.sat);return c});
 if(!candidates.length)throw Error('No occupied cells in the calibrated capture volume');
 const chosen=[];for(let i=0;i<12;i++){let best=null,rank=-Infinity;for(const c of candidates){if(chosen.includes(c))continue;const d=chosen.length?Math.min(...chosen.map(a=>Math.hypot(...a.p.map((v,j)=>v-c.p[j])))):2;const score=c.rank*(.18+Math.min(2.4,d)*1.1);if(score>rank){rank=score;best=c}}if(!best)break;chosen.push(best)}
 const max=Math.max(...chosen.map(c=>c.n));return {count:cells.size,anchors:chosen.map(c=>({p:c.p,rgb:c.rgb,energy:.45+.55*Math.sqrt(c.n/max),radius:clamp(.7+.13*Math.log1p(c.n)+.15*c.sat,.75,1.65),scale:c.scale}))};
}
export function actAt(t,mode=0){const duration=9,x=Math.max(0,Math.min(53.999,t)),a=Math.floor(x/duration),p=x/duration-a;const sm=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};const envelope=mode?1:sm(p/.19)*(1-sm((p-.76)/.24));return {kind:mode?mode-1:a,phase:p,envelope}}
export function clamp(x,a=0,b=1){return Math.max(a,Math.min(b,x))}
export function smooth(x){x=clamp(x);return x*x*(3-2*x)}
export function hash(n){let x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)}
export function corridor(z){const route=[[3.3,.075,.26],[2.2,.075,.273],[1.2,.08,.283],[.2,.10,.266],[-.8,.19,.25],[-1.8,.25,.23],[-2.8,.40,.25],[-3.8,.45,.244],[-4.8,.48,.245]];for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];if(z>=b[0]){const t=clamp((a[0]-z)/(a[0]-b[0]));return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}}return route.at(-1).slice(1)}
export function composition(t,mode=0){
 const s=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)},pulse=(a,b,c,d)=>s((t-a)/(b-a))*(1-s((t-c)/(d-c)));
 const weights=[.12*(1-s((t-5)/6)),pulse(6,13,19,27),pulse(18,25,32,40),pulse(29,37,44,51),pulse(40,46,50,54)];
 if(mode){weights.fill(0);weights[mode-1]=mode===1?.28:1;}
 const chapters=['Latent architecture','Compression field','Memory vortices','Architectural bloom','Reassembly'];
 const kind=weights.indexOf(Math.max(...weights)),energy=Math.min(1,weights[0]+weights[1]+weights[2]+weights[3]+weights[4]),progress=t/54;
 const travel=.46*progress+.54*s(progress);
 return {weights,kind,name:chapters[kind],energy,travel,phase:progress,lens:-5*weights[2]+9*weights[3],drift:.035*Math.sin(t*.19)+.045*weights[3]*Math.sin(t*.31),roll:1.8*weights[3]*Math.sin(t*.21)};
}
