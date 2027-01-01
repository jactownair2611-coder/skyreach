// Detailed procedural aircraft model builder.
// Local frame: +X = nose, +Y = up, +Z = right wing. Origin at CG on fuselage centerline. Ground at y = -gearH.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TYPES, AIRLINES } from './types.js';
import { buildF22 } from './f22.js?v=f22-lofted-airframe-01';
import { fuselageTexture, tailTexture, wingTexture, spinnerTexture, engineCowlTexture, wingletTexture } from './livery.js';
import { loftBand, latheX, tireGeometry, geomBetween, fixOrientation, naca, camberLine, sectionPoint, stationFrame } from './geom.js?v=wingtips-original-01';
import { makeGlowPointsMaterial } from '../world/cities.js';
import { createGroundPoolMesh } from '../world/lightPools.js';
import { heightAt } from '../world/geography.js';
import { DEG, clamp, smoothstep, lerp } from '../core/math.js';