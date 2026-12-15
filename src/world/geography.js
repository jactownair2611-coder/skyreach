import { C0 } from './geography.b64.0.js';
import { C1 } from './geography.b64.1.js';
import { C2 } from './geography.b64.2.js';
const b64 = (C0+C1+C2).replace(/\s+/g,'');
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
export const MAP_HALF=mod.MAP_HALF;
export const WORLD=mod.WORLD;
export const SOLARIA=mod.SOLARIA;
export const CITIES=mod.CITIES;
export const AIRPORT_SPECS=mod.AIRPORT_SPECS;
export const ISLANDS=mod.ISLANDS;
export const RIVERS=mod.RIVERS;
export const LAKES=mod.LAKES;
export const AIRPORTS=mod.AIRPORTS;
export const coastDist=mod.coastDist;
export const airportLocal=mod.airportLocal;
export const heightAt=mod.heightAt;
export const surfaceAt=mod.surfaceAt;
export const nearestCity=mod.nearestCity;
export const cityInfluence=mod.cityInfluence;
export const airportById=mod.airportById;
export const nearestAirport=mod.nearestAirport;
export const inAirportBounds=mod.inAirportBounds;
export const noiseA=mod.noiseA;
export const noiseB=mod.noiseB;
export const clamp=mod.clamp;
