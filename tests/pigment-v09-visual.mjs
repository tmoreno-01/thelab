import { chromium } from 'playwright';
import { mkdir, stat } from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
await mkdir('/tmp/pigment-preview',{recursive:true});
try{
  for(const version of ['v.06','v.09']){
    const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:8765/pigment-weather/versions/'+version+'/',{waitUntil:'domcontentloaded'});
    await page.locator('#file').setInputFiles('/tmp/woodland.mp4');
    await page.locator('#res').selectOption('1280');
    if(version==='v.06'){
      const values={abstract:57,scale:91,density:131,memory:62,motion:74,contour:77,regions:72,micro:139,grain:98,relief:0,masses:48,accents:58,colour:128,shadow:3,exposure:99,warmth:0,grade:'natural',speed:111,zoom:100,panx:0,pany:0,underlay:true,underOpacity:71,paintOpacity:100,reveal:88,softness:0,underGrade:9};
      await page.evaluate(values=>{for(const [id,value] of Object.entries(values)){const e=document.getElementById(id);if(e.type==='checkbox')e.checked=value;else e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));}},values);
    }
    await page.waitForFunction(()=>document.getElementById('overlay').hidden&&document.getElementById('status').textContent.includes('living marks'),{},{timeout:90000});
    await page.evaluate(()=>document.getElementById('source').pause());
    await page.evaluate(async()=>{const v=document.getElementById('source');const pos=Math.min(2,v.duration*.3);await new Promise((resolve,reject)=>{v.addEventListener('seeked',resolve,{once:true});v.currentTime=pos;setTimeout(resolve,5000);});});
    await page.waitForTimeout(1100);
    const first=await page.evaluate(()=>{const c=document.getElementById('art');const g=c.getContext('webgl2');const a=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,a);let min=255,max=0,sum=0;for(let i=0;i<a.length;i+=4){const y=(a[i]+a[i+1]+a[i+2])/3;min=Math.min(min,y);max=Math.max(max,y);sum+=y;}return {min,max,mean:sum/(a.length/4),glError:g.getError(),status:document.getElementById('status').textContent};});
    console.log(version+' frame stats '+JSON.stringify(first));assert.equal(first.glError,0);assert(first.max-first.min>20&&first.mean>3,'black or flat frame');
    await page.locator('#stage').screenshot({path:'/tmp/pigment-preview/'+version+'-woodland.png'});
    console.log('PREVIEW_'+version+' '+await page.evaluate(()=>{const a=document.getElementById('art'),c=document.createElement('canvas');c.width=640;c.height=360;c.getContext('2d').drawImage(a,0,0,640,360);return c.toDataURL('image/jpeg',.82);}));
    await page.evaluate(async()=>{const v=document.getElementById('source');await v.play();});
    await page.waitForTimeout(2000);
    await page.evaluate(()=>document.getElementById('source').pause());
    await page.locator('#stage').screenshot({path:'/tmp/pigment-preview/'+version+'-later.png'});
    if(version==='v.09'){
      await page.locator('#preset').selectOption('botanical');
      await page.waitForTimeout(1200);
      await page.locator('#stage').screenshot({path:'/tmp/pigment-preview/v.09-nocturne.png'});
    }
    assert.equal(errors.length,0,errors.join('; '));await page.close();
  }
}finally{await browser.close();}
