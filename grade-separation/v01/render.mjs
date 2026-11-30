import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve,extname} from 'node:path';
const require=createRequire(import.meta.url);
const puppeteer=require('../../.render-deps/node_modules/puppeteer');
const part=Number(process.argv[2]||0),parts=4,fps=24,total=90*fps,from=part*total/parts,to=(part+1)*total/parts;
if(!Number.isInteger(part)||part<0||part>=parts)throw Error('invalid render part');
const root=process.cwd(),out=resolve(root,'render-parts');await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{try{let p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(p.startsWith('/node_modules/'))p='/.render-deps'+p;let f=resolve(root,'.'+p);if(!f.startsWith(root+'/')){res.writeHead(403);res.end();return}if((await stat(f)).isDirectory())f=resolve(f,'index.html');const data=await readFile(f);res.writeHead(200,{'content-type':types[extname(f)]||'application/octet-stream','cache-control':'no-cache'});res.end(data)}catch{res.writeHead(404);res.end('not found')}});
server.listen(0,'127.0.0.1');await once(server,'listening');let browser,ff;
try{
 browser=await puppeteer.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage();await page.setViewport({width:1920,height:1080,deviceScaleFactor:1});page.on('pageerror',e=>console.error('Page error:',e));page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
 await page.goto('http://127.0.0.1:'+server.address().port+'/grade-separation/versions/v.01/?render=1',{waitUntil:'networkidle0',timeout:120000});
 await page.waitForFunction(()=>window.filmReady||window.filmError,{timeout:120000});
 const err=await page.evaluate(()=>window.filmError);if(err)throw Error(err);
 // Verify the scene draws at every selected sample before encoding.
 for(const t of [6,18,37,55,74,84])await page.evaluate(t=>window.renderFrame(t),t);
 ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','20','-maxrate','6M','-bufsize','12M','-pix_fmt','yuv420p','-threads','2','-movflags','+faststart',resolve(out,'part-'+part+'.mp4')],{stdio:['pipe','inherit','inherit']});
 let done=once(ff,'close');ff.stdin.on('error',e=>console.error('Encoder input:',e.message));
 for(let i=from;i<to;i++){
 await page.evaluate(t=>window.renderFrame(t),i/fps);
 const jpg=await page.screenshot({type:'jpeg',quality:96});
 if(!ff.stdin.write(jpg))await once(ff.stdin,'drain');
 if((i-from)%48===0)console.log('part',part,'frame',i-from,'/',to-from);
 }
 ff.stdin.end();const [code]=await done;if(code!==0)throw Error('FFmpeg exit '+code);
 if(part===0){await page.evaluate(()=>window.renderFrame(56));await page.screenshot({type:'jpeg',quality:95,path:resolve(out,'poster.jpg')});}
}finally{if(browser)await browser.close();server.close();if(ff&&!ff.killed&&ff.exitCode===null)ff.kill()}
