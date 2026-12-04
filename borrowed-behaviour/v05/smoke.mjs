import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 const response=await page.goto("http://127.0.0.1:8765/borrowed-behaviour/versions/v.05/",{waitUntil:"domcontentloaded"});
 assert.equal(response.status(),200);
 await page.locator("#status").waitFor({state:"hidden",timeout:120000});
 const probe=()=>page.evaluate(()=>{
  const c=document.querySelector("#film"),ctx=c.getContext("2d"),a=ctx.getImageData(0,0,c.width,c.height).data;
  let hash=2166136261,lit=0;
  for(let i=0;i<a.length;i+=32){hash=Math.imul(hash^a[i]^a[i+1]<<8^a[i+2]<<16,16777619);if(a[i]+a[i+1]+a[i+2]>100)lit++;}
  return {hash,lit,width:c.width,height:c.height};
 });
 const a=await probe();assert.ok(a.width>600&&a.height>300&&a.lit>1000,"Canvas is empty or dark");
 await page.waitForTimeout(2200);const b=await probe();assert.notEqual(a.hash,b.hash,"Image not moving");
 await page.locator("#compare").click();await page.waitForTimeout(700);
 assert.equal(await page.locator("#compare").textContent(),"Inherited behaviour");
 await page.locator("#compare").click();
 await page.locator("#play").click();await page.waitForTimeout(300);
 const c=await probe();await page.waitForTimeout(600);assert.equal(c.hash,(await probe()).hash,"Pause failed");
 await page.locator("#play").click();
 await page.waitForTimeout(300);
 await page.locator("#film").screenshot({path:"borrowed-behaviour/v05/_cache/browser-preview.png"});
 assert.deepEqual(errors,[]);console.log("Desktop photographic compositor smoke test passed",a,b);
 const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true});
 await mobile.goto("http://127.0.0.1:8765/borrowed-behaviour/versions/v.05/",{waitUntil:"domcontentloaded"});
 await mobile.locator("#status").waitFor({state:"hidden",timeout:120000});
 assert.ok(await mobile.locator("#film").evaluate(c=>c.width>300&&c.height>160));
 console.log("Mobile layout and asset loading passed (Chromium emulation, not physical iPhone)");
} finally {await browser.close();}
