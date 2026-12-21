// Aircraft type definitions with real-world dimensions and performance.
// Units: meters, kg, Newtons. Stations `s` are measured from the nose tip aft.
// Door `a` = angle from top of fuselage in degrees (90 = equator), side L/R.

const paxDoor = (name, side, s, w = 0.82, h = 1.85, a = 82) => ({ name, side, s, w, h, a, kind: 'pax' });
const cargoDoor = (name, s, w = 1.8, h = 1.25, a = 138) => ({ name, side: 'R', s, w, h, a, kind: 'cargo' });
const mainDeck = (name, s, w = 3.6, h = 2.6, a = 70, side = 'L') => ({ name, side, s, w, h, a, kind: 'maindeck' });

export const TYPES = {
  A20N: {
    name: 'Airbus A320neo', maker: 'Airbus', icao: 'A20N', cat: 'narrow', cockpit: 'airbus',
    L: 37.57, span: 35.8, D: 3.95, H: 4.14, height: 11.76, wingArea: 122.6, sweep: 25, dihedral: 5.1,
    rootChord: 6.1, kinkChord: 3.9, tipChord: 1.5, kink: 0.36, wingS: 0.37, wingZ: -0.55, tc: [0.15, 0.11],
    wingtip: 'sharklet', wingtipH: 2.43,
    nose: { len: 1.55, droop: 0.22, style: 'airbus' }, tail: { len: 2.9, up: 0.62 },
    engines: { n: 2, type: 'turbofan', model: 'LEAP-1A', fan: 1.98, nacD: 2.36, nacL: 4.1, pos: [0.33], drop: 1.15, fwd: 1.9, blades: 18, chevrons: false, color: 'livery' },
    htail: { span: 12.45, root: 3.6, tip: 1.3, sweep: 29, dihedral: 6, s: 0.86, z: 0.25 },
    vtail: { h: 5.87, root: 5.6, tip: 2.0, sweep: 34, s: 0.79 },
    gear: { type: 'twin', track: 7.6, wb: 12.64, gearH: 3.7, noseS: 5.1, mainWheels: 2, wheelD: 1.14 },
    doors: [paxDoor('L1', 'L', 4.8), paxDoor('R1', 'R', 4.8), paxDoor('L2', 'L', 30.9), paxDoor('R2', 'R', 30.9), cargoDoor('FWD', 9.8), cargoDoor('AFT', 25.3), { name: 'BULK', side: 'R', s: 28.3, w: 0.95, h: 0.95, a: 140, kind: 'cargo' }],
    windows: { s0: 6.2, s1: 30.0, pitch: 0.533, skip: [[14.6, 15.8]] },
    mass: { empty: 44300, mtow: 79000, fuel: 18700 }, thrust: 120000, vr: 140, vref: 135, ceiling: 39800, vmo: 350, mmo: 0.82,
    cg: 0.4, lnav: true, vnav: true, apuBay: true,
  },
  A21N: {
    name: 'Airbus A321neo', maker: 'Airbus', icao: 'A21N', cat: 'narrow', cockpit: 'airbus', base: 'A20N',
    L: 44.51, span: 35.8, wingS: 0.36,
    gear: { type: 'twin', track: 7.6, wb: 16.9, gearH: 3.75, noseS: 5.1, mainWheels: 2, wheelD: 1.22 },
    doors: [paxDoor('L1', 'L', 4.8), paxDoor('R1', 'R', 4.8), paxDoor('L2', 'L', 13.0), paxDoor('L4', 'L', 38.1), paxDoor('R4', 'R', 38.1), cargoDoor('FWD', 10.5), cargoDoor('AFT', 31.8)],
    windows: { s0: 6.2, s1: 37.2, pitch: 0.533, skip: [[12.4, 13.6], [20.0, 21.0]] },
    mass: { empty: 50100, mtow: 97000, fuel: 26000 }, thrust: 147000, vr: 150, vref: 140,
  },
  A333: {
    name: 'Airbus A330-300', maker: 'Airbus', icao: 'A333', cat: 'wide', cockpit: 'airbus',
    L: 63.66, span: 60.3, D: 5.64, H: 5.64, height: 16.79, wingArea: 361.6, sweep: 30, dihedral: 5.4,
    rootChord: 10.6, kinkChord: 6.8, tipChord: 2.0, kink: 0.32, wingS: 0.38, wingZ: -0.6, tc: [0.15, 0.105],
    wingtip: 'a330', wingtipH: 1.2,
    nose: { len: 1.55, droop: 0.2, style: 'airbus' }, tail: { len: 2.9, up: 0.6 },
    engines: { n: 2, type: 'turbofan', model: 'Trent 772', fan: 2.47, nacD: 2.95, nacL: 5.6, pos: [0.33], drop: 1.4, fwd: 2.6, blades: 26, chevrons: false, color: 'livery' },
    htail: { span: 19.4, root: 5.9, tip: 2.0, sweep: 30, dihedral: 6, s: 0.87, z: 0.25 },
    vtail: { h: 8.6, root: 8.8, tip: 3.2, sweep: 40, s: 0.8 },
    gear: { type: 'bogie4', track: 10.68, wb: 25.4, gearH: 5.3, noseS: 7.3, mainWheels: 4, wheelD: 1.37 },
    doors: [paxDoor('L1', 'L', 6.7, 1.07, 1.93), paxDoor('R1', 'R', 6.7, 1.07, 1.93), paxDoor('L2', 'L', 15.5, 1.07, 1.93), paxDoor('R2', 'R', 15.5, 1.07, 1.93), paxDoor('L4', 'L', 53.4, 1.07, 1.93), paxDoor('R4', 'R', 53.4, 1.07, 1.93), cargoDoor('FWD', 13.0, 2.7, 1.7), cargoDoor('AFT', 44.0, 2.7, 1.7)],
    windows: { s0: 8.0, s1: 54.5, pitch: 0.533, skip: [[14.7, 16.4], [32.0, 33.2], [52.6, 54.3]] },
    mass: { empty: 124500, mtow: 242000, fuel: 110000 }, thrust: 316000, vr: 150, vref: 140, ceiling: 41100, vmo: 330, mmo: 0.86,
    cg: 0.42, lnav: true, vnav: true,
  },
  A359: {
    name: 'Airbus A350-900', maker: 'Airbus', icao: 'A359', cat: 'wide', cockpit: 'airbus',
    L: 66.8, span: 64.75, D: 5.96, H: 6.09, height: 17.05, wingArea: 442, sweep: 31.9, dihedral: 5.5,
    rootChord: 12.0, kinkChord: 7.6, tipChord: 1.9, kink: 0.32, wingS: 0.37, wingZ: -0.6, tc: [0.145, 0.1],
    wingtip: 'a350', wingtipH: 4.4,
    nose: { len: 1.6, droop: 0.24, style: 'a350' }, tail: { len: 2.9, up: 0.62 },
    engines: { n: 2, type: 'turbofan', model: 'Trent XWB-84', fan: 3.0, nacD: 3.4, nacL: 6.2, pos: [0.32], drop: 1.6, fwd: 3.0, blades: 22, chevrons: false, color: 'livery' },
    htail: { span: 18.9, root: 6.2, tip: 2.1, sweep: 33, dihedral: 6, s: 0.87, z: 0.28 },
    vtail: { h: 9.2, root: 9.2, tip: 3.3, sweep: 42, s: 0.8 },
    gear: { type: 'bogie4', track: 10.6, wb: 28.7, gearH: 5.7, noseS: 7.5, mainWheels: 4, wheelD: 1.37 },
    doors: [paxDoor('L1', 'L', 7.0, 1.07, 1.93), paxDoor('R1', 'R', 7.0, 1.07, 1.93), paxDoor('L2', 'L', 17.0, 1.07, 1.93), paxDoor('R2', 'R', 17.0, 1.07, 1.93), paxDoor('L4', 'L', 56.5, 1.07, 1.93), paxDoor('R4', 'R', 56.5, 1.07, 1.93), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 47.0, 2.7, 1.7)],
    windows: { s0: 8.4, s1: 57.5, pitch: 0.58, skip: [[16.2, 17.9], [34.0, 35.3], [55.6, 57.4]] },
    mass: { empty: 142400, mtow: 283000, fuel: 110000 }, thrust: 374000, vr: 150, vref: 140, ceiling: 43100, vmo: 340, mmo: 0.89,
    cg: 0.42, lnav: true, vnav: true,
  },
  B738: {
    name: 'Boeing 737-800', maker: 'Boeing', icao: 'B738', cat: 'narrow', cockpit: 'boeing',
    L: 39.47, span: 35.79, D: 3.76, H: 4.01, height: 12.5, wingArea: 124.6, sweep: 25, dihedral: 6,
    rootChord: 6.0, kinkChord: 3.8, tipChord: 1.25, kink: 0.36, wingS: 0.37, wingZ: -0.52, tc: [0.15, 0.11],
    wingtip: 'blended', wingtipH: 2.44,
    nose: { len: 1.75, droop: 0.28, style: 'boeing737' }, tail: { len: 3.3, up: 0.55 },
    engines: { n: 2, type: 'turbofan', model: 'CFM56-7B26', fan: 1.55, nacD: 2.0, nacL: 3.75, pos: [0.33], drop: 0.95, fwd: 2.2, blades: 24, chevrons: false, flatBottom: true, color: 'livery' },
    htail: { span: 14.35, root: 3.8, tip: 1.3, sweep: 30, dihedral: 7, s: 0.865, z: 0.18 },
    vtail: { h: 6.2, root: 6.2, tip: 1.6, sweep: 35, s: 0.78, dorsal: true },
    gear: { type: 'twin', track: 5.72, wb: 15.6, gearH: 3.15, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    doors: [paxDoor('L1', 'L', 4.3, 0.86, 1.83), paxDoor('R1', 'R', 4.3, 0.76, 1.65), paxDoor('L2', 'L', 33.7, 0.76, 1.83), paxDoor('R2', 'R', 33.7, 0.76, 1.65), cargoDoor('FWD', 9.5, 1.3, 1.22), cargoDoor('AFT', 27.0, 1.22, 1.22)],
    windows: { s0: 5.8, s1: 32.4, pitch: 0.508, skip: [[16.6, 17.8]] },
    mass: { empty: 41400, mtow: 79000, fuel: 20800 }, thrust: 121000, vr: 145, vref: 142, ceiling: 41000, vmo: 340, mmo: 0.82,
    cg: 0.41, lnav: true, vnav: true,
  },
  B38M: {
    name: 'Boeing 737 MAX 8', maker: 'Boeing', icao: 'B38M', cat: 'narrow', cockpit: 'boeing', base: 'B738',
    span: 35.9, L: 39.52, wingtip: 'scimitar', wingtipH: 2.45,
    engines: { n: 2, type: 'turbofan', model: 'LEAP-1B28', fan: 1.76, nacD: 2.16, nacL: 4.0, pos: [0.33], drop: 0.85, fwd: 2.5, blades: 18, chevrons: true, color: 'livery' },
    tail: { len: 3.4, up: 0.55, tailcone: 'max' },
    gear: { type: 'twin', track: 5.72, wb: 15.6, gearH: 3.35, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    thrust: 130000,
  },
  B77W: {
    name: 'Boeing 777-300ER', maker: 'Boeing', icao: 'B77W', cat: 'wide', cockpit: 'boeing',
    L: 73.86, span: 64.8, D: 6.2, H: 6.2, height: 18.5, wingArea: 436.8, sweep: 31.6, dihedral: 6,
    rootChord: 12.8, kinkChord: 8.2, tipChord: 2.1, kink: 0.31, wingS: 0.39, wingZ: -0.58, tc: [0.145, 0.1],
    wingtip: 'raked', wingtipH: 0,
    nose: { len: 1.5, droop: 0.2, style: 'boeing777' }, tail: { len: 3.0, up: 0.52, blade: true },
    engines: { n: 2, type: 'turbofan', model: 'GE90-115B', fan: 3.25, nacD: 3.9, nacL: 7.3, pos: [0.31], drop: 1.7, fwd: 3.4, blades: 22, chevrons: false, color: 'livery' },
    htail: { span: 21.5, root: 6.8, tip: 2.3, sweep: 34, dihedral: 7, s: 0.88, z: 0.22 },
    vtail: { h: 9.25, root: 10.2, tip: 3.5, sweep: 42, s: 0.8 },
    gear: { type: 'bogie6', track: 10.97, wb: 31.2, gearH: 5.5, noseS: 8.0, mainWheels: 6, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 7.3, 1.07, 1.88), paxDoor('R1', 'R', 7.3, 1.07, 1.88), paxDoor('L2', 'L', 18.8, 1.07, 1.88), paxDoor('R2', 'R', 18.8, 1.07, 1.88), paxDoor('L3', 'L', 35.5, 1.07, 1.88), paxDoor('L5', 'L', 63.5, 1.07, 1.88), paxDoor('R5', 'R', 63.5, 1.07, 1.88), cargoDoor('FWD', 15.0, 2.7, 1.7), cargoDoor('AFT', 50.0, 2.7, 1.7)],
    windows: { s0: 8.6, s1: 66.0, pitch: 0.533, skip: [[18.0, 19.7], [34.7, 36.4], [49.0, 50.6], [62.6, 64.4]] },
    mass: { empty: 167800, mtow: 351500, fuel: 145500 }, thrust: 513000, vr: 165, vref: 150, ceiling: 43100, vmo: 330, mmo: 0.87,
    cg: 0.43, lnav: true, vnav: true,
  },
  B77F: {
    name: 'Boeing 777F', maker: 'Boeing', icao: 'B77L', cat: 'wide', cockpit: 'boeing', base: 'B77W', cargo: true,
    L: 63.73,
    gear: { type: 'bogie6', track: 10.97, wb: 25.9, gearH: 5.5, noseS: 8.0, mainWheels: 6, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 7.3, 1.07, 1.88), mainDeck('MDC', 55.0, 3.7, 3.05, 60), cargoDoor('FWD', 15.0, 2.7, 1.7), cargoDoor('AFT', 44.0, 2.7, 1.7)],
    windows: { s0: 8.6, s1: 9.6, pitch: 0.533, skip: [] },
    mass: { empty: 144400, mtow: 347800, fuel: 145500 },
  },
  B789: {
    name: 'Boeing 787-9 Dreamliner', maker: 'Boeing', icao: 'B789', cat: 'wide', cockpit: 'boeing',
    L: 62.81, span: 60.12, D: 5.77, H: 5.97, height: 17.02, wingArea: 360, sweep: 32.2, dihedral: 6.5,
    rootChord: 11.4, kinkChord: 7.0, tipChord: 1.7, kink: 0.31, wingS: 0.39, wingZ: -0.58, tc: [0.14, 0.095],
    wingtip: 'raked787', wingtipH: 0, wingFlex: 1.6,
    nose: { len: 1.75, droop: 0.32, style: 'boeing787' }, tail: { len: 3.0, up: 0.55, blade: true },
    engines: { n: 2, type: 'turbofan', model: 'GEnx-1B74', fan: 2.82, nacD: 3.25, nacL: 6.4, pos: [0.33], drop: 1.45, fwd: 3.2, blades: 18, chevrons: true, color: 'livery' },
    htail: { span: 19.0, root: 6.2, tip: 2.0, sweep: 34, dihedral: 7, s: 0.88, z: 0.22 },
    vtail: { h: 8.9, root: 9.5, tip: 3.2, sweep: 42, s: 0.8 },
    gear: { type: 'bogie4', track: 9.8, wb: 25.9, gearH: 5.35, noseS: 7.0, mainWheels: 4, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 6.9, 1.07, 1.88), paxDoor('R1', 'R', 6.9, 1.07, 1.88), paxDoor('L2', 'L', 17.4, 1.07, 1.88), paxDoor('R2', 'R', 17.4, 1.07, 1.88), paxDoor('L4', 'L', 52.5, 1.07, 1.88), paxDoor('R4', 'R', 52.5, 1.07, 1.88), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 44.0, 2.7, 1.7)],
    windows: { s0: 8.3, s1: 55.0, pitch: 0.62, skip: [[16.5, 18.3], [33.0, 34.4], [51.6, 53.5]], big: true },
    mass: { empty: 128800, mtow: 254000, fuel: 101000 }, thrust: 320000, vr: 155, vref: 145, ceiling: 43000, vmo: 340, mmo: 0.9,
    cg: 0.43, lnav: true, vnav: true,
  },
  B748F: {
    name: 'Boeing 747-8F', maker: 'Boeing', icao: 'B748', cat: 'jumbo', cockpit: 'boeing', cargo: true,
    L: 76.25, span: 68.4, D: 6.5, H: 7.0, height: 19.35, wingArea: 554, sweep: 37.5, dihedral: 7,
    rootChord: 14.8, kinkChord: 9.0, tipChord: 2.4, kink: 0.32, wingS: 0.33, wingZ: -0.5, tc: [0.135, 0.09],
    wingtip: 'raked', wingtipH: 0,
    nose: { len: 1.5, droop: 0.2, style: 'boeing747', hump: { s1: 31, h: 2.2 } }, tail: { len: 2.8, up: 0.55, blade: true },
    engines: { n: 4, type: 'turbofan', model: 'GEnx-2B67', fan: 2.66, nacD: 3.1, nacL: 6.0, pos: [0.38, 0.66], drop: 1.6, fwd: 3.3, blades: 18, chevrons: true, color: 'livery' },
    htail: { span: 22.2, root: 7.6, tip: 2.6, sweep: 37, dihedral: 7, s: 0.88, z: 0.15 },
    vtail: { h: 10.0, root: 11.5, tip: 3.8, sweep: 45, s: 0.8 },
    gear: { type: 'jumbo', track: 11.0, wb: 29.0, gearH: 6.3, noseS: 8.8, mainWheels: 4, wheelD: 1.25 },
    doors: [{ name: 'NOSE', side: 'C', s: 0, w: 0, h: 0, a: 0, kind: 'nose' }, mainDeck('MDC', 60.2, 3.4, 3.1, 66), cargoDoor('FWD', 17.0, 2.7, 1.7), cargoDoor('AFT', 50.0, 2.7, 1.7), paxDoor('UD', 'L', 13.5, 0.9, 1.6, 30)],
    windows: { s0: 10.0, s1: 12.0, pitch: 0.533, skip: [], upper: true },
    mass: { empty: 197100, mtow: 447700, fuel: 183000 }, thrust: 296000, vr: 170, vref: 158, ceiling: 43100, vmo: 365, mmo: 0.9,
    cg: 0.43, lnav: true, vnav: true,
  },
  B763F: {
    name: 'Boeing 767-300F', maker: 'Boeing', icao: 'B763', cat: 'wide', cockpit: 'boeing', cargo: true,
    L: 54.94, span: 51.9, D: 5.03, H: 5.41, height: 15.85, wingArea: 283.3, sweep: 31.5, dihedral: 6,
    rootChord: 10.0, kinkChord: 6.2, tipChord: 1.9, kink: 0.32, wingS: 0.38, wingZ: -0.55, tc: [0.15, 0.105],
    wingtip: 'blended', wingtipH: 3.4,
    nose: { len: 1.55, droop: 0.24, style: 'boeing767' }, tail: { len: 3.0, up: 0.55 },
    engines: { n: 2, type: 'turbofan', model: 'CF6-80C2B6F', fan: 2.36, nacD: 2.75, nacL: 5.8, pos: [0.33], drop: 1.35, fwd: 2.8, blades: 38, chevrons: false, color: 'livery' },
    htail: { span: 18.6, root: 5.6, tip: 1.9, sweep: 34, dihedral: 7, s: 0.87, z: 0.2 },
    vtail: { h: 8.2, root: 8.6, tip: 2.8, sweep: 40, s: 0.8 },
    gear: { type: 'bogie4', track: 9.3, wb: 22.8, gearH: 4.85, noseS: 6.3, mainWheels: 4, wheelD: 1.17 },
    doors: [paxDoor('L1', 'L', 6.2, 0.86, 1.88), mainDeck('MDC', 10.5, 3.4, 2.6, 66), cargoDoor('FWD', 14.0, 1.78, 1.75), cargoDoor('AFT', 41.0, 1.78, 1.75)],
    windows: { s0: 7.5, s1: 8.4, pitch: 0.533, skip: [] },
    mass: { empty: 86000, mtow: 186900, fuel: 73400 }, thrust: 267000, vr: 150, vref: 140, ceiling: 43100, vmo: 360, mmo: 0.86,
    cg: 0.42, lnav: true, vnav: true,
  },
  E170: {
    name: 'Embraer E170', maker: 'Embraer', icao: 'E170', cat: 'regional', cockpit: 'embraer', base: 'E175',
    L: 29.9, span: 26.0, wingArea: 72.7,
    gear: { type: 'twin', track: 5.2, wb: 11.5, gearH: 2.8, noseS: 3.5, mainWheels: 2, wheelD: 0.92 },
    doors: [paxDoor('L1', 'L', 3.8, 0.83, 1.83), paxDoor('R1', 'R', 3.8, 0.7, 1.4), paxDoor('L2', 'L', 25.8, 0.72, 1.65), paxDoor('R2', 'R', 25.8, 0.72, 1.4), cargoDoor('FWD', 7.8, 1.05, 0.9), cargoDoor('AFT', 21.8, 1.05, 0.9)],
    windows: { s0: 5.2, s1: 25.2, pitch: 0.53, skip: [[12.8, 13.6]] },
    mass: { empty: 21300, mtow: 37200, fuel: 9300 }, thrust: 62000, vr: 125, vref: 120,
  },
  E190: {
    name: 'Embraer E190', maker: 'Embraer', icao: 'E190', cat: 'regional', cockpit: 'embraer', base: 'E175',
    L: 36.24, span: 28.72, wingArea: 92.5, rootChord: 5.55, kinkChord: 3.35, tipChord: 1.05, wingtip: 'canted', wingtipH: 1.35,
    engines: { n: 2, type: 'turbofan', model: 'CF34-10E', fan: 1.42, nacD: 1.72, nacL: 3.55, pos: [0.32], drop: 0.82, fwd: 1.9, blades: 28, chevrons: false, color: 'grey' },
    gear: { type: 'twin', track: 5.4, wb: 14.2, gearH: 3.05, noseS: 3.7, mainWheels: 2, wheelD: 1.0 },
    doors: [paxDoor('L1', 'L', 3.9, 0.83, 1.83), paxDoor('R1', 'R', 3.9, 0.7, 1.4), paxDoor('L2', 'L', 31.8, 0.72, 1.65), paxDoor('R2', 'R', 31.8, 0.72, 1.4), cargoDoor('FWD', 8.3, 1.1, 0.9), cargoDoor('AFT', 26.5, 1.1, 0.9)],
    windows: { s0: 5.4, s1: 30.8, pitch: 0.53, skip: [[15.6, 16.4]] },
    mass: { empty: 28000, mtow: 51800, fuel: 13000 }, thrust: 82000, vr: 135, vref: 125,
  },
  E195: {
    name: 'Embraer E195', maker: 'Embraer', icao: 'E195', cat: 'regional', cockpit: 'embraer', base: 'E190',
    L: 38.65, span: 28.72, wingArea: 92.5,
    gear: { type: 'twin', track: 5.4, wb: 15.6, gearH: 3.1, noseS: 3.7, mainWheels: 2, wheelD: 1.02 },
    doors: [paxDoor('L1', 'L', 3.9, 0.83, 1.83), paxDoor('R1', 'R', 3.9, 0.7, 1.4), paxDoor('L2', 'L', 34.2, 0.72, 1.65), paxDoor('R2', 'R', 34.2, 0.72, 1.4), cargoDoor('FWD', 8.3, 1.1, 0.9), cargoDoor('AFT', 28.8, 1.1, 0.9)],
    windows: { s0: 5.4, s1: 33.5, pitch: 0.53, skip: [[16.4, 17.2]] },
    mass: { empty: 29500, mtow: 52290, fuel: 13000 }, thrust: 82000, vr: 135, vref: 128,
  },
  E175: {
    name: 'Embraer E175', maker: 'Embraer', icao: 'E175', cat: 'regional', cockpit: 'embraer',
    L: 31.68, span: 26.0, D: 3.01, H: 3.35, height: 9.86, wingArea: 72.7, sweep: 23.5, dihedral: 5,
    rootChord: 5.0, kinkChord: 3.1, tipChord: 1.1, kink: 0.38, wingS: 0.38, wingZ: -0.55, tc: [0.14, 0.11],
    wingtip: 'canted', wingtipH: 1.6,
    nose: { len: 1.6, droop: 0.3, style: 'embraer' }, tail: { len: 2.8, up: 0.55 },
    engines: { n: 2, type: 'turbofan', model: 'CF34-8E', fan: 1.32, nacD: 1.6, nacL: 3.3, pos: [0.32], drop: 0.75, fwd: 1.8, blades: 28, chevrons: false, color: 'grey' },
    htail: { span: 10.0, root: 2.9, tip: 1.1, sweep: 30, dihedral: 6, s: 0.86, z: 0.2 },
    vtail: { h: 4.9, root: 4.8, tip: 1.7, sweep: 38, s: 0.79 },
    gear: { type: 'twin', track: 5.2, wb: 12.4, gearH: 2.85, noseS: 3.6, mainWheels: 2, wheelD: 0.95 },
    doors: [paxDoor('L1', 'L', 3.8, 0.83, 1.83), paxDoor('R1', 'R', 3.8, 0.7, 1.4), paxDoor('L2', 'L', 27.6, 0.72, 1.65), paxDoor('R2', 'R', 27.6, 0.72, 1.4), cargoDoor('FWD', 8.0, 1.1, 0.9), cargoDoor('AFT', 23.0, 1.1, 0.9)],
    windows: { s0: 5.3, s1: 26.8, pitch: 0.53, skip: [[13.6, 14.4]] },
    mass: { empty: 21900, mtow: 38790, fuel: 9300 }, thrust: 64500, vr: 130, vref: 125, ceiling: 41000, vmo: 320, mmo: 0.82,
    cg: 0.4, lnav: true, vnav: true,
  },
  E290: {
    name: 'Embraer E190-E2', maker: 'Embraer', icao: 'E290', cat: 'regional', cockpit: 'embraer', base: 'E175',
    L: 36.25, span: 33.72, wingArea: 103, rootChord: 5.9, kinkChord: 3.6, tipChord: 1.0, wingtip: 'raked', wingtipH: 0, wingFlex: 0.6,
    engines: { n: 2, type: 'turbofan', model: 'PW1919G', fan: 1.85, nacD: 2.15, nacL: 3.9, pos: [0.32], drop: 0.9, fwd: 2.1, blades: 20, chevrons: false, color: 'livery' },
    gear: { type: 'twin', track: 5.9, wb: 14.4, gearH: 3.25, noseS: 3.6, mainWheels: 2, wheelD: 1.05 },
    doors: [paxDoor('L1', 'L', 3.8, 0.83, 1.83), paxDoor('R1', 'R', 3.8, 0.7, 1.4), paxDoor('L2', 'L', 32.0, 0.72, 1.65), paxDoor('R2', 'R', 32.0, 0.72, 1.4), cargoDoor('FWD', 8.0, 1.1, 0.9), cargoDoor('AFT', 26.5, 1.1, 0.9)],
    windows: { s0: 5.3, s1: 31.2, pitch: 0.53, skip: [[15.6, 16.4]] },
    mass: { empty: 33000, mtow: 56400, fuel: 13500 }, thrust: 100000, vr: 135, vref: 128,
  },
  E175E2: {
    name: 'Embraer E175-E2', maker: 'Embraer', icao: 'E75L', cat: 'regional', cockpit: 'embraer', base: 'E290',
    L: 32.4, span: 31.0, wingArea: 95, rootChord: 5.5, kinkChord: 3.3, tipChord: 0.95, wingtip: 'raked', wingtipH: 0, wingFlex: 0.65,
    engines: { n: 2, type: 'turbofan', model: 'PW1715G', fan: 1.72, nacD: 2.02, nacL: 3.75, pos: [0.32], drop: 0.88, fwd: 2.0, blades: 20, chevrons: false, color: 'livery' },
    gear: { type: 'twin', track: 5.7, wb: 12.9, gearH: 3.1, noseS: 3.7, mainWheels: 2, wheelD: 1.0 },
    doors: [paxDoor('L1', 'L', 3.9, 0.83, 1.83), paxDoor('R1', 'R', 3.9, 0.7, 1.4), paxDoor('L2', 'L', 28.3, 0.72, 1.65), paxDoor('R2', 'R', 28.3, 0.72, 1.4), cargoDoor('FWD', 8.2, 1.1, 0.9), cargoDoor('AFT', 24.0, 1.1, 0.9)],
    windows: { s0: 5.4, s1: 27.6, pitch: 0.53, skip: [[14.0, 14.8]] },
    mass: { empty: 30000, mtow: 44800, fuel: 11800 }, thrust: 68000, vr: 130, vref: 123,
  },
  E195E2: {
    name: 'Embraer E195-E2', maker: 'Embraer', icao: 'E295', cat: 'regional', cockpit: 'embraer', base: 'E290',
    L: 41.5, span: 35.12, wingArea: 115, rootChord: 6.0, kinkChord: 3.7, tipChord: 1.0, wingtip: 'raked', wingtipH: 0, wingFlex: 0.7,
    engines: { n: 2, type: 'turbofan', model: 'PW1921G', fan: 1.9, nacD: 2.2, nacL: 4.0, pos: [0.32], drop: 0.92, fwd: 2.15, blades: 20, chevrons: false, color: 'livery' },
    gear: { type: 'twin', track: 6.0, wb: 16.0, gearH: 3.3, noseS: 3.8, mainWheels: 2, wheelD: 1.08 },
    doors: [paxDoor('L1', 'L', 4.0, 0.83, 1.83), paxDoor('R1', 'R', 4.0, 0.7, 1.4), paxDoor('L2', 'L', 37.0, 0.72, 1.65), paxDoor('R2', 'R', 37.0, 0.72, 1.4), cargoDoor('FWD', 8.5, 1.1, 0.9), cargoDoor('AFT', 30.8, 1.1, 0.9)],
    windows: { s0: 5.6, s1: 36.3, pitch: 0.53, skip: [[17.0, 17.8]] },
    mass: { empty: 35000, mtow: 61500, fuel: 15000 }, thrust: 84000, vr: 140, vref: 130,
  },
  CRJ9: {
    name: 'Bombardier CRJ900', maker: 'Bombardier', icao: 'CRJ9', cat: 'regional', cockpit: 'bombardier',
    L: 36.2, span: 24.85, D: 2.69, H: 2.69, height: 7.51, wingArea: 70.6, sweep: 26, dihedral: 4,
    rootChord: 4.6, kinkChord: 3.0, tipChord: 1.1, kink: 0.35, wingS: 0.49, wingZ: -0.58, tc: [0.13, 0.1],
    wingtip: 'crj', wingtipH: 1.4,
    nose: { len: 1.9, droop: 0.28, style: 'crj' }, tail: { len: 4.0, up: 0.45 },
    engines: { n: 2, type: 'rear', model: 'CF34-8C5', fan: 1.15, nacD: 1.45, nacL: 3.6, s: 0.77, drop: -0.3, side: 2.5, blades: 28, chevrons: false, color: 'grey' },
    htail: { span: 8.5, root: 2.6, tip: 1.2, sweep: 33, dihedral: 0, s: 0.97, z: 0, ttail: true },
    vtail: { h: 4.6, root: 5.6, tip: 2.7, sweep: 42, s: 0.83 },
    gear: { type: 'twin', track: 4.1, wb: 17.3, gearH: 2.45, noseS: 3.1, mainWheels: 2, wheelD: 0.9 },
    doors: [paxDoor('L1', 'L', 3.2, 0.86, 1.78), paxDoor('R1', 'R', 3.2, 0.6, 1.2), paxDoor('R2', 'R', 25.0, 0.6, 1.2), cargoDoor('AFT', 29.0, 0.9, 0.95, 120)],
    windows: { s0: 4.4, s1: 26.6, pitch: 0.508, skip: [[17.0, 17.8]] },
    mass: { empty: 21800, mtow: 38330, fuel: 8800 }, thrust: 64500, vr: 140, vref: 135, ceiling: 41000, vmo: 335, mmo: 0.85,
    cg: 0.55, lnav: true, vnav: false,
  },
  SF34: {
    name: 'Saab 340B', maker: 'Saab', icao: 'SF34', cat: 'turboprop', cockpit: 'dash8',
    L: 19.73, span: 21.44, D: 2.3, H: 2.3, height: 6.97, wingArea: 41.8, sweep: 5, dihedral: 3,
    rootChord: 2.55, kinkChord: 2.15, tipChord: 1.05, kink: 0.34, wingS: 0.4, wingZ: -0.55, tc: [0.17, 0.12],
    wingtip: 'none', wingtipH: 0, highWing: false,
    leadingEdgeBoot: true,
    nose: { len: 1.75, droop: 0.24, style: 'crj' }, tail: { len: 3.2, up: 0.42 },
    engines: { n: 2, type: 'turboprop', model: 'General Electric CT7-9B', propD: 3.35, nacD: 0.92, nacL: 3.0, pos: [0.34], drop: 0.0, fwd: 1.55, blades: 4, color: 'livery' },
    htail: { span: 7.15, root: 1.9, tip: 1.05, sweep: 12, dihedral: 2, s: 0.94, z: 0.08, ttail: true },
    vtail: { h: 3.21, root: 3.25, tip: 1.65, sweep: 31, s: 0.84, dorsal: true },
    gear: { type: 'nacelle', track: 4.65, wb: 7.05, gearH: 2.85, noseS: 2.0, mainWheels: 2, wheelD: 0.78 },
    doors: [paxDoor('L1', 'L', 2.8, 0.72, 1.55), paxDoor('R1', 'R', 2.8, 0.72, 1.35), paxDoor('L2', 'L', 17.0, 0.72, 1.45)],
    windows: { s0: 4.0, s1: 16.8, pitch: 0.63, skip: [], big: true },
    mass: { empty: 8600, mtow: 13155, fuel: 2700 }, thrust: 28000, prop: true, vr: 105, vref: 105, ceiling: 25000, vmo: 270, mmo: 0.52,
    cg: 0.42, lnav: true, vnav: false,
    flight: { liftSlope: 0.94, stallAoA: -0.8, maxLift: 0.94, drag: 1.08, rollAuthority: 0.78, pitchAuthority: 0.9, yawAuthority: 1.08, damping: 1.18, propSpool: 0.72 },
  },
  S2000: {
    name: 'Saab 2000', maker: 'Saab', icao: 'SB20', cat: 'turboprop', cockpit: 'dash8',
    L: 27.28, span: 24.76, D: 2.3, H: 2.3, height: 7.73, wingArea: 55.7, sweep: 8, dihedral: 3,
    rootChord: 2.85, kinkChord: 2.35, tipChord: 1.12, kink: 0.34, wingS: 0.41, wingZ: -0.55, tc: [0.16, 0.12],
    wingtip: 'none', wingtipH: 0, highWing: false,
    leadingEdgeBoot: true,
    nose: { len: 1.85, droop: 0.25, style: 'crj' }, tail: { len: 3.8, up: 0.43 },
    engines: { n: 2, type: 'turboprop', model: 'Rolls-Royce AE 2100A', propD: 3.81, nacD: 1.02, nacL: 3.35, pos: [0.34], drop: -0.35, fwd: 1.7, blades: 6, color: 'livery' },
    htail: { span: 8.1, root: 2.15, tip: 1.15, sweep: 15, dihedral: 2, s: 0.95, z: 0.08, ttail: true },
    vtail: { h: 4.17, root: 4.0, tip: 1.9, sweep: 34, s: 0.83, dorsal: true },
    gear: { type: 'nacelle', track: 5.0, wb: 9.1, gearH: 2.65, noseS: 2.25, mainWheels: 2, wheelD: 0.86 },
    doors: [paxDoor('L1', 'L', 3.0, 0.75, 1.62), paxDoor('R1', 'R', 3.0, 0.75, 1.4), paxDoor('L2', 'L', 24.0, 0.75, 1.55)],
    windows: { s0: 4.4, s1: 23.6, pitch: 0.67, skip: [], big: true },
    mass: { empty: 14500, mtow: 22800, fuel: 5300 }, thrust: 43000, prop: true, vr: 120, vref: 125, ceiling: 31000, vmo: 360, mmo: 0.63,
    cg: 0.43, lnav: true, vnav: false,
    flight: { liftSlope: 1.02, stallAoA: 0.5, maxLift: 1.02, drag: 0.96, rollAuthority: 0.92, pitchAuthority: 0.96, yawAuthority: 0.98, damping: 1.05, propSpool: 0.86 },
  },
  DH8D: {
    name: 'De Havilland Dash 8-400', maker: 'De Havilland', icao: 'DH8D', cat: 'turboprop', cockpit: 'dash8',
    L: 32.83, span: 28.42, D: 2.69, H: 2.69, height: 8.34, wingArea: 63.1, sweep: 3, dihedral: 2.5,
    rootChord: 2.9, kinkChord: 2.6, tipChord: 1.35, kink: 0.32, wingS: 0.41, wingZ: 0.82, tc: [0.18, 0.13],
    wingtip: 'none', wingtipH: 0, highWing: true,
    nose: { len: 1.9, droop: 0.32, style: 'q400' }, tail: { len: 4.2, up: 0.45 },
    engines: { n: 2, type: 'turboprop', model: 'PW150A', propD: 4.11, nacD: 1.2, nacL: 7.4, pos: [0.3], drop: 0.2, fwd: 3.3, blades: 6, color: 'livery' },
    htail: { span: 9.0, root: 2.4, tip: 1.3, sweep: 15, dihedral: 0, s: 0.97, z: 0, ttail: true },
    vtail: { h: 5.4, root: 5.4, tip: 2.9, sweep: 32, s: 0.82, dorsal: true },
    gear: { type: 'nacelle', track: 8.8, wb: 13.9, gearH: 2.9, noseS: 2.7, mainWheels: 2, wheelD: 0.98 },
    doors: [paxDoor('L1', 'L', 3.0, 0.76, 1.65), paxDoor('L2', 'L', 29.0, 0.78, 1.65), paxDoor('R2', 'R', 29.6, 1.27, 1.52), paxDoor('R1', 'R', 3.0, 1.27, 1.52)],
    windows: { s0: 4.6, s1: 28.0, pitch: 0.53, skip: [], big: true },
    mass: { empty: 17100, mtow: 29600, fuel: 5300 }, thrust: 52000, prop: true, vr: 115, vref: 115, ceiling: 27000, vmo: 286, mmo: 0.6,
    cg: 0.43, lnav: true, vnav: false,
  },
  BCS3: {
    name: 'Airbus A220-300', maker: 'Airbus', icao: 'BCS3', cat: 'narrow', cockpit: 'airbus',
    L: 38.7, span: 35.1, D: 3.7, H: 3.7, height: 11.5, wingArea: 112.3, sweep: 25, dihedral: 5,
    rootChord: 5.6, kinkChord: 3.6, tipChord: 1.3, kink: 0.36, wingS: 0.38, wingZ: -0.55, tc: [0.14, 0.105],
    wingtip: 'canted', wingtipH: 1.75,
    nose: { len: 1.9, droop: 0.3, style: 'a220' }, tail: { len: 3.4, up: 0.55 },
    engines: { n: 2, type: 'turbofan', model: 'PW1500G', fan: 1.85, nacD: 2.15, nacL: 4.0, pos: [0.33], drop: 0.95, fwd: 2.3, blades: 18, chevrons: false, color: 'livery' },
    htail: { span: 11.5, root: 3.6, tip: 1.3, sweep: 32, dihedral: 6, s: 0.87, z: 0.2 },
    vtail: { h: 5.9, root: 5.8, tip: 1.9, sweep: 38, s: 0.8 },
    gear: { type: 'twin', track: 6.7, wb: 14.0, gearH: 3.35, noseS: 4.1, mainWheels: 2, wheelD: 1.05 },
    doors: [paxDoor('L1', 'L', 4.4, 0.82, 1.83), paxDoor('R1', 'R', 4.4, 0.82, 1.6), paxDoor('L2', 'L', 33.9, 0.82, 1.83), paxDoor('R2', 'R', 33.9, 0.82, 1.6), cargoDoor('FWD', 9.5, 1.3, 1.1), cargoDoor('AFT', 27.0, 1.3, 1.1)],
    windows: { s0: 6.0, s1: 33.0, pitch: 0.6, skip: [[16.5, 17.5]], big: true },
    mass: { empty: 37100, mtow: 70900, fuel: 17000 }, thrust: 104000, vr: 135, vref: 130, ceiling: 41000, vmo: 330, mmo: 0.82,
    cg: 0.4, lnav: true, vnav: true,
  },
  // ---------------- Airbus family additions
  A319: {
    name: 'Airbus A319neo', maker: 'Airbus', icao: 'A19N', cat: 'narrow', cockpit: 'airbus', base: 'A20N',
    L: 33.84, wingS: 0.38,
    gear: { type: 'twin', track: 7.6, wb: 11.04, gearH: 3.7, noseS: 5.1, mainWheels: 2, wheelD: 1.14 },
    doors: [paxDoor('L1', 'L', 4.8), paxDoor('R1', 'R', 4.8), paxDoor('L2', 'L', 27.3), paxDoor('R2', 'R', 27.3), cargoDoor('FWD', 9.4), cargoDoor('AFT', 22.4)],
    windows: { s0: 6.2, s1: 26.4, pitch: 0.533, skip: [[13.2, 14.4]] },
    mass: { empty: 42600, mtow: 75500, fuel: 18700 }, thrust: 110000, vr: 135, vref: 130,
  },
  A332: {
    name: 'Airbus A330-200', maker: 'Airbus', icao: 'A332', cat: 'wide', cockpit: 'airbus', base: 'A333',
    L: 58.82, wingS: 0.4,
    gear: { type: 'bogie4', track: 10.68, wb: 22.2, gearH: 5.3, noseS: 7.3, mainWheels: 4, wheelD: 1.37 },
    doors: [paxDoor('L1', 'L', 6.7, 1.07, 1.93), paxDoor('R1', 'R', 6.7, 1.07, 1.93), paxDoor('L2', 'L', 15.5, 1.07, 1.93), paxDoor('R2', 'R', 15.5, 1.07, 1.93), paxDoor('L4', 'L', 48.6, 1.07, 1.93), paxDoor('R4', 'R', 48.6, 1.07, 1.93), cargoDoor('FWD', 13.0, 2.7, 1.7), cargoDoor('AFT', 40.0, 2.7, 1.7)],
    windows: { s0: 8.0, s1: 49.8, pitch: 0.533, skip: [[14.7, 16.4], [29.5, 30.7], [47.8, 49.5]] },
    mass: { empty: 120600, mtow: 242000, fuel: 110000 }, thrust: 316000,
  },
  A343: {
    name: 'Airbus A340-300', maker: 'Airbus', icao: 'A343', cat: 'wide', cockpit: 'airbus', base: 'A333',
    L: 63.69, span: 60.3, sweep: 30,
    engines: { n: 4, type: 'turbofan', model: 'CFM56-5C4', fan: 1.84, nacD: 2.25, nacL: 4.9, pos: [0.3, 0.6], drop: 1.25, fwd: 2.4, blades: 36, chevrons: false, color: 'livery' },
    mass: { empty: 129000, mtow: 276500, fuel: 112000 }, thrust: 151000, vr: 155, vref: 142, ceiling: 41100, mmo: 0.86,
  },
  A388: {
    name: 'Airbus A380-800', maker: 'Airbus', icao: 'A388', cat: 'jumbo', cockpit: 'airbus',
    L: 72.72, span: 79.75, D: 7.14, H: 8.41, height: 24.09, wingArea: 845, sweep: 33.5, dihedral: 5.6,
    rootChord: 17.6, kinkChord: 10.6, tipChord: 4.0, kink: 0.3, wingS: 0.35, wingZ: -0.58, tc: [0.14, 0.1],
    wingtip: 'a380fence', wingtipH: 1.8,
    nose: { len: 1.35, droop: 0.12, style: 'airbus' }, tail: { len: 2.7, up: 0.6 },
    engines: { n: 4, type: 'turbofan', model: 'Trent 970', fan: 2.95, nacD: 3.35, nacL: 6.6, pos: [0.27, 0.53], drop: 1.7, fwd: 3.3, blades: 24, chevrons: false, color: 'livery' },
    htail: { span: 30.4, root: 9.6, tip: 3.3, sweep: 35, dihedral: 7, s: 0.88, z: 0.2 },
    vtail: { h: 12.0, root: 13.5, tip: 4.6, sweep: 40, s: 0.8 },
    gear: { type: 'jumbo', track: 12.46, wb: 30.4, gearH: 6.0, noseS: 9.2, mainWheels: 4, wheelD: 1.4 },
    doors: [paxDoor('L1', 'L', 11.2, 1.07, 1.93, 100), paxDoor('R1', 'R', 11.2, 1.07, 1.93, 100), paxDoor('L2', 'L', 21.0, 1.07, 1.93, 100), paxDoor('R2', 'R', 21.0, 1.07, 1.93, 100), paxDoor('UL1', 'L', 17.5, 1.07, 1.9, 54), paxDoor('L5', 'L', 62.0, 1.07, 1.93, 100), paxDoor('R5', 'R', 62.0, 1.07, 1.93, 100), cargoDoor('FWD', 15.0, 2.7, 1.7, 145), cargoDoor('AFT', 52.0, 2.7, 1.7, 145)],
    windows: { s0: 12.3, s1: 64.5, pitch: 0.533, skip: [[20.3, 21.8], [36.0, 37.2], [61.2, 62.9]], a: 97, upperDeck: { s0: 14.5, s1: 60.5, a: 57, skip: [[16.8, 18.3]] } },
    mass: { empty: 277000, mtow: 575000, fuel: 254000 }, thrust: 311000, vr: 150, vref: 140, ceiling: 43000, vmo: 340, mmo: 0.89,
    cg: 0.42, lnav: true, vnav: true,
  },
  A35K: {
    name: 'Airbus A350-1000', maker: 'Airbus', icao: 'A35K', cat: 'wide', cockpit: 'airbus', base: 'A359',
    L: 73.79, wingArea: 464,
    engines: { n: 2, type: 'turbofan', model: 'Trent XWB-97', fan: 3.0, nacD: 3.45, nacL: 6.3, pos: [0.32], drop: 1.6, fwd: 3.0, blades: 22, chevrons: false, color: 'livery' },
    gear: { type: 'bogie6', track: 10.6, wb: 32.5, gearH: 5.75, noseS: 7.5, mainWheels: 6, wheelD: 1.37 },
    doors: [paxDoor('L1', 'L', 7.0, 1.07, 1.93), paxDoor('R1', 'R', 7.0, 1.07, 1.93), paxDoor('L2', 'L', 17.0, 1.07, 1.93), paxDoor('R2', 'R', 17.0, 1.07, 1.93), paxDoor('L4', 'L', 63.4, 1.07, 1.93), paxDoor('R4', 'R', 63.4, 1.07, 1.93), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 52.0, 2.7, 1.7)],
    windows: { s0: 8.4, s1: 64.5, pitch: 0.58, skip: [[16.2, 17.9], [37.5, 38.8], [62.5, 64.3]] },
    mass: { empty: 155000, mtow: 319000, fuel: 124000 }, thrust: 431000, vr: 155, vref: 145,
  },
  // ---------------- Boeing 737 family
  B736: {
    name: 'Boeing 737-600', maker: 'Boeing', icao: 'B736', cat: 'narrow', cockpit: 'boeing', base: 'B738',
    L: 31.24, span: 34.32, wingtip: 'none', wingtipH: 0,
    gear: { type: 'twin', track: 5.72, wb: 11.23, gearH: 3.15, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    doors: [paxDoor('L1', 'L', 4.3, 0.86, 1.83), paxDoor('R1', 'R', 4.3, 0.76, 1.65), paxDoor('L2', 'L', 25.5, 0.76, 1.83), paxDoor('R2', 'R', 25.5, 0.76, 1.65), cargoDoor('FWD', 8.6, 1.3, 1.22), cargoDoor('AFT', 20.5, 1.22, 1.22)],
    windows: { s0: 5.8, s1: 24.3, pitch: 0.508, skip: [[12.6, 13.6]] },
    mass: { empty: 36400, mtow: 65500, fuel: 20800 }, thrust: 101000, vr: 135, vref: 132,
  },
  B737: {
    name: 'Boeing 737-700', maker: 'Boeing', icao: 'B737', cat: 'narrow', cockpit: 'boeing', base: 'B738',
    L: 33.63,
    gear: { type: 'twin', track: 5.72, wb: 12.6, gearH: 3.15, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    doors: [paxDoor('L1', 'L', 4.3, 0.86, 1.83), paxDoor('R1', 'R', 4.3, 0.76, 1.65), paxDoor('L2', 'L', 27.9, 0.76, 1.83), paxDoor('R2', 'R', 27.9, 0.76, 1.65), cargoDoor('FWD', 9.0, 1.3, 1.22), cargoDoor('AFT', 22.5, 1.22, 1.22)],
    windows: { s0: 5.8, s1: 26.6, pitch: 0.508, skip: [[13.8, 14.8]] },
    mass: { empty: 38100, mtow: 70100, fuel: 20800 }, thrust: 108000, vr: 140, vref: 135,
  },
  B739: {
    name: 'Boeing 737-900ER', maker: 'Boeing', icao: 'B739', cat: 'narrow', cockpit: 'boeing', base: 'B738',
    L: 42.11,
    gear: { type: 'twin', track: 5.72, wb: 17.17, gearH: 3.15, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    doors: [paxDoor('L1', 'L', 4.3, 0.86, 1.83), paxDoor('R1', 'R', 4.3, 0.76, 1.65), paxDoor('L2', 'L', 36.3, 0.76, 1.83), paxDoor('R2', 'R', 36.3, 0.76, 1.65), cargoDoor('FWD', 10.0, 1.3, 1.22), cargoDoor('AFT', 29.5, 1.22, 1.22)],
    windows: { s0: 5.8, s1: 35.0, pitch: 0.508, skip: [[18.0, 19.2]] },
    mass: { empty: 44700, mtow: 85100, fuel: 23800 }, thrust: 121000, vr: 150, vref: 147,
  },
  B39M: {
    name: 'Boeing 737 MAX 9', maker: 'Boeing', icao: 'B39M', cat: 'narrow', cockpit: 'boeing', base: 'B38M',
    L: 42.16,
    gear: { type: 'twin', track: 5.72, wb: 17.17, gearH: 3.35, noseS: 4.0, mainWheels: 2, wheelD: 1.12, noDoors: true },
    doors: [paxDoor('L1', 'L', 4.3, 0.86, 1.83), paxDoor('R1', 'R', 4.3, 0.76, 1.65), paxDoor('L2', 'L', 36.3, 0.76, 1.83), paxDoor('R2', 'R', 36.3, 0.76, 1.65), cargoDoor('FWD', 10.0, 1.3, 1.22), cargoDoor('AFT', 29.5, 1.22, 1.22)],
    windows: { s0: 5.8, s1: 35.0, pitch: 0.508, skip: [[18.0, 19.2]] },
    mass: { empty: 50300, mtow: 88300, fuel: 20700 }, thrust: 130000, vr: 150, vref: 145,
  },
  // ---------------- Boeing 757 / 747 / 787
  B752: {
    name: 'Boeing 757-200', maker: 'Boeing', icao: 'B752', cat: 'narrow', cockpit: 'boeing',
    L: 47.32, span: 41.1, D: 3.76, H: 4.01, height: 13.6, wingArea: 185.3, sweep: 25, dihedral: 6,
    rootChord: 8.2, kinkChord: 4.9, tipChord: 1.6, kink: 0.34, wingS: 0.37, wingZ: -0.52, tc: [0.15, 0.11],
    wingtip: 'blended', wingtipH: 3.4,
    nose: { len: 1.85, droop: 0.34, style: 'boeing767' }, tail: { len: 3.3, up: 0.55 },
    engines: { n: 2, type: 'turbofan', model: 'RB211-535E4', fan: 1.88, nacD: 2.3, nacL: 4.7, pos: [0.34], drop: 1.25, fwd: 2.6, blades: 22, chevrons: false, color: 'livery' },
    htail: { span: 15.2, root: 4.5, tip: 1.5, sweep: 31, dihedral: 7, s: 0.87, z: 0.2 },
    vtail: { h: 7.3, root: 7.0, tip: 2.1, sweep: 39, s: 0.79 },
    gear: { type: 'bogie4', track: 7.32, wb: 18.29, gearH: 4.4, noseS: 4.6, mainWheels: 4, wheelD: 1.12 },
    doors: [paxDoor('L1', 'L', 4.8, 0.84, 1.83), paxDoor('R1', 'R', 4.8, 0.84, 1.83), paxDoor('L2', 'L', 12.6, 0.84, 1.83), paxDoor('R2', 'R', 12.6, 0.84, 1.83), paxDoor('L4', 'L', 42.6, 0.84, 1.83), paxDoor('R4', 'R', 42.6, 0.84, 1.83), cargoDoor('FWD', 10.0, 1.4, 1.1), cargoDoor('AFT', 35.0, 1.4, 1.1)],
    windows: { s0: 6.3, s1: 43.9, pitch: 0.508, skip: [[12.0, 13.2], [21.5, 22.5], [41.9, 43.3]] },
    mass: { empty: 58400, mtow: 115680, fuel: 33800 }, thrust: 178000, vr: 145, vref: 135, ceiling: 42000, vmo: 350, mmo: 0.86,
    cg: 0.41, lnav: true, vnav: true,
  },
  B744: {
    name: 'Boeing 747-400', maker: 'Boeing', icao: 'B744', cat: 'jumbo', cockpit: 'boeing', base: 'B748F', cargo: false,
    L: 70.66, span: 64.44, wingtip: 'canted', wingtipH: 1.8,
    engines: { n: 4, type: 'turbofan', model: 'CF6-80C2B5F', fan: 2.36, nacD: 2.75, nacL: 5.6, pos: [0.38, 0.66], drop: 1.5, fwd: 3.0, blades: 38, chevrons: false, color: 'livery' },
    gear: { type: 'jumbo', track: 11.0, wb: 25.6, gearH: 6.3, noseS: 8.8, mainWheels: 4, wheelD: 1.25 },
    doors: [paxDoor('L1', 'L', 7.0, 1.07, 1.93), paxDoor('R1', 'R', 7.0, 1.07, 1.93), paxDoor('L2', 'L', 17.2, 1.07, 1.93), paxDoor('R2', 'R', 17.2, 1.07, 1.93), paxDoor('L5', 'L', 60.8, 1.07, 1.93), paxDoor('R5', 'R', 60.8, 1.07, 1.93), paxDoor('UD', 'L', 13.5, 0.9, 1.6, 30), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 48.0, 2.7, 1.7)],
    windows: { s0: 8.2, s1: 62.6, pitch: 0.533, skip: [[16.4, 18.1], [32.0, 33.2], [45.5, 46.7], [60.0, 61.7]], upper: true },
    mass: { empty: 178700, mtow: 396900, fuel: 173000 }, thrust: 276000, vr: 165, vref: 150,
  },
  B788: {
    name: 'Boeing 787-8 Dreamliner', maker: 'Boeing', icao: 'B788', cat: 'wide', cockpit: 'boeing', base: 'B789',
    L: 56.72,
    gear: { type: 'bogie4', track: 9.8, wb: 22.8, gearH: 5.3, noseS: 7.0, mainWheels: 4, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 6.9, 1.07, 1.88), paxDoor('R1', 'R', 6.9, 1.07, 1.88), paxDoor('L2', 'L', 17.4, 1.07, 1.88), paxDoor('R2', 'R', 17.4, 1.07, 1.88), paxDoor('L4', 'L', 46.5, 1.07, 1.88), paxDoor('R4', 'R', 46.5, 1.07, 1.88), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 39.0, 2.7, 1.7)],
    windows: { s0: 8.3, s1: 49.0, pitch: 0.62, skip: [[16.5, 18.3], [30.0, 31.4], [45.6, 47.5]], big: true },
    mass: { empty: 119950, mtow: 227930, fuel: 101000 }, thrust: 280000, vr: 150, vref: 140,
  },
  B78X: {
    name: 'Boeing 787-10 Dreamliner', maker: 'Boeing', icao: 'B78X', cat: 'wide', cockpit: 'boeing', base: 'B789',
    L: 68.28,
    gear: { type: 'bogie4', track: 9.8, wb: 30.0, gearH: 5.4, noseS: 7.0, mainWheels: 4, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 6.9, 1.07, 1.88), paxDoor('R1', 'R', 6.9, 1.07, 1.88), paxDoor('L2', 'L', 17.4, 1.07, 1.88), paxDoor('R2', 'R', 17.4, 1.07, 1.88), paxDoor('L4', 'L', 58.0, 1.07, 1.88), paxDoor('R4', 'R', 58.0, 1.07, 1.88), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 49.0, 2.7, 1.7)],
    windows: { s0: 8.3, s1: 60.5, pitch: 0.62, skip: [[16.5, 18.3], [36.0, 37.4], [57.1, 59.0]], big: true },
    mass: { empty: 135500, mtow: 254000, fuel: 101000 }, thrust: 340000, vr: 160, vref: 150,
  },
  // ---------------- CRJ family
  CRJ2: {
    name: 'Bombardier CRJ200', maker: 'Bombardier', icao: 'CRJ2', cat: 'regional', cockpit: 'bombardier', base: 'CRJ9',
    L: 26.77, span: 21.21, wingArea: 48.35, rootChord: 3.9, kinkChord: 2.6, tipChord: 0.9, wingS: 0.5, wingtip: 'crj', wingtipH: 1.1,
    engines: { n: 2, type: 'rear', model: 'CF34-3B1', fan: 1.1, nacD: 1.35, nacL: 3.3, s: 0.76, drop: -0.3, side: 2.4, blades: 28, chevrons: false, color: 'grey' },
    htail: { span: 6.35, root: 2.2, tip: 1.1, sweep: 33, dihedral: 0, s: 0.97, z: 0, ttail: true },
    vtail: { h: 3.9, root: 4.8, tip: 2.4, sweep: 42, s: 0.83 },
    gear: { type: 'twin', track: 3.2, wb: 11.4, gearH: 2.25, noseS: 3.1, mainWheels: 2, wheelD: 0.8 },
    doors: [paxDoor('L1', 'L', 3.2, 0.86, 1.78), paxDoor('R1', 'R', 3.2, 0.6, 1.2), paxDoor('R2', 'R', 18.4, 0.6, 1.0), cargoDoor('AFT', 21.0, 0.9, 0.95, 120)],
    windows: { s0: 4.4, s1: 19.6, pitch: 0.508, skip: [[12.4, 13.2]] },
    mass: { empty: 13740, mtow: 24040, fuel: 6490 }, thrust: 41000, vr: 140, vref: 138,
  },
  CRJ7: {
    name: 'Bombardier CRJ700', maker: 'Bombardier', icao: 'CRJ7', cat: 'regional', cockpit: 'bombardier', base: 'CRJ9',
    L: 32.51, span: 23.24, wingArea: 68.6,
    gear: { type: 'twin', track: 4.1, wb: 14.35, gearH: 2.45, noseS: 3.1, mainWheels: 2, wheelD: 0.9 },
    doors: [paxDoor('L1', 'L', 3.2, 0.86, 1.78), paxDoor('R1', 'R', 3.2, 0.6, 1.2), paxDoor('R2', 'R', 22.2, 0.6, 1.2), cargoDoor('AFT', 25.6, 0.9, 0.95, 120)],
    windows: { s0: 4.4, s1: 23.2, pitch: 0.508, skip: [[15.0, 15.8]] },
    mass: { empty: 19730, mtow: 34020, fuel: 8890 }, thrust: 61300, vr: 138, vref: 132,
  },
  CRJX: {
    name: 'Bombardier CRJ1000', maker: 'Bombardier', icao: 'CRJX', cat: 'regional', cockpit: 'bombardier', base: 'CRJ9',
    L: 39.13, span: 26.18, wingArea: 77.4,
    gear: { type: 'twin', track: 4.1, wb: 19.6, gearH: 2.5, noseS: 3.1, mainWheels: 2, wheelD: 0.92 },
    doors: [paxDoor('L1', 'L', 3.2, 0.86, 1.78), paxDoor('R1', 'R', 3.2, 0.6, 1.2), paxDoor('R2', 'R', 28.0, 0.6, 1.2), cargoDoor('AFT', 31.8, 0.9, 0.95, 120)],
    windows: { s0: 4.4, s1: 29.4, pitch: 0.508, skip: [[18.4, 19.2]] },
    mass: { empty: 23190, mtow: 41640, fuel: 8900 }, thrust: 63400, vr: 145, vref: 140,
  },
  // ---------------- Turboprops
  DHC6: {
    name: 'De Havilland DHC-6 Twin Otter', maker: 'De Havilland', icao: 'DHC6', cat: 'turboprop', cockpit: 'dash8',
    L: 15.77, span: 19.81, D: 1.62, H: 1.8, height: 5.94, wingArea: 39.0, sweep: 0, dihedral: 2,
    rootChord: 1.98, kinkChord: 1.98, tipChord: 1.9, kink: 0.5, wingS: 0.27, wingZ: 0.9, tc: [0.16, 0.15],
    wingtip: 'none', wingtipH: 0, highWing: true, struts: { eta: 0.46 },
    nose: { len: 1.5, droop: 0.22, style: 'q400' }, tail: { len: 3.4, up: 0.4 },
    engines: { n: 2, type: 'turboprop', model: 'PT6A-34', propD: 2.59, nacD: 0.72, nacL: 3.4, pos: [0.3], drop: 0.05, fwd: 1.9, blades: 3, color: 'livery' },
    htail: { span: 6.3, root: 1.55, tip: 1.25, sweep: 2, dihedral: 0, s: 0.93, z: 0.35 },
    vtail: { h: 2.7, root: 2.5, tip: 1.2, sweep: 26, s: 0.86, dorsal: true },
    gear: { type: 'sponson', fixed: true, track: 3.71, wb: 4.55, gearH: 1.15, noseS: 1.5, mainWheels: 2, wheelD: 0.72 },
    doors: [paxDoor('L1', 'L', 10.6, 1.2, 1.3, 92), paxDoor('R1', 'R', 3.1, 0.7, 1.1, 85), cargoDoor('FWD', 1.0, 0.7, 0.5, 100)],
    windows: { s0: 4.3, s1: 10.0, pitch: 0.92, skip: [], big: true },
    mass: { empty: 3360, mtow: 5670, fuel: 1150 }, thrust: 10500, prop: true, vr: 70, vref: 75, ceiling: 25000, vmo: 170, mmo: 0.4,
    cg: 0.35, lnav: true, vnav: false,
  },
  AT76: {
    name: 'ATR 72-600', maker: 'ATR', icao: 'AT76', cat: 'turboprop', cockpit: 'dash8',
    L: 27.17, span: 27.05, D: 2.57, H: 2.57, height: 7.65, wingArea: 61, sweep: 3, dihedral: 2.5,
    rootChord: 2.57, kinkChord: 2.3, tipChord: 1.4, kink: 0.35, wingS: 0.42, wingZ: 0.82, tc: [0.18, 0.13],
    wingtip: 'none', wingtipH: 0, highWing: true,
    leadingEdgeBoot: true,
    nose: { len: 1.7, droop: 0.3, style: 'q400' }, tail: { len: 4.0, up: 0.45 },
    engines: { n: 2, type: 'turboprop', model: 'PW127M', propD: 3.93, nacD: 1.0, nacL: 5.2, pos: [0.3], drop: 0.25, fwd: 2.6, blades: 6, color: 'livery' },
    htail: { span: 7.3, root: 2.2, tip: 1.3, sweep: 10, dihedral: 0, s: 0.97, z: 0, ttail: true },
    vtail: { h: 4.8, root: 4.6, tip: 2.4, sweep: 33, s: 0.83, dorsal: true },
    gear: { type: 'sponson', track: 4.1, wb: 10.77, gearH: 2.3, noseS: 2.4, mainWheels: 2, wheelD: 0.85 },
    doors: [paxDoor('L1', 'L', 22.6, 0.72, 1.75), paxDoor('R1', 'R', 22.6, 0.72, 1.4), cargoDoor('FWD', 4.4, 1.27, 1.53, 95)],
    windows: { s0: 5.8, s1: 21.6, pitch: 0.76, skip: [], big: true },
    mass: { empty: 13500, mtow: 23000, fuel: 5000 }, thrust: 36000, prop: true, vr: 105, vref: 110, ceiling: 25000, vmo: 250, mmo: 0.55,
    cg: 0.43, lnav: true, vnav: false,
  },
  // ---------------- Business jets
  GLF6: {
    name: 'Gulfstream G650ER', maker: 'Gulfstream', icao: 'GLF6', cat: 'bizjet', cockpit: 'bizjet',
    L: 30.41, span: 30.36, D: 2.6, H: 2.65, height: 7.82, wingArea: 119.2, sweep: 36, dihedral: 3,
    rootChord: 6.4, kinkChord: 3.6, tipChord: 1.2, kink: 0.3, wingS: 0.41, wingZ: -0.6, tc: [0.12, 0.09],
    wingtip: 'blended', wingtipH: 1.7,
    nose: { len: 1.9, droop: 0.3, style: 'crj' }, tail: { len: 4.2, up: 0.45 },
    engines: { n: 2, type: 'rear', model: 'BR725 A1-12', fan: 1.27, nacD: 1.6, nacL: 4.4, s: 0.74, drop: -0.35, side: 2.3, blades: 24, chevrons: false, color: 'grey' },
    htail: { span: 10.3, root: 2.7, tip: 1.1, sweep: 34, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 4.4, root: 5.4, tip: 2.4, sweep: 45, s: 0.82 },
    gear: { type: 'twin', track: 4.2, wb: 13.4, gearH: 2.3, noseS: 2.8, mainWheels: 2, wheelD: 0.85 },
    doors: [paxDoor('L1', 'L', 3.2, 0.9, 1.75), cargoDoor('AFT', 21.5, 0.8, 0.9, 120)],
    windows: { s0: 5.8, s1: 19.6, pitch: 1.1, skip: [], big: true, oval: true },
    mass: { empty: 24500, mtow: 47600, fuel: 20000 }, thrust: 75000, vr: 135, vref: 118, ceiling: 51000, vmo: 340, mmo: 0.925,
    cg: 0.5, lnav: true, vnav: true,
  },
  GL7T: {
    name: 'Bombardier Global 7500', maker: 'Bombardier', icao: 'GL7T', cat: 'bizjet', cockpit: 'bizjet', base: 'GLF6',
    L: 33.8, span: 31.8, D: 2.69, H: 2.74, wingArea: 102, sweep: 35,
    engines: { n: 2, type: 'rear', model: 'Passport 20', fan: 1.32, nacD: 1.66, nacL: 4.3, s: 0.75, drop: -0.35, side: 2.4, blades: 18, chevrons: false, color: 'grey' },
    gear: { type: 'twin', track: 4.3, wb: 15.6, gearH: 2.35, noseS: 2.9, mainWheels: 2, wheelD: 0.88 },
    doors: [paxDoor('L1', 'L', 3.2, 0.9, 1.75), cargoDoor('AFT', 24.6, 0.8, 0.9, 120)],
    windows: { s0: 5.8, s1: 22.8, pitch: 1.05, skip: [], big: true, oval: true },
    mass: { empty: 28000, mtow: 52300, fuel: 25600 }, thrust: 80000,
  },
  C68A: {
    name: 'Cessna Citation Latitude', maker: 'Cessna', icao: 'C68A', cat: 'bizjet', cockpit: 'bizjet',
    L: 18.97, span: 22.05, D: 2.06, H: 2.1, height: 6.38, wingArea: 50.4, sweep: 16, dihedral: 3,
    rootChord: 3.2, kinkChord: 2.3, tipChord: 1.0, kink: 0.3, wingS: 0.44, wingZ: -0.6, tc: [0.13, 0.1],
    wingtip: 'none', wingtipH: 0,
    nose: { len: 1.75, droop: 0.32, style: 'crj' }, tail: { len: 3.6, up: 0.45 },
    engines: { n: 2, type: 'rear', model: 'PW306D1', fan: 0.82, nacD: 1.06, nacL: 2.8, s: 0.73, drop: -0.3, side: 1.65, blades: 22, chevrons: false, color: 'grey' },
    htail: { span: 7.0, root: 1.7, tip: 0.9, sweep: 22, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 2.7, root: 3.1, tip: 1.6, sweep: 38, s: 0.83 },
    gear: { type: 'twin', track: 3.6, wb: 7.6, gearH: 1.6, noseS: 2.0, mainWheels: 2, wheelD: 0.62 },
    doors: [paxDoor('L1', 'L', 2.7, 0.8, 1.6)],
    windows: { s0: 4.2, s1: 12.6, pitch: 0.95, skip: [], big: true, oval: true },
    mass: { empty: 9700, mtow: 13970, fuel: 5200 }, thrust: 25700, vr: 110, vref: 110, ceiling: 45000, vmo: 305, mmo: 0.8,
    cg: 0.5, lnav: true, vnav: true,
  },
  LJ75: {
    name: 'Learjet 75 Liberty', maker: 'Bombardier', icao: 'LJ75', cat: 'bizjet', cockpit: 'bizjet', base: 'C68A',
    L: 17.68, span: 15.51, D: 1.75, H: 1.8, wingArea: 31.0, sweep: 13, rootChord: 2.8, kinkChord: 2.0, tipChord: 1.1,
    wingtip: 'canted', wingtipH: 1.1,
    engines: { n: 2, type: 'rear', model: 'TFE731-40BR', fan: 0.75, nacD: 0.96, nacL: 2.7, s: 0.74, drop: -0.25, side: 1.45, blades: 22, chevrons: false, color: 'grey' },
    htail: { span: 6.7, root: 1.6, tip: 0.8, sweep: 25, dihedral: 0, s: 0.96, z: 0, ttail: true },
    gear: { type: 'twin', track: 2.5, wb: 6.3, gearH: 1.35, noseS: 1.9, mainWheels: 2, wheelD: 0.6 },
    doors: [paxDoor('L1', 'L', 2.6, 0.7, 1.4)],
    windows: { s0: 3.9, s1: 11.0, pitch: 0.9, skip: [], big: true, oval: true },
    mass: { empty: 6200, mtow: 9752, fuel: 2700 }, thrust: 15600, vr: 120, vref: 118, ceiling: 51000, mmo: 0.81,
  },
  E55P: {
    name: 'Embraer Phenom 300E', maker: 'Embraer', icao: 'E55P', cat: 'bizjet', cockpit: 'bizjet', base: 'C68A',
    L: 15.64, span: 16.2, D: 1.7, H: 1.78, wingArea: 28.5, sweep: 10, rootChord: 2.6, kinkChord: 1.9, tipChord: 0.95,
    wingtip: 'canted', wingtipH: 0.9,
    engines: { n: 2, type: 'rear', model: 'PW535E1', fan: 0.73, nacD: 0.93, nacL: 2.6, s: 0.72, drop: -0.25, side: 1.38, blades: 22, chevrons: false, color: 'grey' },
    htail: { span: 6.0, root: 1.5, tip: 0.8, sweep: 28, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 2.3, root: 2.7, tip: 1.3, sweep: 40, s: 0.84 },
    gear: { type: 'twin', track: 2.9, wb: 5.8, gearH: 1.3, noseS: 1.6, mainWheels: 2, wheelD: 0.58 },
    doors: [paxDoor('L1', 'L', 2.4, 0.7, 1.35)],
    windows: { s0: 3.8, s1: 9.6, pitch: 0.9, skip: [], big: true, oval: true },
    mass: { empty: 5200, mtow: 8150, fuel: 2400 }, thrust: 15000, vr: 105, vref: 108, ceiling: 45000, mmo: 0.78,
  },
  // ---------------- More airliners
  A320: {
    name: 'Airbus A320ceo', maker: 'Airbus', icao: 'A320', cat: 'narrow', cockpit: 'airbus', base: 'A20N',
    wingtip: 'a320fence', wingtipH: 0.75, wingtipUpperH: 0.75, wingtipLowerH: 0.55,
    engines: { n: 2, type: 'turbofan', model: 'CFM56-5B4', fan: 1.73, nacD: 2.0, nacL: 3.9, pos: [0.33], drop: 1.05, fwd: 1.7, blades: 36, chevrons: false, color: 'livery' },
    mass: { empty: 42600, mtow: 78000, fuel: 18700 }, thrust: 120000,
  },
  B753: {
    name: 'Boeing 757-300', maker: 'Boeing', icao: 'B753', cat: 'narrow', cockpit: 'boeing', base: 'B752',
    L: 54.43,
    gear: { type: 'bogie4', track: 7.32, wb: 22.35, gearH: 4.4, noseS: 4.6, mainWheels: 4, wheelD: 1.12 },
    doors: [paxDoor('L1', 'L', 4.8, 0.84, 1.83), paxDoor('R1', 'R', 4.8, 0.84, 1.83), paxDoor('L2', 'L', 12.6, 0.84, 1.83), paxDoor('R2', 'R', 12.6, 0.84, 1.83), paxDoor('L4', 'L', 49.7, 0.84, 1.83), paxDoor('R4', 'R', 49.7, 0.84, 1.83), cargoDoor('FWD', 10.0, 1.4, 1.1), cargoDoor('AFT', 41.0, 1.4, 1.1)],
    windows: { s0: 6.3, s1: 51.0, pitch: 0.508, skip: [[12.0, 13.2], [25.0, 26.0], [49.0, 50.4]] },
    mass: { empty: 64450, mtow: 123600, fuel: 33800 }, thrust: 191000, vr: 150, vref: 140,
  },
  B712: {
    name: 'Boeing 717-200', maker: 'Boeing', icao: 'B712', cat: 'narrow', cockpit: 'boeing',
    L: 37.81, span: 28.45, D: 3.34, H: 3.61, height: 8.92, wingArea: 93, sweep: 24.5, dihedral: 3,
    rootChord: 6.6, kinkChord: 3.9, tipChord: 1.3, kink: 0.32, wingS: 0.42, wingZ: -0.62, tc: [0.13, 0.1],
    wingtip: 'none', wingtipH: 0,
    nose: { len: 1.9, droop: 0.3, style: 'crj' }, tail: { len: 3.4, up: 0.45 },
    engines: { n: 2, type: 'rear', model: 'BR715', fan: 1.47, nacD: 1.75, nacL: 4.6, s: 0.79, drop: -0.45, side: 2.95, blades: 24, chevrons: false, color: 'livery' },
    htail: { span: 12.24, root: 3.5, tip: 1.4, sweep: 30, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 5.0, root: 6.4, tip: 3.3, sweep: 44, s: 0.82 },
    gear: { type: 'twin', track: 5.0, wb: 17.6, gearH: 2.7, noseS: 3.1, mainWheels: 2, wheelD: 1.0 },
    doors: [paxDoor('L1', 'L', 3.6, 0.86, 1.83), paxDoor('R1', 'R', 3.6, 0.76, 1.52), cargoDoor('FWD', 9.0, 1.35, 1.27), cargoDoor('AFT', 26.0, 1.35, 1.27)],
    windows: { s0: 5.0, s1: 29.5, pitch: 0.508, skip: [[15.2, 16.2]] },
    mass: { empty: 31700, mtow: 54900, fuel: 11100 }, thrust: 82000, vr: 135, vref: 130, ceiling: 37000, vmo: 340, mmo: 0.82,
    cg: 0.5, lnav: true, vnav: true,
  },
  MD82: {
    name: 'McDonnell Douglas MD-82', maker: 'McDonnell Douglas', icao: 'MD82', cat: 'narrow', cockpit: 'boeing', base: 'B712',
    L: 45.06, span: 32.87, wingArea: 112.3, rootChord: 7.3, kinkChord: 4.3, tipChord: 1.4, wingS: 0.43,
    engines: { n: 2, type: 'rear', model: 'JT8D-217C', fan: 1.25, nacD: 1.6, nacL: 6.1, s: 0.8, drop: -0.45, side: 2.85, blades: 34, chevrons: false, color: 'livery' },
    gear: { type: 'twin', track: 5.08, wb: 22.07, gearH: 2.75, noseS: 3.1, mainWheels: 2, wheelD: 1.05 },
    doors: [paxDoor('L1', 'L', 3.6, 0.86, 1.83), paxDoor('R1', 'R', 3.6, 0.76, 1.52), cargoDoor('FWD', 9.5, 1.35, 1.27), cargoDoor('AFT', 31.5, 1.35, 1.27)],
    windows: { s0: 5.0, s1: 36.6, pitch: 0.508, skip: [[18.8, 19.8]] },
    mass: { empty: 35300, mtow: 67800, fuel: 17800 }, thrust: 89000, vr: 140, vref: 135,
  },
  MD88: {
    name: 'McDonnell Douglas MD-88', maker: 'McDonnell Douglas', icao: 'MD88', cat: 'narrow', cockpit: 'boeing', base: 'MD82',
    mass: { empty: 35400, mtow: 67800, fuel: 17800 },
  },
  MD90: {
    name: 'McDonnell Douglas MD-90', maker: 'McDonnell Douglas', icao: 'MD90', cat: 'narrow', cockpit: 'boeing', base: 'MD82',
    L: 46.5,
    engines: { n: 2, type: 'rear', model: 'V2525-D5', fan: 1.6, nacD: 1.95, nacL: 4.9, s: 0.8, drop: -0.5, side: 3.05, blades: 22, chevrons: false, color: 'livery' },
    gear: { type: 'twin', track: 5.09, wb: 23.5, gearH: 2.8, noseS: 3.1, mainWheels: 2, wheelD: 1.05 },
    windows: { s0: 5.0, s1: 38.0, pitch: 0.508, skip: [[19.4, 20.4]] },
    mass: { empty: 40000, mtow: 70760, fuel: 17800 }, thrust: 111000, vr: 145, vref: 138,
  },
  E145: {
    name: 'Embraer ERJ-145', maker: 'Embraer', icao: 'E145', cat: 'regional', cockpit: 'embraer',
    L: 29.87, span: 20.04, D: 2.28, H: 2.28, height: 6.76, wingArea: 51.2, sweep: 22.7, dihedral: 4,
    rootChord: 3.9, kinkChord: 2.6, tipChord: 1.0, kink: 0.35, wingS: 0.44, wingZ: -0.6, tc: [0.13, 0.1],
    wingtip: 'canted', wingtipH: 0.75,
    nose: { len: 2.1, droop: 0.32, style: 'embraer' }, tail: { len: 3.9, up: 0.45 },
    engines: { n: 2, type: 'rear', model: 'AE3007A1', fan: 0.98, nacD: 1.3, nacL: 3.3, s: 0.77, drop: -0.25, side: 2.0, blades: 24, chevrons: false, color: 'grey' },
    htail: { span: 7.55, root: 2.2, tip: 1.1, sweep: 30, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 3.4, root: 4.2, tip: 2.3, sweep: 40, s: 0.82 },
    gear: { type: 'twin', track: 4.1, wb: 14.45, gearH: 2.1, noseS: 3.0, mainWheels: 2, wheelD: 0.78 },
    doors: [paxDoor('L1', 'L', 3.3, 0.71, 1.73), paxDoor('R1', 'R', 3.3, 0.6, 1.2), cargoDoor('AFT', 24.0, 0.9, 1.0, 110)],
    windows: { s0: 4.6, s1: 22.6, pitch: 0.508, skip: [[13.0, 13.8]] },
    mass: { empty: 12100, mtow: 22000, fuel: 5100 }, thrust: 33000, vr: 130, vref: 125, ceiling: 37000, vmo: 320, mmo: 0.78,
    cg: 0.5, lnav: true, vnav: false,
  },
  // ---------------- More widebodies
  B772: {
    name: 'Boeing 777-200ER', maker: 'Boeing', icao: 'B772', cat: 'wide', cockpit: 'boeing', base: 'B77W',
    L: 63.73, span: 60.93, wingtip: 'raked', wingtipH: 0,
    engines: { n: 2, type: 'turbofan', model: 'Trent 895', fan: 2.8, nacD: 3.45, nacL: 6.8, pos: [0.31], drop: 1.6, fwd: 3.2, blades: 26, chevrons: false, color: 'livery' },
    gear: { type: 'bogie6', track: 10.97, wb: 25.88, gearH: 5.5, noseS: 8.0, mainWheels: 6, wheelD: 1.32 },
    doors: [paxDoor('L1', 'L', 7.3, 1.07, 1.88), paxDoor('R1', 'R', 7.3, 1.07, 1.88), paxDoor('L2', 'L', 18.8, 1.07, 1.88), paxDoor('R2', 'R', 18.8, 1.07, 1.88), paxDoor('L4', 'L', 44.6, 1.07, 1.88), paxDoor('L5', 'L', 55.6, 1.07, 1.88), paxDoor('R5', 'R', 55.6, 1.07, 1.88), cargoDoor('FWD', 15.0, 2.7, 1.7), cargoDoor('AFT', 44.0, 2.7, 1.7)],
    windows: { s0: 8.6, s1: 57.5, pitch: 0.533, skip: [[18.0, 19.7], [33.0, 34.4], [43.8, 45.4], [54.8, 56.4]] },
    mass: { empty: 138100, mtow: 297550, fuel: 137000 }, thrust: 417000, vr: 155, vref: 140,
  },
  B77L: {
    name: 'Boeing 777-200LR', maker: 'Boeing', icao: 'B77L', cat: 'wide', cockpit: 'boeing', base: 'B772',
    span: 64.8, wingtip: 'raked', wingtipH: 0,
    engines: { n: 2, type: 'turbofan', model: 'GE90-110B1', fan: 3.25, nacD: 3.9, nacL: 7.3, pos: [0.31], drop: 1.7, fwd: 3.4, blades: 22, chevrons: false, color: 'livery' },
    mass: { empty: 145150, mtow: 347450, fuel: 162000 }, thrust: 489000, vr: 160, vref: 145,
  },
  B763: {
    name: 'Boeing 767-300ER', maker: 'Boeing', icao: 'B763', cat: 'wide', cockpit: 'boeing', base: 'B763F', cargo: false,
    doors: [paxDoor('L1', 'L', 6.2, 0.86, 1.88), paxDoor('R1', 'R', 6.2, 0.86, 1.88), paxDoor('L2', 'L', 14.0, 0.86, 1.88), paxDoor('R2', 'R', 14.0, 0.86, 1.88), paxDoor('L4', 'L', 49.6, 0.86, 1.88), paxDoor('R4', 'R', 49.6, 0.86, 1.88), cargoDoor('FWD', 12.0, 1.78, 1.75), cargoDoor('AFT', 41.0, 1.78, 1.75)],
    windows: { s0: 7.5, s1: 51.0, pitch: 0.533, skip: [[13.4, 14.8], [27.0, 28.0], [48.8, 50.4]] },
    mass: { empty: 90000, mtow: 186880, fuel: 73400 },
  },
  B764: {
    name: 'Boeing 767-400ER', maker: 'Boeing', icao: 'B764', cat: 'wide', cockpit: 'boeing', base: 'B763',
    L: 61.37, span: 51.92, wingtip: 'raked', wingtipH: 0,
    nose: { style: 'boeing777' },
    gear: { type: 'bogie4', track: 9.3, wb: 26.0, gearH: 5.0, noseS: 6.3, mainWheels: 4, wheelD: 1.22 },
    doors: [paxDoor('L1', 'L', 6.2, 0.86, 1.88), paxDoor('R1', 'R', 6.2, 0.86, 1.88), paxDoor('L2', 'L', 14.0, 0.86, 1.88), paxDoor('R2', 'R', 14.0, 0.86, 1.88), paxDoor('L4', 'L', 56.0, 0.86, 1.88), paxDoor('R4', 'R', 56.0, 0.86, 1.88), cargoDoor('FWD', 12.0, 1.78, 1.75), cargoDoor('AFT', 46.0, 1.78, 1.75)],
    windows: { s0: 7.5, s1: 57.4, pitch: 0.533, skip: [[13.4, 14.8], [30.0, 31.0], [55.2, 56.8]] },
    mass: { empty: 103870, mtow: 204120, fuel: 91400 }, thrust: 282000, vr: 155, vref: 145,
  },
  A339: {
    name: 'Airbus A330-900neo', maker: 'Airbus', icao: 'A339', cat: 'wide', cockpit: 'airbus', base: 'A333',
    span: 64.0, wingtip: 'sharklet', wingtipH: 1.3,
    engines: { n: 2, type: 'turbofan', model: 'Trent 7000', fan: 2.84, nacD: 3.35, nacL: 6.1, pos: [0.33], drop: 1.5, fwd: 2.8, blades: 20, chevrons: false, color: 'livery' },
    mass: { empty: 135000, mtow: 251000, fuel: 110000 }, thrust: 324000,
  },
  A346: {
    name: 'Airbus A340-600', maker: 'Airbus', icao: 'A346', cat: 'wide', cockpit: 'airbus', base: 'A343',
    L: 75.36, span: 63.45, wingArea: 439.4, rootChord: 12.0, kinkChord: 7.4,
    engines: { n: 4, type: 'turbofan', model: 'Trent 556', fan: 2.47, nacD: 2.95, nacL: 5.9, pos: [0.3, 0.58], drop: 1.45, fwd: 2.7, blades: 26, chevrons: false, color: 'livery' },
    gear: { type: 'bogie4', track: 10.68, wb: 32.9, gearH: 5.4, noseS: 7.3, mainWheels: 4, wheelD: 1.37 },
    doors: [paxDoor('L1', 'L', 6.7, 1.07, 1.93), paxDoor('R1', 'R', 6.7, 1.07, 1.93), paxDoor('L2', 'L', 15.5, 1.07, 1.93), paxDoor('R2', 'R', 15.5, 1.07, 1.93), paxDoor('L4', 'L', 65.0, 1.07, 1.93), paxDoor('R4', 'R', 65.0, 1.07, 1.93), cargoDoor('FWD', 13.0, 2.7, 1.7), cargoDoor('AFT', 52.0, 2.7, 1.7)],
    windows: { s0: 8.0, s1: 66.2, pitch: 0.533, skip: [[14.7, 16.4], [38.0, 39.2], [64.2, 65.9]] },
    mass: { empty: 177800, mtow: 380000, fuel: 155000 }, thrust: 249000, vr: 165, vref: 150,
  },
  B748: {
    name: 'Boeing 747-8 Intercontinental', maker: 'Boeing', icao: 'B748', cat: 'jumbo', cockpit: 'boeing', base: 'B748F', cargo: false,
    nose: { hump: { s1: 37, h: 2.2 } },
    doors: [paxDoor('L1', 'L', 7.0, 1.07, 1.93), paxDoor('R1', 'R', 7.0, 1.07, 1.93), paxDoor('L2', 'L', 17.2, 1.07, 1.93), paxDoor('R2', 'R', 17.2, 1.07, 1.93), paxDoor('L5', 'L', 66.4, 1.07, 1.93), paxDoor('R5', 'R', 66.4, 1.07, 1.93), paxDoor('UD', 'L', 13.5, 0.9, 1.6, 30), cargoDoor('FWD', 14.0, 2.7, 1.7), cargoDoor('AFT', 52.0, 2.7, 1.7)],
    windows: { s0: 8.2, s1: 68.2, pitch: 0.533, skip: [[16.4, 18.1], [34.0, 35.2], [49.5, 50.7], [65.6, 67.3]], upper: true },
    mass: { empty: 220100, mtow: 447700, fuel: 193000 },
  },
  // ---------------- General aviation
  C172: {
    name: 'Cessna 172S Skyhawk', maker: 'Cessna', icao: 'C172', cat: 'ga', cockpit: 'bizjet',
    L: 8.28, span: 11.0, D: 1.12, H: 1.38, height: 2.72, wingArea: 16.2, sweep: 0, dihedral: 1.7,
    rootChord: 1.63, kinkChord: 1.63, tipChord: 1.13, kink: 0.4, wingS: 0.27, wingZ: 0.92, tc: [0.12, 0.12],
    wingtip: 'none', wingtipH: 0, highWing: true, struts: { eta: 0.55 },
    nose: { len: 1.75, droop: 0.1, style: 'ga', cowl: 0.5 }, tail: { len: 3.8, up: 0.3 },
    engines: { single: true, n: 1, type: 'turboprop', model: 'Lycoming IO-360-L2A', propD: 1.93, nacD: 0.6, nacL: 1.5, pos: [0], drop: 0, fwd: 0, blades: 2, color: 'livery' },
    htail: { span: 3.45, root: 1.2, tip: 0.85, sweep: 4, dihedral: 0, s: 0.9, z: 0.05 },
    vtail: { h: 1.5, root: 1.45, tip: 0.75, sweep: 36, s: 0.86, dorsal: true },
    gear: { type: 'sponson', fixed: true, spring: true, fairings: true, singleWheel: true, track: 2.53, wb: 1.65, gearH: 0.95, noseS: 0.85, mainWheels: 1, wheelD: 0.5 },
    doors: [paxDoor('L1', 'L', 2.75, 0.9, 1.0, 88), paxDoor('R1', 'R', 2.75, 0.9, 1.0, 88)],
    windows: { s0: 3.6, s1: 4.4, pitch: 0.8, skip: [], big: true },
    mass: { empty: 767, mtow: 1157, fuel: 145 }, thrust: 2700, prop: true, vr: 55, vref: 65, ceiling: 14000, vmo: 163, mmo: 0.26,
    cg: 0.3, lnav: true, vnav: false,
  },
  C208: {
    name: 'Cessna 208B Grand Caravan EX', maker: 'Cessna', icao: 'C208', cat: 'ga', cockpit: 'bizjet', base: 'C172',
    L: 12.67, span: 15.88, D: 1.6, H: 1.78, height: 4.53, wingArea: 25.96, dihedral: 3,
    rootChord: 1.98, kinkChord: 1.98, tipChord: 1.25, wingS: 0.28, struts: { eta: 0.5 },
    nose: { len: 1.9, droop: 0.1, style: 'ga', cowl: 0.62 }, tail: { len: 3.0, up: 0.35 },
    engines: { single: true, n: 1, type: 'turboprop', model: 'PT6A-140', propD: 2.69, nacD: 0.8, nacL: 2.0, pos: [0], drop: 0, fwd: 0, blades: 3, color: 'livery' },
    htail: { span: 6.25, root: 1.6, tip: 1.0, sweep: 6, dihedral: 0, s: 0.9, z: 0.05 },
    vtail: { h: 2.3, root: 2.2, tip: 1.0, sweep: 35, s: 0.86, dorsal: true },
    gear: { type: 'sponson', fixed: true, spring: true, singleWheel: true, track: 3.56, wb: 3.54, gearH: 1.15, noseS: 1.2, mainWheels: 1, wheelD: 0.66 },
    doors: [paxDoor('L1', 'L', 3.3, 0.6, 1.1, 85), paxDoor('R1', 'R', 3.3, 0.6, 1.1, 85), paxDoor('L2', 'L', 8.4, 1.25, 1.25, 92)],
    windows: { s0: 4.4, s1: 8.0, pitch: 0.75, skip: [], big: true },
    mass: { empty: 2145, mtow: 3995, fuel: 1010 }, thrust: 9800, vr: 70, vref: 80, ceiling: 25000, vmo: 175, mmo: 0.35,
  },
  SR22: {
    name: 'Cirrus SR22T', maker: 'Cirrus', icao: 'SR22', cat: 'ga', cockpit: 'bizjet',
    L: 7.92, span: 11.68, D: 1.27, H: 1.32, height: 2.71, wingArea: 13.5, sweep: 1, dihedral: 4.5,
    rootChord: 1.6, kinkChord: 1.3, tipChord: 0.75, kink: 0.4, wingS: 0.3, wingZ: -0.62, tc: [0.13, 0.11],
    wingtip: 'none', wingtipH: 0,
    nose: { len: 1.6, droop: 0.05, style: 'ga', cowl: 0.55 }, tail: { len: 3.3, up: 0.35 },
    engines: { single: true, n: 1, type: 'turboprop', model: 'Continental TSIO-550-K', propD: 1.98, nacD: 0.6, nacL: 1.5, pos: [0], drop: 0, fwd: 0, blades: 3, color: 'livery' },
    htail: { span: 3.9, root: 1.05, tip: 0.6, sweep: 6, dihedral: 4, s: 0.9, z: 0.1 },
    vtail: { h: 1.45, root: 1.4, tip: 0.6, sweep: 38, s: 0.86, dorsal: true },
    gear: { type: 'sponson', fixed: true, spring: true, fairings: true, singleWheel: true, track: 3.3, wb: 2.0, gearH: 0.95, noseS: 0.9, mainWheels: 1, wheelD: 0.52 },
    doors: [paxDoor('L1', 'L', 2.9, 0.95, 1.0, 70), paxDoor('R1', 'R', 2.9, 0.95, 1.0, 70)],
    windows: { s0: 3.9, s1: 4.6, pitch: 0.7, skip: [], big: true },
    mass: { empty: 1045, mtow: 1633, fuel: 250 }, thrust: 4400, prop: true, vr: 70, vref: 80, ceiling: 25000, vmo: 200, mmo: 0.34,
    cg: 0.32, lnav: true, vnav: false,
  },
  PA28: {
    name: 'Piper PA-28-181 Archer', maker: 'Piper', icao: 'P28A', cat: 'ga', cockpit: 'bizjet', base: 'SR22',
    L: 7.25, span: 10.8, D: 1.12, H: 1.25, height: 2.22, wingArea: 15.8, sweep: 0, dihedral: 7,
    rootChord: 1.6, kinkChord: 1.6, tipChord: 1.1, kink: 0.45, wingS: 0.3,
    engines: { single: true, n: 1, type: 'turboprop', model: 'Lycoming O-360-A4M', propD: 1.88, nacD: 0.6, nacL: 1.5, pos: [0], drop: 0, fwd: 0, blades: 2, color: 'livery' },
    htail: { span: 3.92, root: 0.76, tip: 0.76, sweep: 0, dihedral: 0, s: 0.9, z: 0.05 },
    vtail: { h: 1.4, root: 1.3, tip: 0.6, sweep: 40, s: 0.86, dorsal: true },
    gear: { type: 'sponson', fixed: true, spring: true, fairings: true, singleWheel: true, track: 3.05, wb: 2.0, gearH: 0.9, noseS: 0.9, mainWheels: 1, wheelD: 0.5 },
    doors: [paxDoor('R1', 'R', 2.9, 0.9, 0.95, 72)],
    mass: { empty: 750, mtow: 1157, fuel: 140 }, thrust: 2600, vr: 60, vref: 66, ceiling: 14000, vmo: 154, mmo: 0.25,
  },
  BE58: {
    name: 'Beechcraft G58 Baron', maker: 'Beechcraft', icao: 'BE58', cat: 'ga', cockpit: 'bizjet',
    L: 9.09, span: 11.53, D: 1.3, H: 1.38, height: 2.97, wingArea: 18.5, sweep: 1, dihedral: 6,
    rootChord: 2.1, kinkChord: 1.7, tipChord: 1.05, kink: 0.35, wingS: 0.3, wingZ: -0.6, tc: [0.15, 0.12],
    wingtip: 'none', wingtipH: 0,
    nose: { len: 1.8, droop: 0.2, style: 'crj' }, tail: { len: 3.3, up: 0.4 },
    engines: { n: 2, type: 'turboprop', model: 'Continental IO-550-C', propD: 1.98, nacD: 0.72, nacL: 2.7, pos: [0.4], drop: -0.12, fwd: 1.45, blades: 3, color: 'livery' },
    htail: { span: 4.85, root: 1.25, tip: 0.75, sweep: 8, dihedral: 6, s: 0.9, z: 0.1 },
    vtail: { h: 1.65, root: 1.6, tip: 0.75, sweep: 38, s: 0.86, dorsal: true },
    gear: { type: 'twin', singleWheel: true, noDoors: true, track: 2.92, wb: 2.4, gearH: 1.0, noseS: 1.0, mainWheels: 1, wheelD: 0.55 },
    doors: [paxDoor('R1', 'R', 3.0, 0.9, 0.95, 72), paxDoor('R2', 'R', 5.0, 1.15, 1.0, 85)],
    windows: { s0: 4.2, s1: 6.2, pitch: 0.7, skip: [], big: true },
    mass: { empty: 1650, mtow: 2495, fuel: 560 }, thrust: 4300, prop: true, vr: 85, vref: 95, ceiling: 20700, vmo: 223, mmo: 0.36,
    cg: 0.33, lnav: true, vnav: false,
  },
  PC12: {
    name: 'Pilatus PC-12 NGX', maker: 'Pilatus', icao: 'PC12', cat: 'ga', cockpit: 'bizjet',
    L: 14.4, span: 16.28, D: 1.6, H: 1.75, height: 4.26, wingArea: 25.8, sweep: 1, dihedral: 5,
    rootChord: 2.2, kinkChord: 1.75, tipChord: 1.0, kink: 0.35, wingS: 0.36, wingZ: -0.58, tc: [0.16, 0.12],
    wingtip: 'canted', wingtipH: 0.55,
    nose: { len: 2.2, droop: 0.1, style: 'ga', cowl: 0.58 }, tail: { len: 3.6, up: 0.4 },
    engines: { single: true, n: 1, type: 'turboprop', model: 'PT6E-67XP', propD: 2.67, nacD: 0.8, nacL: 2.0, pos: [0], drop: 0, fwd: 0, blades: 5, color: 'livery' },
    htail: { span: 5.2, root: 1.4, tip: 0.8, sweep: 12, dihedral: 0, s: 0.96, z: 0, ttail: true },
    vtail: { h: 2.5, root: 2.6, tip: 1.6, sweep: 32, s: 0.86, dorsal: true },
    gear: { type: 'twin', singleWheel: true, noDoors: true, track: 4.5, wb: 5.26, gearH: 1.2, noseS: 1.5, mainWheels: 1, wheelD: 0.62 },
    doors: [paxDoor('L1', 'L', 4.2, 0.6, 1.2, 86), paxDoor('L2', 'L', 10.6, 1.32, 1.35, 92)],
    windows: { s0: 5.4, s1: 10.0, pitch: 0.75, skip: [], big: true },
    mass: { empty: 2850, mtow: 4740, fuel: 1220 }, thrust: 11000, prop: true, vr: 85, vref: 85, ceiling: 30000, vmo: 240, mmo: 0.48,
    cg: 0.38, lnav: true, vnav: false,
  },
};

// Resolve inheritance
for (const k of Object.keys(TYPES)) {
  const t = TYPES[k];
  t.id = k;
  if (t.base) {
    const b = TYPES[t.base];
    for (const p of Object.keys(b)) if (t[p] === undefined) t[p] = b[p];
    // nested merges
    t.nose = { ...b.nose, ...(t.nose || {}) };
    t.tail = { ...b.tail, ...(t.tail || {}) };
    t.mass = { ...b.mass, ...(t.mass || {}) };
  }
  t.cargo = !!t.cargo;
}


// ---------------------------------------------------------------- additional aircraft families
// The expanded catalogue reuses the proven family geometry and overrides the
// dimensions, engines, mass and performance that distinguish each subtype.
function defineVariant(id, baseId, name, overrides = {}) {
  const base = TYPES[baseId];
  if (!base) throw new Error('Missing base aircraft ' + baseId + ' for ' + id);
  const variant = {
    ...base, ...overrides, id, baseId, name, icao: id,
    nose: { ...base.nose, ...(overrides.nose || {}) },
    tail: { ...base.tail, ...(overrides.tail || {}) },
    engines: {
      ...base.engines, ...(overrides.engines || {}),
      pos: [...(overrides.engines?.pos || base.engines?.pos || [])],
    },
    htail: base.htail ? { ...base.htail, ...(overrides.htail || {}) } : base.htail,
    vtail: base.vtail ? { ...base.vtail, ...(overrides.vtail || {}) } : base.vtail,
    gear: base.gear ? { ...base.gear, ...(overrides.gear || {}) } : base.gear,
    mass: base.mass ? { ...base.mass, ...(overrides.mass || {}) } : base.mass,
    tc: overrides.tc ? [...overrides.tc] : (base.tc ? [...base.tc] : base.tc),
    windows: overrides.windows
      ? { ...overrides.windows, skip: [...(overrides.windows.skip || [])] }
      : (base.windows ? { ...base.windows, skip: [...(base.windows.skip || [])] } : base.windows),
    doors: overrides.doors
      ? overrides.doors.map((door) => ({ ...door }))
      : (base.doors || []).map((door) => ({ ...door })),
  };
  TYPES[id] = variant;
}

defineVariant('A318', 'A20N', 'Airbus A318-100', {
  L: 31.44, span: 34.10, wingArea: 122.6, rootChord: 6.1, kinkChord: 3.9, tipChord: 1.5,
  wingtip: 'a320fence', wingtipH: 0.75, wingtipUpperH: 0.75, wingtipLowerH: 0.55,
  mass: { empty: 39500, mtow: 68000, fuel: 24210 }, thrust: 97000, vr: 135, vref: 130,
  gear: { wb: 10.3, gearH: 3.55 }, tail: { len: 2.8 },
});
defineVariant('A19N', 'A20N', 'Airbus A319neo', {
  L: 33.84, span: 35.8, mass: { empty: 42100, mtow: 75500, fuel: 23860 },
  thrust: 120000, vr: 140, vref: 132, gear: { wb: 12.9 },
});
defineVariant('A321', 'A21N', 'Airbus A321ceo', {
  L: 44.51, span: 34.10, mass: { empty: 48000, mtow: 93500, fuel: 23900 },
  thrust: 147000, vr: 148, vref: 140,
  engines: { model: 'CFM56-5B3', fan: 1.73, nacD: 2.05, nacL: 3.8, drop: 1.0, fwd: 2.25, blades: 24 },
});
defineVariant('A338', 'A333', 'Airbus A330-800neo', {
  L: 58.82, span: 64.0, wingArea: 361.6, mass: { empty: 135500, mtow: 251000, fuel: 139000 },
  thrust: 320000, vr: 150, vref: 140, engines: { model: 'Trent 7000-72', fan: 2.84, nacD: 3.45, nacL: 5.9, blades: 20 },
});
defineVariant('A345', 'A343', 'Airbus A340-500', {
  L: 67.93, span: 63.45, wingArea: 437, mass: { empty: 170000, mtow: 372000, fuel: 214000 },
  thrust: 249000, vr: 158, vref: 147, ceiling: 41450, engines: { model: 'Trent 556', n: 4, pos: [0.34, 0.67], fan: 2.55, nacD: 3.08, nacL: 5.8, blades: 26 },
});
defineVariant('A35U', 'A359', 'Airbus A350-900ULR', {
  L: 66.8, span: 64.75, mass: { empty: 142400, mtow: 280000, fuel: 165000 },
  thrust: 374000, vr: 150, vref: 140, ceiling: 43100,
});
defineVariant('B778', 'B77W', 'Boeing 777-8', {
  L: 69.8, span: 71.8, wingArea: 516.7, rootChord: 13.1, kinkChord: 8.1, tipChord: 2.0,
  mass: { empty: 170000, mtow: 351500, fuel: 197000 }, thrust: 490000, vr: 160, vref: 148,
  engines: { model: 'GE9X-105B', fan: 3.4, nacD: 4.1, nacL: 7.4, blades: 16 },
});
defineVariant('B735', 'B738', 'Boeing 737-500', {
  L: 31.01, span: 28.88, wingArea: 105.4, mass: { empty: 31300, mtow: 60550, fuel: 20100 },
  thrust: 89000, vr: 137, vref: 133, engines: { model: 'CFM56-3B1', fan: 1.52, nacD: 1.86, nacL: 3.45, blades: 24 },
});
defineVariant('BCS1', 'BCS3', 'Airbus A220-100', {
  L: 35.0, span: 35.1, wingArea: 112.3, mass: { empty: 35500, mtow: 63500, fuel: 21000 },
  thrust: 84000, vr: 135, vref: 128, gear: { wb: 12.0 },
});
defineVariant('E75E', 'E175', 'Embraer E175-E2', {
  L: 32.4, span: 31.0, mass: { empty: 22_500, mtow: 46_000, fuel: 13_000 },
  thrust: 67_000, vr: 125, vref: 120, engines: { model: 'PW1715G', fan: 1.35, nacD: 1.65, nacL: 3.1, blades: 22 },
});
defineVariant('E90E', 'E190', 'Embraer E190-E2', {
  L: 36.24, span: 33.72, mass: { empty: 34_000, mtow: 56_400, fuel: 13_690 },
  thrust: 78_000, vr: 132, vref: 124, engines: { model: 'PW1919G', fan: 1.48, nacD: 1.78, nacL: 3.3, blades: 22 },
});
defineVariant('E95E', 'E195', 'Embraer E195-E2', {
  L: 41.5, span: 35.12, mass: { empty: 35_300, mtow: 62_500, fuel: 13_690 },
  thrust: 2 * 78_000, vr: 135, vref: 127, engines: { model: 'PW1921G', fan: 1.48, nacD: 1.78, nacL: 3.3, blades: 22 },
});
defineVariant('AT46', 'AT76', 'ATR 42-600', {
  L: 22.67, span: 24.57, wingArea: 54.5, mass: { empty: 11_250, mtow: 18_600, fuel: 4_500 },
  thrust: 36_000, vr: 105, vref: 100, engines: { model: 'PW127M', propD: 3.93, nacD: 1.4, nacL: 2.4, n: 2, blades: 6 },
});
defineVariant('CRJ5', 'CRJ7', 'Bombardier CRJ550', {
  L: 32.3, span: 23.2, mass: { empty: 21_500, mtow: 38_330, fuel: 9_800 },
  thrust: 2 * 58_000, vr: 125, vref: 118,
});

// Freighter conversions and dedicated cargo variants.
defineVariant('A30F', 'A332', 'Airbus A300-600F', {
  L: 54.08, span: 44.84, D: 5.64, H: 5.64, height: 16.6,
  wingArea: 260, sweep: 28.8, rootChord: 10.6, kinkChord: 6.8, tipChord: 2.0,
  mass: { empty: 89_000, mtow: 170_500, fuel: 68_000 }, thrust: 249_000, cargo: true,
  engines: { n: 2, model: 'CF6-80C2', fan: 2.46, nacD: 2.95, nacL: 5.3, blades: 26 },
  doors: [mainDeck('MDC', 28.0, 3.6, 2.7), cargoDoor('FWD', 13.0, 2.7, 1.7), cargoDoor('AFT', 39.0, 2.7, 1.7)],
  windows: { s0: 8.0, s1: 9.0, pitch: 0.55, skip: [] },
});
defineVariant('A31F', 'A332', 'Airbus A310-300F', {
  L: 46.66, span: 43.9, D: 5.64, H: 5.64, height: 15.8,
  wingArea: 219, sweep: 28, rootChord: 10.2, kinkChord: 6.5, tipChord: 1.9,
  mass: { empty: 72_400, mtow: 164_000, fuel: 75_000 }, thrust: 240_000, cargo: true,
  engines: { n: 2, model: 'CF6-80C2', fan: 2.4, nacD: 2.9, nacL: 5.1, blades: 24 },
  doors: [mainDeck('MDC', 23.0, 3.5, 2.65), cargoDoor('FWD', 11.5, 2.5, 1.65), cargoDoor('AFT', 34.0, 2.5, 1.65)],
  windows: { s0: 8.0, s1: 9.0, pitch: 0.55, skip: [] },
});
defineVariant('A21F', 'A321', 'Airbus A321P2F', {
  cargo: true, mass: { empty: 49_500, mtow: 93_000, fuel: 23_000 },
  doors: [cargoDoor('FWD', 10.8, 2.9, 2.2), mainDeck('MDC', 24.0, 3.4, 2.45), cargoDoor('AFT', 33.0, 2.4, 1.8)],
  windows: { s0: 6.2, s1: 7.2, pitch: 0.533, skip: [] },
});
defineVariant('A332F', 'A332', 'Airbus A330-200F', {
  cargo: true, L: 58.82, mass: { empty: 119_600, mtow: 233_000, fuel: 97_500 },
  doors: [mainDeck('MDC', 34.0, 3.7, 2.8), cargoDoor('FWD', 13.0, 2.7, 1.7), cargoDoor('AFT', 44.0, 2.7, 1.7)],
  windows: { s0: 8.0, s1: 9.0, pitch: 0.55, skip: [] },
});
defineVariant('B738F', 'B738', 'Boeing 737-800BCF', {
  cargo: true, mass: { empty: 42_500, mtow: 79_000, fuel: 20_800 },
  doors: [mainDeck('MDC', 20.0, 3.4, 2.5), cargoDoor('FWD', 9.5, 1.8, 1.5), cargoDoor('AFT', 27.0, 1.8, 1.5)],
  windows: { s0: 5.8, s1: 7.0, pitch: 0.508, skip: [] },
});
defineVariant('B752F', 'B752', 'Boeing 757-200PF', {
  cargo: true, mass: { empty: 58_000, mtow: 115_700, fuel: 43_400 },
  doors: [mainDeck('MDC', 22.0, 3.5, 2.6), cargoDoor('FWD', 11.0, 2.0, 1.7), cargoDoor('AFT', 36.0, 2.0, 1.7)],
  windows: { s0: 6.0, s1: 7.0, pitch: 0.54, skip: [] },
});
defineVariant('B744F', 'B744', 'Boeing 747-400F', {
  L: 70.66, span: 64.4, mass: { empty: 178_800, mtow: 396_900, fuel: 216_840 },
  thrust: 264_000, cargo: true,
  engines: { n: 4, model: 'CF6-80C2B5F', fan: 2.54, nacD: 3.12, nacL: 5.8, pos: [0.38, 0.66], blades: 24 },
  doors: [
    { name: 'NOSE', side: 'C', s: 0, w: 0, h: 0, a: 0, kind: 'nose' },
    mainDeck('MDC', 57.0, 3.4, 3.1, 66), cargoDoor('FWD', 14.0, 2.7, 1.7),
    cargoDoor('AFT', 47.0, 2.7, 1.7), paxDoor('UD', 'L', 13.5, 0.9, 1.6, 30),
  ],
  windows: { s0: 10.0, s1: 12.0, pitch: 0.533, skip: [], upper: true },
});
defineVariant('B762F', 'B763F', 'Boeing 767-200F', {
  L: 48.51, span: 47.57, mass: { empty: 79_400, mtow: 179_170, fuel: 73_000 },
});
defineVariant('M11F', 'MD82', 'McDonnell Douglas MD-11F', {
  cargo: true,
  L: 61.2, span: 51.7, D: 6.0, H: 6.0, height: 17.6, wingArea: 338,
  sweep: 35, dihedral: 5.5, rootChord: 10.7, kinkChord: 7.0, tipChord: 2.0,
  kink: 0.32, wingS: 0.39, wingZ: -0.58, tc: [0.15, 0.105],
  wingSurfaceFamily: 'B763F',
  nose: { len: 1.8, droop: 0.26, style: 'boeing767' },
  tail: { len: 3.4, up: 0.55 },
  htail: { span: 19.0, root: 5.8, tip: 2.0, sweep: 36, dihedral: 5, s: 0.86, z: 0.2 },
  vtail: { h: 9.2, root: 10.0, tip: 3.2, sweep: 42, s: 0.79 },
  gear: {
    type: 'bogie6', track: 10.6, wb: 25.0, gearH: 5.15, noseS: 7.4,
    mainWheels: 6, wheelD: 1.3, centerBogie: true, centerGearAft: 3.0,
  },
  mass: { empty: 132_000, mtow: 286_000, fuel: 106_500 }, thrust: 270_000,
  engines: {
    n: 3, type: 'turbofan', model: 'GE CF6-80C2D1F', fan: 2.54, nacD: 3.0,
    nacL: 5.4, pos: [0.34], drop: 1.35, fwd: 2.8, tailMounted: true,
    tailS: 0.83, blades: 24,
  },
  doors: [
    paxDoor('L1', 'L', 7.2, 1.0, 1.9), paxDoor('R1', 'R', 7.2, 1.0, 1.9),
    mainDeck('MDC', 38.0, 3.7, 2.8), cargoDoor('FWD', 14.0, 2.7, 1.7),
    cargoDoor('AFT', 45.0, 2.7, 1.7),
  ],
  windows: { s0: 8.4, s1: 10.0, pitch: 0.55, skip: [] },
});
defineVariant('AT76F', 'AT76', 'ATR 72-600F', {
  cargo: true, mass: { empty: 13_200, mtow: 23_000, fuel: 5_000 },
  doors: [cargoDoor('FWD', 7.2, 1.8, 1.4), cargoDoor('AFT', 17.8, 1.7, 1.3)],
  windows: { s0: 5.0, s1: 6.0, pitch: 0.55, skip: [] },
});

export const AIRLINES = [
  { id: 'AER', name: 'Aerisia Airways', call: 'AERISIA', top: '#ffffff', belly: '#d6dbe0', cheat: '#0b3b74', cheat2: '#d9a521', tail: '#0b3b74', tail2: '#d9a521', engine: '#0b3b74', logo: 'wing', font: 'serif' },
  { id: 'MRD', name: 'Meridian Air', call: 'MERIDIAN', top: '#ffffff', belly: '#ffffff', cheat: '#c1121f', cheat2: '#1d2d44', tail: '#c1121f', tail2: '#ffffff', engine: '#c1121f', logo: 'sun', font: 'sans' },
  { id: 'CST', name: 'Coastline', call: 'COASTLINE', top: '#f6f8fa', belly: '#0f6c8a', cheat: '#18a0b5', cheat2: '#f2c14e', tail: '#0f6c8a', tail2: '#18a0b5', engine: '#f6f8fa', logo: 'wave', font: 'sans' },
  { id: 'HJT', name: 'Halcyon Jet', call: 'HALCYON', top: '#1b1f3b', belly: '#1b1f3b', cheat: '#e98a15', cheat2: '#ffffff', tail: '#e98a15', tail2: '#1b1f3b', engine: '#1b1f3b', logo: 'bird', font: 'sans' },
  { id: 'SBR', name: 'SkyBridge Regional', call: 'SKYBRIDGE', top: '#ffffff', belly: '#9aa5b1', cheat: '#2d6a4f', cheat2: '#95d5b2', tail: '#2d6a4f', tail2: '#95d5b2', engine: '#ffffff', logo: 'arc', font: 'sans' },
  { id: 'NGT', name: 'Northgate Airlines', call: 'NORTHGATE', top: '#ffffff', belly: '#ffffff', cheat: '#5a189a', cheat2: '#9d4edd', tail: '#5a189a', tail2: '#e0aaff', engine: '#5a189a', logo: 'star', font: 'sans' },
  { id: 'AFR', name: 'AeroFreight', call: 'AEROFREIGHT', top: '#ffffff', belly: '#ffffff', cheat: '#ff6b00', cheat2: '#3a3a3a', tail: '#3a3a3a', tail2: '#ff6b00', engine: '#ffffff', logo: 'box', font: 'sans', cargo: true },
  { id: 'GLC', name: 'Globe Cargo', call: 'GLOBE', top: '#f3f3f3', belly: '#c9c9c9', cheat: '#004e89', cheat2: '#ffd23f', tail: '#004e89', tail2: '#ffd23f', engine: '#004e89', logo: 'globe', font: 'sans', cargo: true },
  // ---- tropical & island carriers
  { id: 'ISA', name: 'Isla Azul', call: 'ISLA AZUL', style: 'tropic', top: '#ffffff', belly: '#ffffff', cheat: '#0077b6', cheat2: '#00b4d8', tail: '#0077b6', tail2: '#48cae4', tail3: '#caf0f8', tailStyle: 'sunset', engine: '#0077b6', logo: 'turtle', font: 'sans' },
  { id: 'PLM', name: 'Palm Coast Air', call: 'PALM COAST', style: 'tropic', top: '#ffffff', belly: '#ffffff', cheat: '#2a9d8f', cheat2: '#e9c46a', tail: '#264653', tail2: '#2a9d8f', tail3: '#e9c46a', tailStyle: 'sunset', engine: '#264653', logo: 'palm', font: 'sans' },
  { id: 'HBS', name: 'Hibiscus Airways', call: 'HIBISCUS', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#d62f6f', cheat2: '#ffb703', tail: '#d62f6f', tail2: '#ffb703', engine: '#d62f6f', logo: 'hibiscus', font: 'serif' },
  { id: 'CRL', name: 'Coral Wings', call: 'CORAL', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#ff7f50', cheat2: '#ffd6a5', tail: '#ff7f50', tail2: '#ffffff', engine: '#ffffff', logo: 'feather', font: 'sans' },
  { id: 'SUN', name: 'Sunset Island Air', call: 'SUNSET', style: 'tropic', top: '#fffdf7', belly: '#fffdf7', cheat: '#f77f00', cheat2: '#d62828', tail: '#fcbf49', tail2: '#f77f00', tail3: '#d62828', tailStyle: 'sunset', engine: '#d62828', logo: 'sun', font: 'sans' },
  { id: 'LAG', name: 'Laguna Express', call: 'LAGUNA', style: 'stripe', top: '#ffffff', belly: '#e9f5f9', cheat: '#03989e', cheat2: '#f4a261', tail: '#03989e', tail2: '#f4a261', tailStyle: 'split', engine: '#03989e', logo: 'wave', font: 'sans' },
  { id: 'MNG', name: 'Mango Air', call: 'MANGO', style: 'euro', top: '#ffffff', belly: '#ffffff', cheat: '#f4a300', cheat2: '#2b9348', tail: '#f4a300', tail2: '#2b9348', tailStyle: 'split', engine: '#f4a300', logo: 'leaf', font: 'sans' },
  { id: 'TRT', name: 'Tortuga Air', call: 'TORTUGA', style: 'classic', top: '#ffffff', belly: '#c8d5b9', cheat: '#386641', cheat2: '#a7c957', tail: '#386641', tail2: '#a7c957', engine: '#386641', logo: 'turtle', font: 'serif' },
  { id: 'REF', name: 'Reef Hopper', call: 'REEF', style: 'nose', top: '#ffffff', belly: '#ffffff', cheat: '#00a6fb', cheat2: '#ffd60a', tail: '#00a6fb', tail2: '#ffd60a', tailStyle: 'bands', tail3: '#ffffff', engine: '#00a6fb', logo: 'chevron', font: 'sans' },
  { id: 'KAI', name: 'Kailani Airlines', call: 'KAILANI', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#5f0f40', cheat2: '#fb8b24', tail: '#5f0f40', tail2: '#fb8b24', engine: '#5f0f40', logo: 'hibiscus', font: 'serif' },
  { id: 'SOL', name: 'Solaria Airlines', call: 'SOLARIA', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#e85d04', cheat2: '#ffba08', tail: '#9d0208', tail2: '#ffba08', engine: '#9d0208', logo: 'sun', font: 'serif' },
  { id: 'VRD', name: 'Verde Air', call: 'VERDE', style: 'stripe', top: '#ffffff', belly: '#ffffff', cheat: '#007f5f', cheat2: '#aacc00', tail: '#007f5f', tail2: '#aacc00', tailStyle: 'split', engine: '#007f5f', logo: 'leaf', font: 'sans' },
  { id: 'BRS', name: 'Brisa', call: 'BRISA', style: 'euro', top: '#ffffff', belly: '#ffffff', cheat: '#3a86ff', cheat2: '#8ecae6', tail: '#3a86ff', tail2: '#8ecae6', tailStyle: 'bands', tail3: '#ffffff', engine: '#ffffff', logo: 'wave', font: 'sans' },
  { id: 'CAS', name: 'Cascada Regional', call: 'CASCADA', style: 'classic', top: '#ffffff', belly: '#adb5bd', cheat: '#1d3557', cheat2: '#a8dadc', tail: '#1d3557', tail2: '#a8dadc', engine: '#ffffff', logo: 'mountain', font: 'sans' },
  { id: 'OCN', name: 'Oceanic Pacific', call: 'OCEANIC', style: 'classic', top: '#ffffff', belly: '#d9d9d9', cheat: '#023e8a', cheat2: '#00b4d8', tail: '#023e8a', tail2: '#00b4d8', engine: '#023e8a', logo: 'globe', font: 'serif' },
  // ---- mainland / long-haul carriers
  { id: 'AUR', name: 'Aurora Atlantic', call: 'AURORA', style: 'euro', top: '#ffffff', belly: '#ffffff', cheat: '#240046', cheat2: '#7b2cbf', tail: '#240046', tail2: '#c77dff', tailStyle: 'split', engine: '#240046', logo: 'star', font: 'serif' },
  { id: 'RYL', name: 'Royal Aerisia', call: 'ROYAL', style: 'classic', top: '#ffffff', belly: '#1c1c3c', cheat: '#8c1c13', cheat2: '#d4af37', tail: '#8c1c13', tail2: '#d4af37', engine: '#8c1c13', logo: 'crown', font: 'serif', titleColor: '#1c1c3c' },
  { id: 'TRN', name: 'TransOcean', call: 'TRANSOCEAN', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#003049', cheat2: '#669bbc', tail: '#003049', tail2: '#669bbc', engine: '#003049', logo: 'globe', font: 'sans' },
  { id: 'ZPH', name: 'Zephyr', call: 'ZEPHYR', style: 'euro', top: '#ffffff', belly: '#ffffff', cheat: '#06d6a0', cheat2: '#118ab2', tail: '#118ab2', tail2: '#06d6a0', tailStyle: 'split', engine: '#118ab2', logo: 'feather', font: 'sans' },
  { id: 'BLT', name: 'Bluestar', call: 'BLUESTAR', style: 'nose', top: '#ffffff', belly: '#ffffff', cheat: '#1446a0', cheat2: '#ff3c38', tail: '#1446a0', tail2: '#ffffff', engine: '#1446a0', logo: 'star', font: 'sans' },
  { id: 'RDR', name: 'Redline', call: 'REDLINE', style: 'stripe', top: '#ffffff', belly: '#ffffff', cheat: '#d00000', cheat2: '#370617', tail: '#d00000', tail2: '#ffffff', engine: '#d00000', logo: 'chevron', font: 'sans' },
  { id: 'SMT', name: 'Summit Air', call: 'SUMMIT', style: 'classic', top: '#ffffff', belly: '#ffffff', cheat: '#495057', cheat2: '#4dabf7', tail: '#212529', tail2: '#4dabf7', engine: '#212529', logo: 'mountain', font: 'sans' },
  { id: 'EMR', name: 'Emerald Air', call: 'EMERALD', style: 'swoosh', top: '#ffffff', belly: '#ffffff', cheat: '#1b4332', cheat2: '#d4af37', tail: '#1b4332', tail2: '#d4af37', engine: '#1b4332', logo: 'diamond', font: 'serif' },
  { id: 'VAL', name: 'ValueJet Air', call: 'VALUE', style: 'euro', top: '#ffd60a', belly: '#ffd60a', cheat: '#003566', cheat2: '#003566', tail: '#003566', tail2: '#ffd60a', tailStyle: 'split', engine: '#003566', logo: 'circle', font: 'sans', titleColor: '#003566' },
  { id: 'PRP', name: 'Purple Peak', call: 'PURPLE', style: 'euro', top: '#3c096c', belly: '#ffffff', cheat: '#ffffff', cheat2: '#ff9e00', tail: '#3c096c', tail2: '#ff9e00', engine: '#ff9e00', logo: 'mountain', font: 'sans', titleColor: '#ffffff' },
  { id: 'ORN', name: 'Orange Air', call: 'ORANGE', style: 'nose', top: '#ffffff', belly: '#ffffff', cheat: '#ff6d00', cheat2: '#ff9e00', tail: '#ff6d00', tail2: '#ffffff', engine: '#ff6d00', logo: 'circle', font: 'sans' },
  { id: 'STL', name: 'Silverline', call: 'SILVERLINE', style: 'stripe', top: '#e9ecef', belly: '#adb5bd', cheat: '#212529', cheat2: '#c1121f', tail: '#212529', tail2: '#c1121f', engine: '#212529', logo: 'bird', font: 'sans' },
  { id: 'HRZ', name: 'Horizon Pacific', call: 'HORIZON', style: 'tropic', top: '#ffffff', belly: '#ffffff', cheat: '#3d348b', cheat2: '#f18701', tail: '#3d348b', tail2: '#f18701', tail3: '#f7b801', tailStyle: 'sunset', engine: '#3d348b', logo: 'sun', font: 'sans' },
  // ---- cargo
  { id: 'ISF', name: 'Island Freight', call: 'ISLAND FREIGHT', style: 'stripe', top: '#ffffff', belly: '#ffffff', cheat: '#2b9348', cheat2: '#f9c74f', tail: '#2b9348', tail2: '#f9c74f', tailStyle: 'split', engine: '#ffffff', logo: 'box', font: 'sans', cargo: true },
  { id: 'SWC', name: 'SwiftCargo', call: 'SWIFT', style: 'euro', top: '#ffffff', belly: '#ffffff', cheat: '#3f37c9', cheat2: '#f72585', tail: '#3f37c9', tail2: '#f72585', tailStyle: 'split', engine: '#3f37c9', logo: 'chevron', font: 'sans', cargo: true },
  // ---- private / charter (business jets)
  { id: 'PVA', name: 'Private', title: false, private: true, call: 'NOVEMBER', style: 'private', top: '#ffffff', belly: '#d9dde1', cheat: '#1d3557', cheat2: '#b08d57', tail: '#ffffff', tail2: '#1d3557', tailStyle: 'white', engine: '#ffffff', logo: 'feather', logoColor: '#1d3557', logoColor2: '#b08d57', font: 'sans' },
  { id: 'PVB', name: 'Private', title: false, private: true, call: 'NOVEMBER', style: 'private', top: '#ffffff', belly: '#ffffff', cheat: '#111111', cheat2: '#c1121f', tail: '#111111', tail2: '#c1121f', engine: '#111111', logo: 'diamond', font: 'sans' },
  { id: 'PVC', name: 'Private', title: false, private: true, call: 'NOVEMBER', style: 'private', top: '#1b263b', belly: '#1b263b', cheat: '#d4af37', cheat2: '#e0e1dd', tail: '#1b263b', tail2: '#d4af37', engine: '#1b263b', logo: 'crown', font: 'serif' },
  { id: 'PVD', name: 'Private', title: false, private: true, call: 'NOVEMBER', style: 'private', top: '#f8f9fa', belly: '#495057', cheat: '#495057', cheat2: '#00b4d8', tail: '#f8f9fa', tail2: '#00b4d8', tailStyle: 'white', engine: '#495057', logo: 'chevron', logoColor: '#495057', logoColor2: '#00b4d8', font: 'sans' },
  { id: 'NJX', name: 'NetSky Jets', private: true, call: 'NETSKY', style: 'private', top: '#ffffff', belly: '#ffffff', cheat: '#0b2545', cheat2: '#8da9c4', tail: '#0b2545', tail2: '#8da9c4', engine: '#ffffff', logo: 'star', font: 'sans' },
  { id: 'IJC', name: 'Island Jet Charter', private: true, call: 'ISLAND JET', style: 'private', top: '#ffffff', belly: '#ffffff', cheat: '#0096c7', cheat2: '#f4a261', tail: '#0096c7', tail2: '#f4a261', tailStyle: 'split', engine: '#ffffff', logo: 'palm', font: 'serif' },
  { id: 'ELT', name: 'Elite Air Charter', private: true, call: 'ELITE', style: 'private', top: '#ffffff', belly: '#2b2d42', cheat: '#2b2d42', cheat2: '#ef233c', tail: '#2b2d42', tail2: '#ef233c', engine: '#2b2d42', logo: 'diamond', font: 'sans' },
  // general aviation: flying clubs, flight schools and owner paint
  { id: 'GAW', name: 'Private', title: false, private: true, ga: true, call: 'NOVEMBER', style: 'private', top: '#ffffff', belly: '#ffffff', cheat: '#b5121b', cheat2: '#1d1d1d', tail: '#ffffff', tail2: '#b5121b', tailStyle: 'white', engine: '#ffffff', logo: 'chevron', logoColor: '#b5121b', logoColor2: '#1d1d1d', font: 'sans' },
  { id: 'GAB', name: 'Private', title: false, private: true, ga: true, call: 'NOVEMBER', style: 'private', top: '#ffffff', belly: '#ffffff', cheat: '#1d4e89', cheat2: '#d4af37', tail: '#ffffff', tail2: '#1d4e89', tailStyle: 'white', engine: '#ffffff', logo: 'feather', logoColor: '#1d4e89', logoColor2: '#d4af37', font: 'sans' },
  { id: 'SKF', name: 'Skyreach Flight Academy', private: true, ga: true, call: 'ACADEMY', style: 'stripe', top: '#ffffff', belly: '#ffffff', cheat: '#0077b6', cheat2: '#f9c74f', tail: '#0077b6', tail2: '#f9c74f', engine: '#ffffff', logo: 'wing', font: 'sans' },
  { id: 'IAT', name: 'Island Air Taxi', private: true, ga: true, call: 'AIR TAXI', style: 'tropic', top: '#ffffff', belly: '#ffffff', cheat: '#00a896', cheat2: '#f4a261', tail: '#00a896', tail2: '#f4a261', tailStyle: 'sunset', engine: '#ffffff', logo: 'palm', font: 'serif' },
  { id: 'GAY', name: 'Private', title: false, private: true, ga: true, call: 'NOVEMBER', style: 'private', top: '#fefae0', belly: '#fefae0', cheat: '#bc6c25', cheat2: '#283618', tail: '#fefae0', tail2: '#bc6c25', tailStyle: 'white', engine: '#fefae0', logo: 'circle', logoColor: '#bc6c25', logoColor2: '#283618', font: 'serif' },

  // Vespera and Nordheim network carriers
  { id: 'VSA', name: 'Vesper Airways', call: 'VESPER', top: '#ffffff', belly: '#d8e3ed', cheat: '#174a7e', cheat2: '#d5b45c', tail: '#174a7e', tail2: '#d5b45c', engine: '#ffffff', logo: 'wing', font: 'sans' },
  { id: 'NTH', name: 'Northstar Air', call: 'NORTHSTAR', top: '#f4f7fb', belly: '#e5eaf0', cheat: '#14213d', cheat2: '#67c1d4', tail: '#14213d', tail2: '#67c1d4', engine: '#f4f7fb', logo: 'star', font: 'sans' },
  { id: 'ELL', name: 'Ellington Airways', call: 'ELLINGTON', top: '#ffffff', belly: '#d9e1e8', cheat: '#4d194d', cheat2: '#f4a261', tail: '#4d194d', tail2: '#f4a261', engine: '#ffffff', logo: 'chevron', font: 'serif' },
  { id: 'BRI', name: 'Brightridge Air', call: 'BRIGHTRIDGE', top: '#ffffff', belly: '#dbe4e8', cheat: '#006d77', cheat2: '#e29578', tail: '#006d77', tail2: '#e29578', engine: '#ffffff', logo: 'wave', font: 'sans' },
  { id: 'OCE', name: 'Oceanic Meridian', call: 'OCEANIC', top: '#ffffff', belly: '#d7e8ed', cheat: '#005f73', cheat2: '#94d2bd', tail: '#005f73', tail2: '#94d2bd', engine: '#ffffff', logo: 'wave', font: 'sans' },
  { id: 'VYA', name: 'Vayline Airways', call: 'VAYLINE', top: '#ffffff', belly: '#dce2e8', cheat: '#392f5a', cheat2: '#f2cc8f', tail: '#392f5a', tail2: '#f2cc8f', engine: '#ffffff', logo: 'arc', font: 'sans' },
  { id: 'SLO', name: 'Solstice Air', call: 'SOLSTICE', top: '#ffffff', belly: '#f4f1de', cheat: '#386641', cheat2: '#bc4749', tail: '#386641', tail2: '#bc4749', engine: '#ffffff', logo: 'sun', font: 'serif' },
  { id: 'MTR', name: 'Metro Regional', call: 'METRO', top: '#ffffff', belly: '#d9dce1', cheat: '#343a40', cheat2: '#e09f3e', tail: '#343a40', tail2: '#e09f3e', engine: '#ffffff', logo: 'arc', font: 'sans' },
  { id: 'FJO', name: 'Fjordline', call: 'FJORDLINE', top: '#ffffff', belly: '#d6e2e9', cheat: '#005f73', cheat2: '#ee9b00', tail: '#005f73', tail2: '#ee9b00', engine: '#ffffff', logo: 'mountain', font: 'sans' },
  { id: 'PAC', name: 'Pacific Meridian', call: 'PACIFIC', top: '#ffffff', belly: '#d9e8ef', cheat: '#003049', cheat2: '#fcbf49', tail: '#003049', tail2: '#fcbf49', engine: '#ffffff', logo: 'wave', font: 'sans' },
  { id: 'NVA', name: 'Nova Atlantic', call: 'NOVA', top: '#ffffff', belly: '#e1e5ee', cheat: '#22223b', cheat2: '#c9ada7', tail: '#22223b', tail2: '#c9ada7', engine: '#ffffff', logo: 'star', font: 'sans' },
  { id: 'VFC', name: 'Vesper Freight', call: 'VESPER FREIGHT', style: 'stripe', top: '#ffffff', belly: '#dce2e8', cheat: '#1d3557', cheat2: '#e09f3e', tail: '#1d3557', tail2: '#e09f3e', engine: '#ffffff', logo: 'box', font: 'sans', cargo: true },
  { id: 'NXC', name: 'NexCargo', call: 'NEXCARGO', style: 'euro', top: '#ffffff', belly: '#e2e4e7', cheat: '#5f0f40', cheat2: '#fb8b24', tail: '#5f0f40', tail2: '#fb8b24', engine: '#ffffff', logo: 'chevron', font: 'sans', cargo: true },
  { id: 'NCF', name: 'NorthCargo', call: 'NORTHCARGO', style: 'stripe', top: '#ffffff', belly: '#dce6ee', cheat: '#14213d', cheat2: '#00a6fb', tail: '#14213d', tail2: '#00a6fb', engine: '#ffffff', logo: 'box', font: 'sans', cargo: true },
  { id: 'AFC', name: 'Atlas Freight', call: 'ATLAS', style: 'euro', top: '#ffffff', belly: '#e3e3e3', cheat: '#355070', cheat2: '#eaac8b', tail: '#355070', tail2: '#eaac8b', engine: '#ffffff', logo: 'globe', font: 'sans', cargo: true },
  { id: 'PCF', name: 'Pacific Cargo', call: 'PAC CARGO', style: 'stripe', top: '#ffffff', belly: '#dbe5ec', cheat: '#003049', cheat2: '#f77f00', tail: '#003049', tail2: '#f77f00', engine: '#ffffff', logo: 'wave', font: 'sans', cargo: true },
  { id: 'ORF', name: 'Orbit Freight', call: 'ORBIT', style: 'euro', top: '#ffffff', belly: '#e6e8eb', cheat: '#3a0ca3', cheat2: '#4cc9f0', tail: '#3a0ca3', tail2: '#4cc9f0', engine: '#ffffff', logo: 'globe', font: 'sans', cargo: true },
  { id: 'GCF', name: 'Glacier Cargo', call: 'GLACIER', style: 'stripe', top: '#ffffff', belly: '#dce8ef', cheat: '#264653', cheat2: '#a8dadc', tail: '#264653', tail2: '#a8dadc', engine: '#ffffff', logo: 'mountain', font: 'sans', cargo: true },
  { id: 'ACF', name: 'Aurelian Cargo', call: 'AURELIAN CARGO', style: 'euro', top: '#ffffff', belly: '#e7e3d8', cheat: '#7f5539', cheat2: '#ddb892', tail: '#7f5539', tail2: '#ddb892', engine: '#ffffff', logo: 'box', font: 'sans', cargo: true },
];


const AIRLINE_FLEETS = {
  AER: ['A20N','A21N','A333','A338','A343','A345','A346','A359','A35K','A35U','A388','B744','B748','B77W','B789','B778'],
  MRD: ['B738','B739','B38M','B39M','B752','A321','B735'],
  CST: ['A319','A20N','A321','A333','A338','B788','BCS3'],
  HJT: ['E175','E190','E195','E75E','E90E','E95E','B738'],
  SBR: ['E170','E175','CRJ2','CRJ5','CRJ7','CRJ9','BCS3','DH8D','AT76','AT46'],
  NGT: ['B736','B737','B738','B739','B38M','B39M','B735','B752'],
  AFR: ['B763F','B77F','B748F','B744F','A30F','A31F','A332F','B752F','B762F','M11F'],
  GLC: ['B763F','B77F','B748F','B744F','B752F','A332F'],
  ISA: ['A319','A20N','A21N','A333','B738','B77W','B789','BCS3'],
  PLM: ['A20N','A319','A321','BCS3','E175','AT76','AT46'],
  HBS: ['A20N','A319','B738','BCS3','E175','AT76'],
  CRL: ['A319','A20N','A333','A359','B788','B789'],
  SUN: ['B738','B739','B752','B77W','B789'],
  LAG: ['A20N','A21N','E175','CRJ9','BCS3','AT76'],
  MNG: ['A319','A20N','B738','E175','AT76','AT46'],
  TRT: ['A20N','A21N','B738','B752','BCS3','CRJ9'],
  REF: ['A20N','A333','A359','B789','B77W'],
  KAI: ['A20N','A21N','A333','B738','B789'],
  SOL: ['A333','A359','A35U','B77W','B778','B789','B748'],
  VRD: ['A319','A20N','A21N','BCS3','E175','CRJ9'],
  BRS: ['A319','A20N','B738','BCS3','E175','AT76'],
  CAS: ['A20N','A21N','BCS3','AT76','AT46'],
  OCN: ['A20N','A333','B788','B789'],
  AUR: ['A21N','A338','A333','A359','B789','B778'],
  RYL: ['A20N','A21N','B738','B77W','B789'],
  TRN: ['A333','A359','B77W','B789','B78X'],
  ZPH: ['A20N','A21N','B738','B739','B752','B788'],
  BLT: ['A20N','B738','B739','BCS3','E175'],
  RDR: ['B738','B739','B752','B77W','B789'],
  SMT: ['E170','E175','E190','CRJ2','CRJ5','CRJ7','CRJ9'],
  EMR: ['A20N','A21N','B738','B752','B763'],
  VAL: ['A319','A20N','B737','BCS3','E175','CRJ9'],
  PRP: ['CRJ2','CRJ5','CRJ7','E170','E175','AT76'],
  ORN: ['A20N','A333','B772','B77W','B789'],
  STL: ['A20N','B737','B738','B739','E175'],
  HRZ: ['A319','A20N','A333','B788','B789'],
  SWC: ['B763F','B77F','B748F','B744F','A30F','A31F','A332F','B738F','B752F','M11F'],
  ISF: ['B763F','B77F','B748F','A30F','A31F','B744F','B752F','A332F'],
  VSA: ['A20N','A21N','A333','A338','A359','A35U','B77W','B789','B778'],
  NTH: ['A20N','B738','B739','B77W','B772','B789','A345','B748'],
  ELL: ['E175','E190','E195','E75E','E90E','E95E'],
  BRI: ['A319','A20N','A321','B738','BCS3','CRJ9'],
  OCE: ['A20N','A21N','B752','B789','B77W','A338'],
  VYA: ['B736','B737','B738','B739','B38M','B39M','B752'],
  SLO: ['A20N','A21N','A321','A333','B788','B789'],
  MTR: ['CRJ2','CRJ5','CRJ7','CRJ9','E170','E175','BCS3','AT46'],
  FJO: ['E175','AT76','AT46','SF34','S2000','CRJ2','CRJ5'],
  PAC: ['B77W','B789','B778','A359','A35U','B748','B744'],
  NVA: ['A20N','A21N','A338','A333','A359','B789','B77W'],
  VFC: ['A30F','A31F','A332F','B752F','B763F','B77F','B748F'],
  NXC: ['B738F','B752F','B763F','B77F','B748F','A30F','A31F','M11F'],
  NCF: ['B752F','B763F','B744F','B77F','B748F','B762F'],
  AFC: ['B763F','B77F','B748F','B744F','M11F'],
  PCF: ['A332F','B763F','B77F','B748F','B744F'],
  ORF: ['B738F','B752F','B763F','M11F','AT76F'],
  GCF: ['B77F','B748F','B744F','A30F','A31F'],
  ACF: ['A30F','A31F','A332F','B763F','B77F','B748F','AT76F'],
  PVA: ['GLF6','GL7T','LJ75','E55P'],
  PVB: ['GLF6','LJ75','E55P'],
  PVC: ['GLF6','GL7T','LJ75'],
  PVD: ['GLF6','GL7T','E55P'],
  NJX: ['GLF6','GL7T','LJ75','E55P'],
  IJC: ['GLF6','LJ75','E55P'],
  ELT: ['GLF6','GL7T','LJ75'],
  GAW: ['C172','PA28','SR22','BE58','C208'],
  GAB: ['C172','PA28','SR22','BE58','PC12'],
  GAY: ['C172','PA28','SR22','BE58'],
  SKF: ['C172','PA28','SR22','PC12'],
  IAT: ['DHC6','C208','PC12','AT76','SF34'],
};
for (const airline of AIRLINES) {
  const assigned = AIRLINE_FLEETS[airline.id];
  if (assigned) airline.fleet = [...new Set(assigned.filter((id) => TYPES[id]))];
  else if (airline.cargo) airline.fleet = ['B763F','B77F','B748F'].filter((id) => TYPES[id]);
  else if (airline.ga) airline.fleet = ['C172','PA28','SR22','BE58','PC12'].filter((id) => TYPES[id]);
  else if (airline.private) airline.fleet = ['GLF6','GL7T','LJ75','E55P'].filter((id) => TYPES[id]);
  else airline.fleet = ['A20N','B738','E175'].filter((id) => TYPES[id]);
}
// Ensure every selectable model has at least one operator; no carrier receives the whole catalogue.
for (const [id, type] of Object.entries(TYPES)) {
  if (AIRLINES.some((airline) => airline.fleet.includes(id))) continue;
  const owners = type.cargo ? ['VFC','NXC','NCF'] : type.cat === 'regional' || type.cat === 'turboprop'
    ? ['SBR','MTR','FJO'] : type.cat === 'bizjet' ? ['PVA','NJX']
      : type.cat === 'ga' ? ['SKF','GAW'] : ['AER','AFR','VSA'];
  const owner = AIRLINES.find((airline) => owners.includes(airline.id));
  if (owner) owner.fleet.push(id);
}

// Special editions share a carrier's assigned fleet, so they can appear on matching
// aircraft in the player selector and in the live AI traffic pool.
const SPECIAL_LIVERY_VARIANTS = [
  { base: 'AER', id: 'AERX', name: 'Aerisia Airways — Golden Anniversary', title: 'AERISIA',
    specialArt: 'golden', specialText: 'GOLDEN ANNIVERSARY', specialAccent: '#f2d58a',
    top: '#fffdf5', belly: '#18283d', cheat: '#c6a85c', cheat2: '#f3e6bd', tail: '#122b4b', tail2: '#d9b65f', tailStyle: 'split', engine: '#122b4b' },
  { base: 'CST', id: 'CSTW', name: 'Coastline — Reef Series', title: 'COASTLINE',
    specialArt: 'island', specialText: 'REEF SERIES', specialAccent: '#ff8068',
    top: '#f7ffff', belly: '#075c70', cheat: '#00a6a6', cheat2: '#ff8068', tail: '#06465c', tail2: '#00c2bd', tailStyle: 'bands', engine: '#06465c' },
  { base: 'ISA', id: 'ISAA', name: 'Isla Azul — Island Spirit', title: 'ISLA AZUL',
    specialArt: 'island', specialText: 'ISLAND SPIRIT', specialAccent: '#f7c873',
    top: '#f8ffff', belly: '#005b82', cheat: '#00a6cf', cheat2: '#7ce0d6', tail: '#00658f', tail2: '#22b8cf', tail3: '#f7c873', tailStyle: 'sunset', engine: '#00658f' },
  { base: 'SOL', id: 'SOLS', name: 'Solaria — Solar Festival', title: 'SOLARIA',
    specialArt: 'solar', specialText: 'SOLAR FESTIVAL', specialAccent: '#ffd166',
    top: '#fff9e8', belly: '#321b45', cheat: '#f77f00', cheat2: '#ffca3a', tail: '#7b2cbf', tail2: '#f77f00', tail3: '#ffd166', tailStyle: 'sunset', engine: '#7b2cbf' },
  { base: 'SBR', id: 'SBRH', name: 'SkyBridge Regional — Heritage', title: 'SKYBRIDGE',
    specialArt: 'heritage', specialText: 'HERITAGE COLLECTION', specialAccent: '#bb8b55',
    top: '#fffaf0', belly: '#e8e1d0', cheat: '#265c48', cheat2: '#c28c55', tail: '#194532', tail2: '#d1a16d', tailStyle: 'bands', engine: '#194532' },
  { base: 'VSA', id: 'VSAU', name: 'Vesper Airways — Northern Lights', title: 'VESPER',
    specialArt: 'aurora', specialText: 'NORTHERN LIGHTS', specialAccent: '#66e0c2',
    top: '#f3f8ff', belly: '#101b36', cheat: '#1a9b88', cheat2: '#9a79d8', tail: '#101b36', tail2: '#2bbf9e', tail3: '#987bd3', tailStyle: 'sunset', engine: '#101b36' },
  { base: 'VFC', id: 'VFCX', name: 'Vesper Freight — Electric Cargo', title: 'VESPER FREIGHT',
    specialArt: 'cargo', specialText: 'ELECTRIC FLEET', specialAccent: '#a5f3c4',
    top: '#f5fbff', belly: '#dce9ee', cheat: '#087e8b', cheat2: '#f4a261', tail: '#073b4c', tail2: '#18a999', tailStyle: 'split', engine: '#073b4c' },
  { base: 'MRD', id: 'MRD30', name: 'Meridian Air — 30th Anniversary', title: 'MERIDIAN',
    specialArt: 'golden', specialText: '30 YEARS IN FLIGHT', specialAccent: '#e3b95d',
    top: '#fffefa', belly: '#222a3d', cheat: '#b82135', cheat2: '#d9b66d', tail: '#17233b', tail2: '#e0bd70', tailStyle: 'split', engine: '#17233b' },
  { base: 'NGT', id: 'NGTS', name: 'Northgate Airlines — Winter Lights', title: 'NORTHGATE',
    specialArt: 'aurora', specialText: 'WINTER LIGHTS', specialAccent: '#75d7f2',
    top: '#f7fbff', belly: '#17243a', cheat: '#3c6bc2', cheat2: '#a6e8f0', tail: '#25194f', tail2: '#5dc8d9', tail3: '#c8b8f4', tailStyle: 'sunset', engine: '#25194f' },
  { base: 'GLC', id: 'GLC50', name: 'Globe Cargo — World Network 50', title: 'GLOBE CARGO',
    specialArt: 'cargo', specialText: 'WORLD NETWORK 50', specialAccent: '#f5c451',
    top: '#fbfdff', belly: '#d5e0eb', cheat: '#005b91', cheat2: '#f2c14e', tail: '#063b66', tail2: '#f2c14e', tailStyle: 'split', engine: '#063b66' },
];
for (const special of SPECIAL_LIVERY_VARIANTS) {
  const base = AIRLINES.find((airline) => airline.id === special.base);
  if (!base) throw new Error('Missing base airline for special livery ' + special.id);
  const { base: baseId, ...edition } = special;
  AIRLINES.push({ ...base, ...edition, fleet: [...base.fleet], specialLivery: true });
}

export function typeList() { return Object.entries(TYPES).map(([id, type]) => ({ ...type, id })); }
export function fleetForAirline(airlineId) {
  return AIRLINES.find((airline) => airline.id === airlineId)?.fleet || [];
}
// Resolve the simulator's internal type key rather than the real-world ICAO
// designator: freighter conversions often share the passenger ICAO code.
export function aircraftIdFor(t) {
  if (!t) return null;
  const exact = Object.entries(TYPES).find(([, type]) => type === t);
  if (exact) return exact[0];
  const byName = Object.entries(TYPES).find(([, type]) => type.name === t.name && type.icao === t.icao);
  return byName?.[0] || t.typeId || t.icao || null;
}
// Which liveries fit a type: only airlines whose actual simulator fleet includes it.
export function liveriesFor(t) {
  const typeId = aircraftIdFor(t);
  if (!typeId) return [];
  return AIRLINES.filter((airline) => airline.fleet?.includes(typeId)
    && (t.cargo ? !!airline.cargo : !airline.cargo));
}
