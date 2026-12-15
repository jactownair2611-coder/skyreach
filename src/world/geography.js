import { P0 } from './geography.part0.js';
import { P1 } from './geography.part1.js';
const code = P0 + P1;
const base = new URL('./', import.meta.url).href;
const fixed = code.replace(/(from\s+|import\s+)(['"])(\.\/?[^'"]+)\2/g, (m, pref, q, path) => {
  try { return pref + q + new URL(path, base).href + q; } catch (e) { return m; }
});
const mod = await import(URL.createObjectURL(new Blob([fixed], { type: 'text/javascript' })));
export const MAP_HALF = mod.MAP_HALF;
export const WORLD = mod.WORLD;
export const SOLARIA = mod.SOLARIA;
export const CITIES = mod.CITIES;
export const AIRPORT_SPECS = mod.AIRPORT_SPECS;
export const ISLANDS = mod.ISLANDS;
export const RIVERS = mod.RIVERS;
export const LAKES = mod.LAKES;
export const AIRPORTS = mod.AIRPORTS;
export const coastDist = mod.coastDist;
export const airportLocal = mod.airportLocal;
export const heightAt = mod.heightAt;
export const surfaceAt = mod.surfaceAt;
export const nearestCity = mod.nearestCity;
export const cityInfluence = mod.cityInfluence;
export const airportById = mod.airportById;
export const nearestAirport = mod.nearestAirport;
export const inAirportBounds = mod.inAirportBounds;
export const noiseA = mod.noiseA;
export const noiseB = mod.noiseB;
export const clamp = mod.clamp;
