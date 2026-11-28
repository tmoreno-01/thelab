import {Liquid} from "./liquid-003.js";
let sim=null,paused=false,timer=null;
onmessage=e=>{const m=e.data;if(m.type==="init"){sim=new Liquid(m.terrain);paused=false;send();}else if(m.type==="force"&&sim)sim.force=m.value;else if(m.type==="pause")paused=m.value;else if(m.type==="step"&&sim){if(!paused){sim.step();send();}else postMessage({type:"paused"});}};
function send(){const a=sim.snapshot();postMessage({type:"frame",...a},[a.data.buffer,a.spray.buffer]);}