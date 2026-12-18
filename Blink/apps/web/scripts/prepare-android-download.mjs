import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The signed binary is staged outside Git by the release operator. Normal
// developer/CI builds intentionally contain a useful "not available" page.
const dist = fileURLToPath(new URL('../dist/app/download/', import.meta.url));
const dir = process.env.BLINK_ANDROID_RELEASE_DIR;
if (!dir) {
  console.log('Android download page: no approved APK staged.');
} else {
  const source = resolve(dir, 'blink-android.apk');
  const meta = JSON.parse(await readFile(resolve(dir, 'blink-android.json'), 'utf8'));
  const checksum = (await readFile(resolve(dir, 'blink-android.apk.sha256'), 'utf8')).trim();
  assert.equal(meta.package, 'com.techinxa.blink_android');
  assert.match(meta.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isSafeInteger(meta.build) && meta.build > 0);
  assert.match(meta.commit, /^[0-9a-f]{40}$/);
  assert.match(meta.sha256, /^[0-9a-f]{64}$/);
  assert.equal(checksum, meta.sha256 + '  blink-android.apk');
  const info = await stat(source);
  assert.ok(info.isFile() && info.size > 0 && info.size <= 250_000_000);
  assert.equal(info.size, meta.size);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  assert.equal(hash.digest('hex'), meta.sha256, 'Staged APK checksum mismatch');
  await copyFile(source, resolve(dist, 'blink-android.apk'));
  await writeFile(resolve(dist, 'blink-android.apk.sha256'), checksum + '\n');
  const page = resolve(dist, 'index.html');
  const html = await readFile(page, 'utf8');
  const marker = /<!-- BLINK_APK_STATUS_START -->[\s\S]*?<!-- BLINK_APK_STATUS_END -->/;
  assert.ok(marker.test(html));
  const content = `<p class="download-meta">Version ${meta.version} (build ${meta.build}) · ${(meta.size / 1_000_000).toFixed(1)} MB · Android APK</p>
        <a class="button" href="/app/download/blink-android.apk" download="blink-android.apk">Download Blink APK</a>
        <p class="download-checksum"><a href="/app/download/blink-android.apk.sha256">SHA-256 checksum</a>: <code>${meta.sha256}</code></p>`;
  await writeFile(page, html.replace(marker, content));
  console.log(`Verified Android download staged: ${meta.version}+${meta.build}`);
}
