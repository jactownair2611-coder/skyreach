// Skyreach Flight Simulator - main entry: world, player aircraft, cameras, input, HUD and game loop.
import * as THREE from 'three';
import { DEG, RAD, KT, FT, NM, clamp, lerp, smoothstep, wrap360, angDiff, headingVec, pad } from './core/math.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js?v=ai-focused-engine-audio-01';
import { AIRPORTS, CITIES, airportById, surfaceAt, heightAt, nearestAirport, MAP_HALF } from './world/geography.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { SkySystem } from './world/sky.js';
import { Vegetation } from './world/vegetation.js';
import { Cities } from './world/cities.js';
import { Airports } from './world/airports.js';
import { Weather } from './world/weather.js?v=atmospheric-turbulence-02';
import { AircraftVisual } from './aircraft/model.js?v=stable-flex-response-01';
import { TYPES, AIRLINES, liveriesFor } from './aircraft/types.js?v=restore-reference-winglets-02';
import { FlightModel, flapDetents } from './sim/flight.js';
import { Systems } from './sim/systems.js';
import { Autopilot } from './sim/autopilot.js';
import { bestRunwayEnd, ilsFor, freqsFor, FIXES } from './sim/nav.js?v=takeoff-performance-runway-selection-01';
import { syncVisual } from './sim/visualSync.js?v=turbulence-and-ground-flex-01';
import { CDU } from './cockpit/cdu.js';
import { Cockpit } from './cockpit/cockpit.js';
import { GroundOps } from './ground/ground.js?v=vehicle-waypoint-capture-01';
import { Traffic } from './ai/traffic.js?v=takeoff-thrust-rotation-fix-01';
import { ATC } from './atc/atc.js';
import { JoystickPanel } from './ui/joystickPanel.js';
import { QUALITY, detectTier, gpuName, DynamicResolution } from './core/quality.js';

// NOTE: truncated placeholder - will be replaced
console.error('INCOMPLETE main.js - restore failed');
