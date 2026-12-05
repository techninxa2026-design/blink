import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const directory = join(__dirname, '..', '..', 'uploads');
export async function importGoogleAvatar(picture?: string): Promise<string | undefined> {
  if (!picture) return;
  try {
    const url = new URL(picture);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !/^(?:lh[0-9]+\.googleusercontent\.com)$/.test(url.hostname)) return;
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const limit = 2 * 1024 * 1024;
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) return;
    const type = response.headers.get('content-type')?.split(';')[0];
    if (type !== 'image/jpeg' && type !== 'image/png' && type !== 'image/webp') return;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); return; }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks);
    const extension = type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 ? '.jpg' :
      type === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? '.png' :
      type === 'image/webp' && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP' ? '.webp' : undefined;
    if (!extension) return;
    const key = randomUUID() + extension;
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, key), bytes, { flag: 'wx' });
    return key;
  } catch { return; }
}
export async function removeImportedAvatar(key: string) {
  await unlink(join(directory, key)).catch(() => undefined);
}
