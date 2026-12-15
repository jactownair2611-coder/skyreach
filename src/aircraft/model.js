import { C0 } from './model.b64.0.js';
import { C1 } from './model.b64.1.js';
import { C2 } from './model.b64.2.js';
import { C3 } from './model.b64.3.js';
import { C4 } from './model.b64.4.js';
const b64 = (C0+C1+C2+C3+C4).replace(/\s+/g,'');
function decode(){const bin=atob(b64);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u;}
async function load(){
  const bytes=decode();
  if (typeof DecompressionStream==='undefined') throw new Error('No DecompressionStream');
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  let code=await new Response(stream).text();
  const base=new URL('./', import.meta.url).href;
  code=code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g,(m,pref,q,path)=>{try{return pref+q+new URL(path,base).href+q;}catch(e){return m;}});
  return import(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));
}
const mod=await load();
export const AircraftVisual = mod.AircraftVisual;
export const fuselageProfile = mod.fuselageProfile;
export const engineCount = mod.engineCount;
export const TYPES = mod.TYPES;
export const AIRLINES = mod.AIRLINES;
