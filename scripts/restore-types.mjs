#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ref = process.env.SKYREACH_RESTORE_REF || '5f312e768042601c3bc557c4a7c9bfe4410567a4';
const path = ref + ':src/aircraft/types.js';
const source = execFileSync('git', ['show', path], { encoding: 'utf8' });
if (!source.includes('export const TYPES') || !source.includes('export const AIRLINES')) {
  throw new Error('The selected Git revision does not contain a complete aircraft type catalogue.');
}
writeFileSync('src/aircraft/types.js', source);
console.log('Restored src/aircraft/types.js from ' + ref + ' (' + source.length + ' characters)');
