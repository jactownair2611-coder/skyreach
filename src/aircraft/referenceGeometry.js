// User-supplied 63-aircraft dimensional reference set.
// Source convention: origin at nose; +X aft, +Y starboard, +Z up.
// Skyreach local convention: +X nose, +Y up, +Z starboard.
// These values are applied to a visual-only clone; TYPES and flight physics stay untouched.
//
// Row columns:
// id|L|D|H|tailH|span|area|sweep|dihedral|root|tip|wingtipH|upperH|lowerH|cant|tipSweep|section|wb|track|engineY|engineX|engineZ|noseGearX|mainGearX|mainGearY|gearZ|fanOrPropDia|rakedSpan|hTailSpan
const DATA = String.raw`
BCS3|38.71|3.50|3.70|11.50|35.10|112.3|26.5|5.0|5.4|1.2|2.1|-|-|72|42|DB|16.41|5.78|5.6|-|-|-|-|-|-|1.85|-|-
A319|33.84|3.95|4.14|11.76|35.80|122.6|25.0|5.1|6.1|1.5|2.4|-|-|75|38|-|11.04|7.59|5.75|-|-|-|-|-|-|1.98|-|-
A320|37.57|3.95|4.14|11.76|34.10|122.6|25.0|5.1|6.1|1.5|-|0.75|0.55|-|-|-|12.64|7.59|5.75|-|-|-|-|-|-|1.73|-|-
A20N|37.57|3.95|4.14|11.76|35.80|122.6|25.0|5.1|6.1|1.5|2.4|-|-|75|38|-|12.64|7.59|5.75|-|-|-|-|-|-|1.98|-|-
A21N|44.51|3.95|4.14|11.76|35.80|128.0|25.0|5.1|6.3|1.45|2.4|-|-|75|38|-|16.90|7.59|5.75|-|-|-|-|-|-|1.98|-|-
A332|58.82|5.64|5.64|17.39|60.30|361.6|30.0|5.6|10.4|2.1|2.74|-|-|65|35|CI|22.20|10.69|9.3|-|-|-|-|-|-|2.47|-|-
A333|63.66|5.64|5.64|16.79|60.30|361.6|30.0|5.6|10.4|2.1|2.74|-|-|65|35|-|25.38|10.69|9.3|-|-|-|-|-|-|2.47|-|-
A339|63.66|5.64|5.64|16.79|64.00|365.0|30.0|5.6|10.4|1.8|3.70|-|-|72|44|-|25.38|10.69|9.5|-|-|-|-|-|-|2.85|-|-
A343|63.69|5.64|5.64|16.91|60.30|361.6|30.0|5.6|10.4|2.1|2.74|-|-|65|35|-|25.38|10.69|9.3,18.5|-|-|-|-|-|-|1.84|-|-
A346|75.36|5.64|5.64|17.22|63.45|439.4|31.1|5.6|11.8|2.2|2.74|-|-|65|36|-|32.89|10.69|9.8,19.4|-|-|-|-|-|-|2.47|-|-
A359|66.80|5.96|6.09|17.05|64.75|442.0|31.9|6.0|12.1|1.7|4.30|-|-|75|48|DB|28.66|10.60|10.2|-|-|-|-|-|-|3.00|-|-
A35K|73.79|5.96|6.09|17.08|64.75|464.3|31.9|6.0|12.6|1.7|4.30|-|-|75|48|-|32.48|10.73|10.2|-|-|-|-|-|-|3.00|-|-
A388|72.72|7.14|8.40|24.09|79.75|845.0|33.5|5.5|17.6|3.1|-|1.35|0.95|-|-|DD|31.88|12.46|13.2,24.8|-|-|-|-|-|-|2.95|-|-
B736|31.24|3.76|4.01|12.57|34.32|124.6|25.0|6.0|5.7|1.3|-|-|-|-|-|DB|11.28|5.72|4.8|-|-|-|-|-|-|1.55|-|-
B737|33.63|3.76|4.01|12.55|35.79|124.6|25.0|6.0|5.7|1.25|-|2.44|-|73|37|-|12.35|5.72|4.8|-|-|-|-|-|-|1.55|-|-
B738|39.47|3.76|4.01|12.50|35.79|124.6|25.0|6.0|5.7|1.25|-|2.44|-|73|37|-|15.60|5.72|4.8|-|-|-|-|-|-|1.55|-|-
B739|42.11|3.76|4.01|12.50|35.79|124.6|25.0|6.0|5.7|1.25|-|-|-|73|37|-|17.17|5.72|4.8|-|-|-|-|-|-|1.55|-|-
B38M|39.52|3.76|4.01|12.30|35.92|127.0|25.0|6.0|5.8|1.20|-|2.40|1.25|65|40|-|15.60|5.72|4.9|-|-|-|-|-|-|1.76|-|-
B39M|42.16|3.76|4.01|12.30|35.92|127.0|25.0|6.0|5.8|1.20|-|2.40|1.25|65|40|-|17.17|5.72|4.9|-|-|-|-|-|-|1.76|-|-
B712|37.80|3.34|3.50|8.92|28.45|93.0|24.5|3.0|5.0|1.1|-|-|-|-|-|-|17.55|4.88|2.4|-|-|-|-|-|-|1.47|-|-
B744|70.66|6.50|7.85|19.41|64.44|541.2|37.5|7.0|14.5|2.4|1.83|-|-|60|44|-|25.60|11.00|11.9,21.1|-|-|-|-|-|-|2.36|-|-
B748|76.25|6.50|7.85|19.35|68.40|554.0|37.5|7.0|14.8|1.4|-|-|-|-|55|-|29.67|11.00|12.2,21.5|-|-|-|-|-|-|2.65|3.8|-
B748F|76.25|6.50|7.85|19.35|-|-|-|-|-|-|-|-|-|-|55|-|29.67|11.00|12.2,21.5|-|-|-|-|-|-|2.65|3.8|-
B752|47.32|3.76|4.01|13.56|38.05|185.25|25.0|5.0|7.4|1.6|2.50|-|-|72|38|-|18.29|7.32|6.4|-|-|-|-|-|-|1.88|-|-
B753|54.47|3.76|4.01|13.56|38.05|185.25|25.0|5.0|7.4|1.6|2.50|-|-|72|38|-|22.35|7.32|6.4|-|-|-|-|-|-|1.88|-|-
B763|54.94|5.03|5.41|15.85|47.57|283.3|31.5|6.0|9.2|2.1|3.40|-|-|72|40|OV|22.76|9.30|7.9|-|-|-|-|-|-|2.36|-|-
B763F|54.94|5.03|5.41|15.85|-|-|-|-|-|-|3.40|-|-|72|40|-|22.76|9.30|7.9|-|-|-|-|-|-|2.36|-|-
B764|61.37|5.03|5.41|16.87|51.92|290.7|31.5|6.0|9.2|1.4|-|-|-|-|52|-|26.19|9.30|7.9|-|-|-|-|-|-|2.36|2.38|-
B772|63.73|6.20|6.20|18.51|60.93|427.8|31.6|6.0|12.6|2.4|-|-|-|-|-|CI|25.88|10.97|9.8|-|-|-|-|-|-|2.84|-|-
B77L|63.73|6.20|6.20|18.60|64.80|436.8|31.6|6.0|12.6|1.3|-|-|-|-|54|-|25.88|10.97|9.8|-|-|-|-|-|-|3.25|1.95|-
B77W|73.86|6.20|6.20|18.50|64.80|436.8|31.6|6.0|12.6|1.3|-|-|-|-|54|-|31.22|10.97|9.8|-|-|-|-|-|-|3.25|1.95|-
B77F|63.73|6.20|6.20|18.60|-|-|-|-|-|-|-|-|-|-|54|-|25.88|10.97|9.8|-|-|-|-|-|-|3.25|1.95|-
B788|56.72|5.77|5.97|16.92|60.12|377.0|32.2|6.5|11.5|1.1|-|-|-|-|56|DB|22.78|9.80|9.4|-|-|-|-|-|-|2.85|3.5|-
B789|62.81|5.77|5.97|17.02|60.12|377.0|32.2|6.5|11.5|1.1|-|-|-|-|56|-|25.83|9.80|9.4|-|-|-|-|-|-|2.85|3.5|-
B78X|68.28|5.77|5.97|17.02|60.12|377.0|32.2|6.5|11.5|1.1|-|-|-|-|56|-|28.88|9.80|9.4|-|-|-|-|-|-|2.85|3.5|-
E170|29.90|3.01|3.35|9.85|26.00|72.72|23.0|5.0|4.6|1.2|1.15|-|-|70|36|DB|-|-|4.3|12.8|-1.35|3.80|14.40|2.56|-2.55|1.35|-|10.00
E175|31.68|3.01|3.35|9.73|26.00|72.72|23.0|5.0|4.6|1.1|1.15|-|-|70|44|-|-|-|4.3|13.7|-1.35|3.80|15.29|2.56|-2.55|1.35|-|10.00
E190|36.24|3.01|3.35|10.57|28.72|92.53|23.0|5.0|5.3|1.3|1.35|-|-|70|36|-|-|-|4.8|15.6|-1.45|4.20|18.02|2.97|-2.75|1.58|-|11.00
E195|38.65|3.01|3.35|10.55|28.72|92.53|23.0|5.0|5.3|1.3|1.35|-|-|70|36|-|-|-|4.8|16.8|-1.45|4.20|18.83|2.97|-2.75|1.58|-|11.00
E145|29.87|2.28|2.28|6.76|20.04|51.18|22.7|4.5|3.8|1.1|-|-|-|-|-|CI|-|-|1.85|22.8|0.45|3.10|17.55|2.05|-1.85|1.11|-|7.55
E290|36.25|3.01|3.35|10.96|33.72|103.0|25.0|5.5|5.1|0.95|-|-|-|-|48|-|-|-|5.1|15.4|-1.55|4.20|18.02|2.97|-2.85|1.85|2.10|11.50
E175E2|32.40|3.01|3.35|9.98|31.00|86.0|25.0|5.5|4.6|0.90|-|-|-|-|48|-|-|-|4.6|13.8|-1.45|3.80|15.65|2.56|-2.65|1.68|1.85|10.60
E195E2|41.50|3.01|3.35|10.91|35.12|106.0|25.0|5.5|5.2|0.90|-|-|-|-|48|-|-|-|5.1|17.8|-1.55|4.20|20.65|2.97|-2.85|1.85|2.35|11.50
E55P|15.64|1.68|1.78|5.10|15.91|28.5|15.0|3.5|2.6|0.85|0.95|-|-|68|35|OV|-|-|1.35|11.2|0.30|1.85|7.95|1.48|-1.42|0.78|-|5.40
CRJ2|26.77|2.69|2.69|6.22|21.21|48.35|24.8|2.3|3.6|1.0|1.10|-|-|62|34|CI|-|-|1.95|20.1|0.40|2.90|14.29|1.59|-1.95|1.12|-|6.20
CRJ7|32.30|2.69|2.69|7.57|23.24|70.61|24.8|2.3|4.5|1.1|1.20|-|-|62|34|-|-|-|2.05|24.4|0.45|3.10|17.08|2.02|-2.10|1.32|-|8.60
CRJ9|36.20|2.69|2.69|7.51|24.85|71.07|24.8|2.3|4.5|1.0|1.30|-|-|62|35|-|-|-|2.05|28.1|0.45|3.10|19.42|2.02|-2.10|1.32|-|8.60
CRJX|39.13|2.69|2.69|7.50|26.18|77.4|24.8|2.3|4.6|1.0|1.35|-|-|62|35|-|-|-|2.05|30.8|0.45|3.10|21.95|2.02|-2.10|1.32|-|8.60
SF34|19.73|2.31|2.31|6.97|21.44|41.81|0|7.0|2.7|1.1|-|-|-|-|-|CI|-|-|3.25|8.4|-0.35|2.45|9.59|3.35|-1.95|3.35|-|9.24
S2000|27.28|2.31|2.31|7.73|24.76|55.74|0|7.0|3.1|1.2|-|-|-|-|-|-|-|-|3.85|11.8|-0.35|2.80|13.78|4.11|-2.05|3.81|-|10.16
DH8D|32.81|2.69|2.69|8.34|28.40|63.1|0|0|3.2|1.2|-|-|-|-|-|-|-|-|4.25|13.5|1.10|2.60|16.55|4.39|-2.05|4.11|-|9.95
DHC6|15.77|1.75|1.95|5.94|-|-|-|-|-|-|-|-|-|-|-|OV|-|-|3.10|5.4|0.95|1.30|5.84|1.88|-1.65|2.59|-|6.30
AT76|27.17|2.86|2.80|7.65|27.05|61.0|0|0|2.6|1.4|-|-|-|-|-|OV|-|-|4.05|11.2|1.15|2.35|13.05|2.05|-1.85|3.93|-|7.31
GL7T|33.80|2.69|2.69|8.20|31.70|116.5|32.0|3.0|5.8|1.2|2.15|-|-|74|42|CI|-|-|2.05|24.8|0.40|3.20|17.85|2.10|-2.15|1.32|-|10.40
GLF6|30.41|2.72|2.62|7.72|30.36|119.2|33.0|3.0|6.2|1.3|1.95|-|-|72|44|OV|-|-|2.10|22.1|0.42|3.05|16.35|2.15|-2.05|1.27|-|10.10
C68A|18.97|2.18|2.18|6.38|22.05|50.4|18.0|3.0|3.4|1.0|-|-|-|-|-|CI|-|-|1.60|13.4|0.35|2.10|9.95|1.85|-1.65|0.86|-|7.60
LJ75|17.70|1.65|1.75|4.31|15.50|28.95|13.0|2.5|2.7|0.9|-|-|-|72|34|OV|-|-|1.30|12.6|0.25|1.95|9.25|1.45|-1.35|0.72|-|4.47
C172|8.28|1.22|1.45|2.72|11.00|16.2|0|1.7|1.63|1.12|-|-|-|-|-|OV|-|-|-|-|-|0.85|2.75|1.27|-1.15|-|-|3.45
C208|12.67|1.73|1.88|4.52|15.88|25.96|0|3.0|2.05|1.15|-|-|-|-|-|-|-|-|-|-|-|1.35|4.85|1.78|-1.75|-|-|6.25
SR22|7.92|1.37|1.42|2.72|11.68|13.5|0|4.5|1.45|0.78|-|-|-|35|-|-|-|-|-|-|-|0.80|2.65|1.35|-1.08|-|-|3.85
PA28|7.30|1.22|1.32|2.25|10.80|15.8|0|7.0|1.60|1.05|-|-|-|-|-|-|-|-|-|-|-|0.75|2.55|1.52|-1.02|-|-|3.25
BE58|9.09|1.27|1.42|2.97|11.53|18.5|0|6.0|2.15|0.95|-|-|-|-|-|-|-|-|1.85|2.8|-0.25|0.90|3.45|1.45|-1.10|1.96|-|4.20
PC12|14.40|1.68|1.85|4.26|16.28|25.81|0|4.5|2.10|0.95|0.85|-|-|68|32|OV|-|-|-|-|-|1.55|5.65|2.26|-1.55|2.67|-|5.15
`;

const COLS = [
  'L','D','H','tailH','span','area','sweep','dihedral','rootChord','tipChord',
  'wingtipH','upperH','lowerH','cantDeg','tipSweepDeg','section','wheelbase','track',
  'engineY','engineX','engineZ','noseGearX','mainGearX','mainGearY','gearZ',
  'fanOrPropDia','rakedSpan','hTailSpan'
];
const numeric = new Set(COLS.filter((key) => !['section','engineY'].includes(key)));

function parseRows() {
  const out = Object.create(null);
  for (const line of DATA.trim().split(/\n+/)) {
    const [id, ...values] = line.trim().split('|');
    const spec = {};
    COLS.forEach((key, index) => {
      const raw = values[index];
      if (raw === undefined || raw === '' || raw === '-') return;
      if (key === 'engineY') {
        spec.engineStationsM = raw.split(',').map(Number).filter(Number.isFinite);
      } else if (numeric.has(key)) {
        const value = Number(raw);
        if (Number.isFinite(value)) spec[key] = value;
      } else if (key === 'section') {
        spec.section = ({ DB: 'double-bubble', DD: 'double-deck', OV: 'oval', CI: 'circular' })[raw] || null;
      }
    });
    out[id] = Object.freeze(spec);
  }
  return Object.freeze(out);
}

export const REFERENCE_GEOMETRY = parseRows();
export const REFERENCE_GEOMETRY_COUNT = Object.keys(REFERENCE_GEOMETRY).length;

export const A321NEO_SHARKLET = Object.freeze({
  mainWingRootChord: 6.30,
  mainWingTipChord: 1.45,
  mainWingTipSpan: 16.80,
  halfSpanAtWingletRoot: 17.90,
  rootTransitionSpan: 1.10,
  rootBlendRadius: 0.85,
  verticalRise: 2.40,
  cantDeg: 75,
  aftSweepDeg: 38,
  transitionStations: 6,
  airfoilThicknessRatio: 0.08,
  tipChord: 0.28,
});

export function a321NeoMainWingChordAt(eta) {
  const u = Math.max(0, Math.min(1, Number(eta) || 0));
  return A321NEO_SHARKLET.mainWingRootChord +
    (A321NEO_SHARKLET.mainWingTipChord - A321NEO_SHARKLET.mainWingRootChord) * u;
}

// Reference point conversion:
// source (aft, starboard, up) -> Skyreach (forward, up, starboard).
export function referencePointToLocal(point, noseX = 0) {
  return {
    x: noseX - Number(point.x || 0),
    y: Number(point.z || 0),
    z: Number(point.y || 0),
  };
}

// Apply dimensional references to a render-only aircraft clone. TYPES remains
// immutable so flight dynamics, mass, drag, and control logic are not rewritten.
export function applyReferenceGeometry(type) {
  const spec = REFERENCE_GEOMETRY[type.id];
  const engines = { ...type.engines };
  const gear = { ...type.gear };
  const htail = type.htail ? { ...type.htail } : type.htail;
  const t = {
    ...type,
    engines,
    gear,
    htail,
    vtail: type.vtail ? { ...type.vtail } : type.vtail,
    nose: type.nose ? { ...type.nose } : type.nose,
    tail: type.tail ? { ...type.tail } : type.tail,
    referenceGeometry: spec || null,
    airfoilProfile: type.cat === 'ga' || type.engines.type === 'turboprop' ? 'naca' : 'supercritical',
  };
  if (!spec) return t;

  for (const key of ['L','D','H','span','wingArea','sweep','dihedral','rootChord','tipChord']) {
    if (Number.isFinite(spec[key])) t[key] = spec[key];
  }
  if (Number.isFinite(spec.tailH)) t.height = spec.tailH;
  if (spec.section) t.fuselageSection = spec.section;
  const upperHeight = Number.isFinite(spec.upperH) ? spec.upperH : spec.wingtipH;
  if (Number.isFinite(upperHeight) && t.wingtip !== 'none' && t.wingtip !== 'raked' && t.wingtip !== 'raked787') {
    t.wingtipH = upperHeight;
  }

  // Batch 1 provides wheelbase/track; Batch 2 provides nose/main stations.
  if (Number.isFinite(spec.wheelbase)) gear.wb = spec.wheelbase;
  if (Number.isFinite(spec.track)) gear.track = spec.track;
  if (Number.isFinite(spec.noseGearX) && Number.isFinite(spec.mainGearX)) {
    // Keep the nose-leg attachment station used by the existing visual rig.
    // The wheel contact positions themselves are set from these exact nose/main stations in model.js.
    gear.wb = Math.max(0.1, spec.mainGearX - spec.noseGearX);
    if (Number.isFinite(spec.mainGearY)) gear.track = spec.mainGearY * 2;
    if (Number.isFinite(spec.gearZ)) gear.gearH = Math.abs(spec.gearZ);
  }
  if (Number.isFinite(spec.hTailSpan) && htail) htail.span = spec.hTailSpan;

  if (spec.engineStationsM?.length) {
    engines.referenceStationsM = [...spec.engineStationsM];
    if (engines.type === 'rear') engines.side = spec.engineStationsM[0];
  }
  if (Number.isFinite(spec.engineX) && Number.isFinite(spec.engineZ)) {
    engines.referenceMount = {
      x: spec.engineX,
      z: spec.engineZ,
      y: spec.engineStationsM?.[0] ?? null,
    };
  }
  if (Number.isFinite(spec.fanOrPropDia)) {
    if (engines.type === 'turboprop') engines.propD = spec.fanOrPropDia;
    else engines.fan = spec.fanOrPropDia;
  }

  return t;
}
