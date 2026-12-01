// Run on macOS: node --env-file=.env.local scripts/create-video-posters.cjs
// Produces JPEGs from optimized playback copies; originals are never accessed or changed.
const { createClient } = require('@supabase/supabase-js');
const { spawn, spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw Error('Missing server-side Supabase credentials');
const db = createClient(url, key, { auth: { persistSession: false } });
const scratch = mkdtempSync(join(tmpdir(), 'wedding-posters-'));
const binary = join(scratch, 'poster');
function render(signedUrl, path) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [path], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(Number(out.trim())) : reject(Error(err.trim() || 'No se pudo generar la miniatura')));
    child.stdin.end(signedUrl + '\n');
  });
}
(async () => {
  const compiled = spawnSync('/usr/bin/swiftc', [join(__dirname, 'create-video-poster.swift'), '-o', binary], { encoding: 'utf8' });
  if (compiled.status !== 0) throw Error(compiled.stderr || 'No se pudo compilar el procesador');
  const rows = [];
  for (let start = 0;; start += 1000) {
    const result = await db.from('wedding_guest_photos').select('id').like('content_type', 'video/%').not('completed_at', 'is', null).order('id').range(start, start + 999);
    if (result.error) throw result.error;
    rows.push(...result.data);
    if (result.data.length < 1000) break;
  }
  let next = 0, done = 0, skipped = 0, failed = 0;
  async function worker() {
    while (next < rows.length) {
      const { id } = rows[next++];
      const output = join(scratch, `${id}.jpg`);
      try {
        const existing = await db.storage.from('wedding-guest-video-posters').list('', { search: id, limit: 100 });
        if (existing.error) throw existing.error;
        if (existing.data.some(file => file.name === `${id}.jpg` || file.name.startsWith(`${id}-`))) { skipped++; continue; }
        const signed = await db.storage.from('wedding-guest-video-playback').createSignedUrl(`${id}.mp4`, 600);
        if (signed.error) throw signed.error;
        const seconds = await render(signed.data.signedUrl, output);
        if (!Number.isFinite(seconds) || seconds <= 0) throw Error('Duración inválida');
        const name = `${id}-${Math.round(seconds)}.jpg`;
        const data = readFileSync(output);
        const upload = await db.storage.from('wedding-guest-video-posters').upload(name, data, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false });
        if (upload.error) throw upload.error;
        const info = await db.storage.from('wedding-guest-video-posters').info(name);
        if (info.error || info.data?.size !== data.length) throw Error('No se pudo verificar la miniatura');
        done++; console.log(`Miniatura ${done} lista`);
      } catch (error) { failed++; console.error(`Falló ${id}: ${error.message}`); }
      finally { rmSync(output, { force: true }); }
    }
  }
  await Promise.all(Array.from({length:3}, () => worker()));
  console.log(JSON.stringify({ created: done, existing: skipped, failed, total: rows.length }));
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => rmSync(scratch, { recursive: true, force: true }));
