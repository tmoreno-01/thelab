// The Tasks CPU delegate still needs a WebGL texture for input. Use a separate
// pixel-based backend when a browser cannot upload that texture.
export async function softwareDetector(mode){
 const base='https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.5/';
 const {Human}=await import(base+'dist/human.esm.js');
 const figure=mode==='figure';
 const h=new Human({backend:'wasm',modelBasePath:base+'models/',cacheSensitivity:0,
   filter:{enabled:false},gesture:{enabled:false},hand:{enabled:false},
   body:{enabled:figure},face:{enabled:!figure,detector:{maxDetected:mode==='group'?8:2,skipFrames:0,skipTime:0},
   mesh:{enabled:true},iris:{enabled:true},description:{enabled:false},emotion:{enabled:false}}});
 await h.load();
 return {async detect(canvas){
   const w=canvas.width,height=canvas.height;
   const result=await h.detect(canvas);
   if(result.error)throw Error(result.error);
   if(figure){
    const map={nose:0,leftShoulder:11,rightShoulder:12,leftElbow:13,rightElbow:14,leftWrist:15,rightWrist:16,leftHip:23,rightHip:24,leftKnee:25,rightKnee:26,leftAnkle:27,rightAnkle:28};
    return {landmarks:result.body.map(b=>{
     const pts=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
     for(const k of b.keypoints)if(map[k.part]!==undefined)pts[map[k.part]]={x:k.position[0]/w,y:k.position[1]/height,visibility:k.score};
     return pts;
    })};
   }
   return {faceLandmarks:result.face.filter(f=>f.mesh?.length>=468).map(f=>{
    const p=f.mesh.map(([x,y])=>({x:x/w,y:y/height}));
    if(p.length>=478&&p[468].x>p[473].x)p.splice(468,10,...p.slice(473,478),...p.slice(468,473));
    return p;
   })};
 }};
}
