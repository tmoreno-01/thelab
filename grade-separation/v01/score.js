// Original synthesized soundtrack. No samples, no reference audio.
export const RATE=32000,LENGTH=90;
const TAU=Math.PI*2,cl=x=>Math.max(0,Math.min(1,x)),fade=x=>{x=cl(x);return x*x*(3-2*x)},sin=Math.sin;
const roots=[43.65,43.65,51.91,38.89,46.25,41.20,43.65,34.65];
function noise(n){n=Math.imul(n^0x78ab219d,0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/2147483648-1}
export function sample(t,channel){
 if(t<0||t>=LENGTH)return 0;
 let beat=t*104/60,bar=Math.floor(beat/4),b=beat%1,root=roots[Math.floor(bar/2)%roots.length],phase=t*TAU,pan=channel?1:-1;
 const intro=fade(t/6),outro=fade((90-t)/5),drive=fade((t-8)/8)*(1-.8*fade((t-31)/4)*(1-fade((t-47)/5)))*(1-fade((t-81)/4));
 const bass=(sin(phase*root)+.20*sin(phase*root*2+.35*sin(phase*.11)))*(.085+.11*drive)*(.60+.40*Math.exp(-b*4));
 const ratios=[2,3,4.01,5.99],pad=ratios.reduce((sum,r,i)=>sum+sin(phase*root*r+1.9*sin(phase*(.07+i*.017)+pan*.40))*(.012+i*.002),0);
 const kick=.31*drive*Math.exp(-b*11)*sin(TAU*(52*b*60/104+7*(1-Math.exp(-b*12))));
 const ticks=beat*2,hh=ticks%1,idx=Math.floor(ticks),n=noise(Math.floor(t*RATE)+channel*127);
 const hat=.075*drive*Math.exp(-hh*37)*n*(idx%4===3?1:.52);
 const clap=(Math.floor(beat)%4===2?.065:0)*drive*Math.exp(-b*16)*(n*.75+sin(phase*182)*.25);
 let seq=(Math.floor(beat*2)%12),steps=[0,7,12,3,10,7,0,15,12,7,3,10],f=root*4*2**(steps[seq]/12),a=hh*60/208;
 const pluck=(sin(TAU*f*a+1.1*Math.exp(-a*25)*sin(TAU*f*2*a))+.19*sin(TAU*f*3*a))*Math.exp(-a*13)*(.028+.055*drive)*(1+pan*.18*sin(idx*1.8));
 let cues=0;for(const at of [0,14,32,49,68,83]){let d=t-at;if(d>=0&&d<3)cues+=.16*Math.exp(-d*2.3)*sin(TAU*(38*d+8*(1-Math.exp(-d*8))))+.045*Math.exp(-d*3)*n;if(d<0&&d>-1.4)cues+=.035*fade((d+1.4)/1.4)*n}
 const air=.016*n*(.4+.6*sin(t*.63+pan*.8)**2),w=.018*sin(TAU*(root*.5*t+1.9*sin(t*.24)));
 return Math.tanh((bass+pad+kick+hat+clap+pluck+cues+air+w)*intro*outro*1.2);
}
export function buffer(ctx){const count=RATE*LENGTH,b=ctx.createBuffer(2,count,RATE);for(let c=0;c<2;c++){const a=b.getChannelData(c);for(let i=0;i<count;i++)a[i]=sample(i/RATE,c)}return b}
