#!/bin/sh
# Build the hosted copy: source goes into a per-commit folder so browsers never mix cached old and new modules.
set -e
OUT=${1:-../skyreach-dist}
V=v$(git rev-parse --short HEAD)
rm -rf "$OUT" && mkdir -p "$OUT/$V"
git archive HEAD src | tar -x -C "$OUT/$V"
cp index.html "$OUT/"
sed -i "s#\"src/#\"$V/src/#g; s#\"./src/#\"./$V/src/#g" "$OUT/index.html"
# the hosted preview has no browser storage: keep joystick settings in memory there
sed -i "s#try { this.saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { this.saved = {}; }#this.saved = (globalThis.__skyJoyStore ||= {});#; s#try { localStorage.setItem(STORE, JSON.stringify(this.saved)); } catch { /\* storage unavailable \*/ }#globalThis.__skyJoyStore = this.saved;#; s#saved in localStorage per device name#kept in memory per device name#" "$OUT/$V/src/core/joystick.js"
echo "$OUT/$V"
