#!/usr/bin/env node
import { writeFileSync } from 'fs';
import { gunzipSync } from 'zlib';
const data = gunzipSync(Buffer.from('PLACEHOLDER_B64', 'base64'));
writeFileSync('src/aircraft/types.js', data);
console.log('Restored src/aircraft/types.js (' + data.length + ' bytes)');
