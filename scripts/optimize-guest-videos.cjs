// Run on macOS: node --env-file=.env.local scripts/optimize-guest-videos.cjs
// Reads originals only. Optimized copies are written to a separate private bucket.
const { createClient } = require('@supabase/supabase-js');
const tus = require('tus-js-client');
const { spawnSync } = require('node:child_process');
const { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync, readFileSync } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw Error('Missing server-side Supabase credentials');
const db = createClient(url, key, { auth: { persistSession: false } });
const originalBucket = 'wedding-guest-photos';
const outputBucket = 'wedding-guest-video-playback';
const scratch = mkdtempSync(join(tmpdir(), 'wedding-video-'));
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (result.status !== 0) throw Error(`${command} failed: ${(result.stderr || result.stdout).slice(-1000)}`);
  return result.stdout;
}
function probe(path) { return JSON.parse(run(join(scratch, 'probe'), [path])); }
async function retry(operation) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await operation(); }
    catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw lastError;
}
async function upload(path, objectName) {
  const size = statSync(path).size;
  if (size <= 6 * 1024 * 1024) {
    const result = await db.storage.from(outputBucket).upload(objectName, readFileSync(path), { contentType: 'video/mp4', cacheControl: '3600', upsert: false });
    if (result.error) throw result.error;
    return;
  }
  const hostname = new URL(url).hostname.replace(/\.supabase\.co$/, '.storage.supabase.co');
  await new Promise((resolve, reject) => {
    const transfer = new tus.Upload(createReadStream(path), {
      endpoint: `https://${hostname}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${key}`, apikey: key },
      metadata: { bucketName: outputBucket, objectName, contentType: 'video/mp4', cacheControl: '3600' },
      uploadSize: size, chunkSize: 6 * 1024 * 1024, retryDelays: [0, 3000, 5000, 10000, 20000],
      onError: reject, onSuccess: resolve,
    });
    transfer.start();
  });
}
async function main() {
  run('/usr/bin/swiftc', [join(__dirname, 'probe-guest-video.swift'), '-o', join(scratch, 'probe')]);
  const buckets = await db.storage.listBuckets();
  if (buckets.error) throw buckets.error;
  if (!buckets.data.some(bucket => bucket.id === outputBucket)) {
    const created = await db.storage.createBucket(outputBucket, { public: false, allowedMimeTypes: ['video/mp4'], fileSizeLimit: 1073741824 });
    if (created.error) throw created.error;
  }
  const rows = [];
  for (let start = 0;; start += 1000) {
    const result = await db.from('wedding_guest_photos').select('id,object_path,file_size').like('content_type', 'video/%').not('completed_at', 'is', null).order('id').range(start, start + 999);
    if (result.error) throw result.error;
    rows.push(...result.data);
    if (result.data.length < 1000) break;
  }
  const limit = Number(process.env.VIDEO_LIMIT || rows.length);
  let done = 0, skipped = 0, failed = 0;
  for (const item of rows) {
    if (process.env.VIDEO_ID && item.id !== process.env.VIDEO_ID) continue;
    if (done + failed >= limit) break;
    const objectName = `${item.id}.mp4`;
    const existing = await retry(async () => {
      const result = await db.storage.from(outputBucket).list('', { search: objectName, limit: 100 });
      if (result.error) throw result.error;
      return result;
    });
    if (existing.data.some(file => file.name === objectName)) { skipped++; continue; }
    const source = join(scratch, `source-${item.id}${item.object_path.match(/\.[a-z0-9]+$/i)?.[0] || '.mov'}`);
    const output = join(scratch, `output-${item.id}.mp4`);
    try {
      await retry(async () => {
        rmSync(source, { force: true });
        const signed = await db.storage.from(originalBucket).createSignedUrl(item.object_path, 3600);
        if (signed.error) throw signed.error;
        const response = await fetch(signed.data.signedUrl);
        if (!response.ok || !response.body) throw Error(`Download failed (${response.status})`);
        await pipeline(Readable.fromWeb(response.body), createWriteStream(source, { flags: 'wx' }));
        if (statSync(source).size !== Number(item.file_size)) throw Error('Downloaded size does not match the original');
      });
      const original = probe(source);
      // The 1080 preset can retain a 1440px short edge for 4:3 footage.
      // Use the 720 preset for those clips so both dimensions stay within 1080p.
      const aspect = Math.max(original.width, original.height) / Math.min(original.width, original.height);
      const preset = aspect < 16 / 9 - 0.01 ? 'Preset1280x720' : 'Preset1920x1080';
      run('/usr/bin/avconvert', ['--source', source, '--preset', preset, '--output', output]);
      const converted = probe(output);
      if (Math.abs(original.duration - converted.duration) > Math.max(0.5, original.duration * 0.01) || (original.audio && !converted.audio) || Math.max(converted.width, converted.height) > 1920 || Math.min(converted.width, converted.height) > 1080) throw Error(`Converted video failed validation: source=${JSON.stringify(original)} output=${JSON.stringify(converted)}`);
      const file = readFileSync(output);
      if (file.indexOf('moov') < 0 || file.indexOf('mdat') < 0 || file.indexOf('moov') > file.indexOf('mdat')) throw Error('Converted video is not optimized for playback');
      await upload(output, objectName);
      await retry(async () => {
        const uploaded = await db.storage.from(outputBucket).info(objectName);
        if (uploaded.error || Number(uploaded.data?.size) !== file.length) throw Error('Uploaded copy size could not be verified');
      });
      done++;
      console.log(`OK ${done}: ${(item.file_size / 1048576).toFixed(1)} -> ${(file.length / 1048576).toFixed(1)} MB; ${converted.width}x${converted.height}`);
    } catch (error) { failed++; console.error(`FAILED ${item.id}: ${error.message}`); }
    finally { rmSync(source, { force: true }); rmSync(output, { force: true }); }
  }
  console.log(`Finished: ${done} created, ${skipped} already present, ${failed} failed, ${rows.length} total.`);
  if (failed) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => rmSync(scratch, { recursive: true, force: true }));
