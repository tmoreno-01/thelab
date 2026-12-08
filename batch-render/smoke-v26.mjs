import {chromium} from 'playwright';
import fs from 'node:fs/promises';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:8765/structural-drift/v26/',{waitUntil:'load'});
 await page.locator('#demo').click();
 await page.waitForFunction(()=>window.structuralDriftState?.ready||window.structuralDriftState?.error,null,{timeout:120000});
 await page.waitForFunction(()=>window.structuralDriftState?.frames>0,null,{timeout:30000});
 const state=await page.evaluate(()=>window.structuralDriftState);
 if(state.error)throw Error(state.error);
 if(!state.ready||!state.count)throw Error('Synthetic source did not load');
 const controls=await page.evaluate(()=>['fieldFill','sweepStrength','excavationDepth','anchorPresence','materialVariance','colourSeparation'].every(id=>!!document.getElementById(id)));
 if(!controls)throw Error('A v26 layer control is missing');
 await page.screenshot({path:'v26-smoke.png'});
 if(errors.length)throw Error(errors.join('; '));
 const stat=await fs.stat('v26-smoke.png');if(stat.size<15000)throw Error('Rendered screenshot unexpectedly small');
 console.log(JSON.stringify({ready:state.ready,gaussians:state.count,frames:state.frames,layerControls:controls,screenshotBytes:stat.size}));
} finally {await browser.close();}
