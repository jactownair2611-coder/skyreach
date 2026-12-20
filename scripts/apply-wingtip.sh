#!/usr/bin/env bash
# Apply wingtip overhaul on a clean skyreach checkout (master at parent of placeholder commit)
set -euo pipefail
cd "$(dirname "$0")/.."
# If model.js is placeholder, restore from git first:
if grep -q PLACEHOLDER_MODEL src/aircraft/model.js 2>/dev/null; then
  git checkout a86004b10bf46bb6f3e27f19670c6f2197353954 -- src/aircraft/model.js src/aircraft/types.js
fi
patch -p1 < scripts/wingtip.patch
echo "Wingtip overhaul applied."
