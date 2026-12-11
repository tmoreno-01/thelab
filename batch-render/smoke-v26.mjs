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
 const result=await page.evaluate(()=>{const state=window.structuralDriftState;const canvas=document.querySelector('#stage canvas');const gl=canvas?.getContext('webgl2');return {ready:state?.ready,error:state?.error,gaussians:state?.count,frames:state?.frames,canvas:canvas?{width:canvas.width,height:canvas.height}:null,webgl:gl?.getParameter(gl.VERSION),glError:gl?.getError(),layerControls:['fieldFill','sweepStrength','excavationDepth','anchorPresence','materialVariance','colourSeparation'].every(id=>!!document.getElementById(id))};});
 if(result.error)throw Error(result.error);
 if(!result.ready||!result.gaussians||!result.frames)throw Error('Synthetic source did not render');
 if(!result.canvas?.width||!result.canvas?.height||!result.webgl)throw Error('WebGL2 canvas was not created');
 if(result.glError!==0)throw Error('WebGL error '+result.glError);
 if(!result.layerControls)throw Error('A v26 layer control is missing');
 if(errors.length)throw Error(errors.join('; '));
 await fs.writeFile('v26-smoke.json',JSON.stringify(result,null,2));
 console.log(JSON.stringify(result));
} finally {await browser.close();}
