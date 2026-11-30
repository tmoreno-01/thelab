import {writeFileSync,mkdirSync} from 'node:fs';
import {RATE,LENGTH,sample} from './score.js';
const n=RATE*LENGTH,b=Buffer.alloc(44+n*4);
b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(RATE,24);b.writeUInt32LE(RATE*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*4,40);
for(let i=0;i<n;i++)for(let c=0;c<2;c++)b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,sample(i/RATE,c)))),44+i*4+c*2);
mkdirSync('render-parts',{recursive:true});writeFileSync('render-parts/score.wav',b);
