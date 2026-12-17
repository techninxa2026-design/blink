import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const dist=new URL('../dist/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('.vite/manifest.json',dist),'utf8'));
const entry=manifest['index.html'];
assert.ok(entry?.isEntry,'Missing Vite HTML entry');
const seen=new Set(), assets=new Set();
function visit(key) {
  if(seen.has(key)) return;
  seen.add(key);
  const chunk=manifest[key];assert.ok(chunk,'Missing chunk '+key);
  if(chunk.file.endsWith('.js')) assets.add(chunk.file);
  for(const child of chunk.imports||[]) visit(child);
}
visit('index.html');
const bytes=[...assets].reduce((sum,path)=>sum+gzipSync(readFileSync(new URL(path,dist))).length,0);
const lazy=Object.entries(manifest).filter(([key,value])=>value.isDynamicEntry&&!seen.has(key));
assert.ok(lazy.length>=10,'Expected separate on-demand feature chunks');
const previous=176210;
assert.ok(bytes<previous,`Initial compressed JavaScript ${bytes} must be below previous 176210 bytes`);
console.log(`Initial JavaScript (entry and static imports, gzip): ${bytes} bytes; previous single bundle ~${previous} bytes; ${lazy.length} on-demand entries`);
