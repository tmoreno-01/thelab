// A source is a lead, never proof of gaze. All candidates still pass image and landmark checks.
export const COVERAGE_GOAL=8;
const left=['Profile portrait paintings of women, facing left','Portrait paintings of men facing left'];
const right=['Profile portrait paintings of women, facing right','Portrait paintings of men facing right'];
const up=['Women looking up in art','Men looking up in art','People looking up in art'];
const down=['Women looking down in art','Men looking down in art','People looking down in art'];
const front=['Portrait paintings of women','Portrait paintings of men','Self-portrait paintings'];
export function directionalSources(){
 const entries=new Map();
 function add(key,value,zones){
  const id=key+':'+value;
  if(!entries.has(id))entries.set(id,{[key]:value,depth:0,cont:{},zones:[]});
  const e=entries.get(id);e.zones=[...new Set([...e.zones,...zones])];
 }
 // Shorter searches also reach works whose titles omit the direction of gaze.
 for(const [row,terms] of [
  [0,['Saint Cecilia Guido Reni','Saint Sebastian Guido Reni','Mater Dolorosa Guido Reni','Saint Peter in tears El Greco','Saint Francis ecstasy painting','Assumption Virgin Murillo','Magdalene heavenward','eyes raised painting','upward gaze painting','head looking upwards painting','Santa Cecilia pintura','regard levé peinture','Saint John Evangelist Carlo Dolci','Saint Andrew Jusepe de Ribera','Saint Sebastian El Greco','Saint Francis Zurbaran','Saint Cecilia Domenichino','Magdalene in ecstasy painting']],
  [6,['woman reading letter painting','girl reading oil painting','woman sewing oil painting','woman knitting painting','lacemaker painting','woman writing letter painting','Virgin Annunciate painting','Virgin reading painting','Madonna prayer Sassoferrato','Mater Dolorosa Carlo Dolci','femme lisant peinture','jeune fille lisant peinture','Virgin Annunciation Antonello da Messina','Madonna reading Raphael','Saint Jerome reading painting','woman reading Jean Baptiste Greuze','girl reading Fragonard','Virgin Mary Carlo Crivelli','woman reading Vermeer','Saint Mary Magdalene reading painting']]
 ])for(const search of terms)add('search',search,[row,row+1,row+2]);
 for(const [phrase,zones] of [['Saint looking heavenward',[0,1,2]],['Saint in ecstasy',[0,1,2]],['Madonna downcast eyes',[6,7,8]],['Christ crown of thorns looking down',[6,7,8]],['Penitent Magdalene looking up',[0,1,2]],['Guido Reni saint looking up',[0,1,2]],['Murillo saint looking up',[0,1,2]],['Carlo Dolci Madonna looking down',[6,7,8]],['El Greco saint looking up',[0,1,2]]])add('search',phrase+' painting',zones);
 for(const [cats,zones] of [[left,[0,3,6]],[right,[2,5,8]],[up,[0,1,2]],[down,[6,7,8]],[front,[4]]]){
  for(const cat of cats)add('cat',cat,zones);
 }
 for(let i=0;i<9;i++){
  const x=i%3-1,y=Math.floor(i/3)-1;
  const vertical=y===-1?'looking up':y===1?'looking down':'';
  const lateral=x===-1?'left':x===1?'right':'';
  const phrases=x&&y?[vertical+' '+lateral,vertical+' facing '+lateral]
    :x?['looking '+lateral,'facing '+lateral]
    :y?[vertical,y===-1?'upturned face':'downcast eyes']
    :['looking at viewer','direct gaze','front facing'];
  for(const phrase of phrases){
   add('search','portrait painting '+phrase,[i]);
   add('search','oil painting '+phrase,[i]);
  }
 }
 return [...entries.values()];
}
// Prioritise empty cells, then low coverage. One broad page in every eight
// retains discovery/diversity and prevents misleading category labels monopolising collection.
export function selectSource(queue,counts,turn,random=Math.random){
 if(!queue.length)return null;
 const broad=turn%8===7;
 const deficit=counts.map(n=>n===0?4:Math.max(0,(COVERAGE_GOAL-n)/COVERAGE_GOAL));
 let best=-Infinity,index=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i],zones=s.zones||[];
  const relevance=zones.length?Math.max(...zones.map(z=>deficit[z])):0;
  const vertical=zones.length&&zones.every(z=>z<3||z>5);
  const upper=deficit.slice(0,3).reduce((a,b)=>a+b,0),lower=deficit.slice(6,9).reduce((a,b)=>a+b,0);
  const preferredRow=upper===lower?(turn%2===0?0:6):upper>lower?0:6;
  const bonus=!broad&&vertical&&relevance>0?(zones.some(z=>z>=preferredRow&&z<preferredRow+3)?1.7:.85):0;
  const breadth=zones.length?zones.reduce((a,z)=>a+deficit[z],0)/zones.length:0;
  const score=bonus+(!broad?breadth*.6:0)+(broad?(!zones.length?4:0):relevance*3)+(zones.length?0:.15)-(s.pages||0)*1.5+random()*.7;
  if(score>best){best=score;index=i}
 }
 return queue.splice(index,1)[0];
}
