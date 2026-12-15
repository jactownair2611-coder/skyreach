import { C0a } from './model.b64.0a.js';
import { C0b } from './model.b64.0b.js';
import { C1a } from './model.b64.1a.js';
import { C1b } from './model.b64.1b.js';
import { C2a } from './model.b64.2a.js';
import { C2b } from './model.b64.2b.js';
import { C3a } from './model.b64.3a.js';
import { C3b } from './model.b64.3b.js';
import { C4a } from './model.b64.4a.js';
import { C4b } from './model.b64.4b.js';
const C0 = C0a + C0b;
const C1 = C1a + C1b;
const C2 = C2a + C2b;
const C3 = C3a + C3b;
const C4 = C4a + C4b;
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
