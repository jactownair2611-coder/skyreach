#!/usr/bin/env bash
# Restore Skyreach aircraft files and apply wingtip overhaul.
# Run: bash scripts/fix-wingtip.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
GOOD="${SKYREACH_RESTORE_REF:-5f312e768042601c3bc557c4a7c9bfe4410567a4}"

echo "==> Checking tracked wingtip station geometry"
test -s src/aircraft/wingtip/stations.js
node --check src/aircraft/wingtip/stations.js

echo "==> Restoring model.js and types.js from $GOOD"
git show "$GOOD:src/aircraft/model.js" > src/aircraft/model.js
git show "$GOOD:src/aircraft/types.js" > src/aircraft/types.js

echo "==> Preserve Boeing 737-800 factory blended winglets; MAX 8 stays on its own scimitar configuration"

echo "==> model.js: wire wingtipGeometry module"
python3 - <<'PY'
from pathlib import Path
p = Path('src/aircraft/model.js')
orig = p.read_text()
if "from './wingtipGeometry.js'" in orig:
    print('model.js already wired')
    raise SystemExit(0)
start = orig.find('function wingtipHeightFor')
end = orig.find('// Build one wing side.')
if start < 0 or end < 0:
    raise SystemExit('model.js: could not find wingtip functions to replace')
section = orig.rfind('// ---------------------------------------------------------------- wing', 0, start)
if section < 0:
    raise SystemExit('model.js: missing wing section marker')
new_model = (
    orig[:section]
    + "import { wingtipHeightFor, hasDualWingtip, wingPlanform, wingletStations, ventralStations } from './wingtipGeometry.js';\n\n"
    + "// ---------------------------------------------------------------- wing\n"
    + "// Wingtip geometry: see wingtipGeometry.js (realistic devices + split scimitar)\n"
    + orig[end:]
)
old_attach = """    if (t.wingtip === 'scimitar' || t.wingtip === 'a320fence') {
      const fence = t.wingtip === 'a320fence';
      const lowerRoot = {
        ...tip,
        le: tip.le.clone().add(V(-tip.chord * (fence ? 0.08 : 0.12), 0, 0)),
        chord: tip.chord * (fence ? 0.56 : 0.62),
      };
      fixed.push(loft([lowerRoot, ...ventralStations(t, tip, side)], 0, 1, { N, capStart: true }));
    }"""
new_attach = """    if (hasDualWingtip(t.wingtip) || t.wingtip === 'a380fence') {
      const fence = t.wingtip === 'a320fence' || t.wingtip === 'a380fence';
      const split = t.wingtip === 'splitScimitar';
      const lowerRoot = {
        ...tip,
        le: tip.le.clone().add(V(-tip.chord * (fence ? 0.07 : split ? 0.10 : 0.12), 0, 0)),
        chord: tip.chord * (fence ? 0.52 : split ? 0.55 : 0.60),
        tc: tip.tc * 0.95,
      };
      const vent = ventralStations(t, tip, side);
      if (vent.length) fixed.push(loft([lowerRoot, ...vent], 0, 1, { N, capStart: true }));
    }"""
if old_attach not in new_model:
    raise SystemExit('model.js: dual-blade attach block not found')
new_model = new_model.replace(old_attach, new_attach)
new_model = new_model.replace(
    "    const tipExt = (t.wingtip === 'none' || raked) ? 0 : 0.3;\n    const z0 = t.highWing ? 0 : (t.D || 3) * 0.375;",
    "    const tipExt = (t.wingtip === 'none' || raked) ? 0 : (t.wingtipStub ?? 0.28);\n    const z0 = t.highWing ? 0 : (t.D || 3) * 0.375;",
    1,
)
p.write_text(new_model)
print('model.js updated')
PY

for f in src/aircraft/wingtipGeometry.js src/aircraft/wingtip/planform.js src/aircraft/wingtip/ventral.js src/aircraft/wingtip/stations.js; do
  if [ ! -f "$f" ]; then
    echo "ERROR: missing $f"
    exit 1
  fi
done

echo "==> Done. Review and commit:"
echo "    git add src/aircraft/model.js src/aircraft/types.js src/aircraft/wingtipGeometry.js src/aircraft/wingtip"
echo "    git commit -m 'Realistic wingtip overhaul + 737NG split scimitar'"
echo "    git push"
