// Flat-plane wrapper over the full world database.
// Continent positions/spacing stay the same; spherical metrics are disabled.
import * as Base from 'https://cdn.jsdelivr.net/gh/jactownair2611-coder/skyreach@91b079c46c/src/world/geography.js';

export const EARTH_RADIUS = Base.EARTH_RADIUS;
export const MAP_HALF = Base.MAP_HALF;
export const WORLD = Base.WORLD;
export const SOLARIA = Base.SOLARIA;
export const CONTINENTS = Base.CONTINENTS;
export const CITIES = Base.CITIES;
export const AIRPORT_SPECS = Base.AIRPORT_SPECS;
export const ISLANDS = Base.ISLANDS;
export const RIVERS = Base.RIVERS;
export const LAKES = Base.LAKES;
export const AIRPORTS = Base.AIRPORTS;

export const worldPoint = Base.worldPoint;
export const worldToLatLon = Base.worldToLatLon;
export const wrapWorldX = Base.wrapWorldX;
export const heightAt = Base.heightAt;
export const surfaceAt = Base.surfaceAt;
export const coastDist = Base.coastDist;
export const airportLocal = Base.airportLocal;
export const airportById = Base.airportById;
export const nearestAirport = Base.nearestAirport;
export const nearestCity = Base.nearestCity;
export const cityInfluence = Base.cityInfluence;
export const inAirportBounds = Base.inAirportBounds;
export const noiseA = Base.noiseA;
export const noiseB = Base.noiseB;
export const clamp = Base.clamp;

// ---- Flat plane navigation (preserve Euclidean continent distances) ----
export function greatCircleDistance(a, b) {
  const dx = Base.wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  return Math.hypot(dx, dz);
}

export function navigationDistance(a, b, localLimit = 85000) {
  return greatCircleDistance(a, b);
}

export function navigationBearing(a, b, localLimit = 85000) {
  const dx = Base.wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0));
  const dz = (Number(b.z) || 0) - (Number(a.z) || 0);
  return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
}

export function greatCircleDestinationPoint(origin, bearingDeg, distanceM) {
  const bearing = (Number(bearingDeg) || 0) * Math.PI / 180;
  const d = Math.max(0, Number(distanceM) || 0);
  return {
    x: Base.wrapWorldX((Number(origin.x) || 0) + Math.sin(bearing) * d),
    z: (Number(origin.z) || 0) - Math.cos(bearing) * d,
  };
}

export function greatCircleInitialBearing(a, b) {
  return navigationBearing(a, b);
}

export function greatCircleInterpolate(a, b, t) {
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  return {
    x: Base.wrapWorldX((Number(a.x) || 0) + Base.wrapWorldX((Number(b.x) || 0) - (Number(a.x) || 0)) * u),
    z: (Number(a.z) || 0) + ((Number(b.z) || 0) - (Number(a.z) || 0)) * u,
  };
}

export function greatCircleWaypoints(a, b, spacing = 650 * 1852) {
  const distance = greatCircleDistance(a, b);
  const step = Math.max(50000, Number(spacing) || 50000);
  const count = Math.max(1, Math.ceil(distance / step));
  const points = [];
  for (let i = 1; i < count; i++) points.push(greatCircleInterpolate(a, b, i / count));
  return points;
}

export function mapEastScaleAt(x, z) {
  return 1; // uniform scale on the flat plane
}

// Pass-through any extra exports the base module may add later
export const greatCircleDistance_BASE = Base.greatCircleDistance;
