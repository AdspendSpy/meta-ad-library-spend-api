#!/usr/bin/env node
// Generates the images of a remix pack with the OpenAI image API (gpt-image-2.6), billed to the
// user's own OPENAI_API_KEY. Without --yes it only prints the plan (dry run).
// Usage: node openai-image.mjs --pack remix-pack.json [--kit brand-kit.json] [--remix 0|all]
//        [--variant V1|all] [--max 3] [--model gpt-image-2.6-flare] [--quality high] [--yes] [--force]
// Reference images are kit files, plus the original ad as the LAST image when a visual-clone variant
// sets prompt.layout_reference "original" (downloaded from AdSpendSpy's R2 copy into <pack dir>/refs/).
// Variants with lint errors (lint-report.json next to the pack) are skipped unless --force.
// Results go to <pack dir>/out/ and into variants[].outputs.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { kitAsset, parseArgs, readJson, resolveKitPath } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (typeof args.pack !== 'string') {
  console.error('Usage: node openai-image.mjs --pack remix-pack.json [--kit brand-kit.json] [--remix 0|all] [--variant V1|all] [--max 3] [--yes]');
  process.exit(2);
}
const packPath = resolve(args.pack);
const pack = readJson(packPath, 'remix pack');
const kitPath = resolveKitPath(packPath, pack, args.kit);
if (!kitPath || !existsSync(kitPath)) {
  console.error('Brand kit not found: pass --kit or set kit_path in the pack.');
  process.exit(2);
}
const max = Math.max(1, Number(args.max) || 3);
const wantRemix = args.remix === undefined || args.remix === 'all' ? null : Number(args.remix);
const wantVariant = args.variant === undefined || args.variant === 'all' ? null : String(args.variant);
const lintPath = join(dirname(packPath), 'lint-report.json');
const lint = existsSync(lintPath) ? JSON.parse(readFileSync(lintPath, 'utf8')) : null;

const jobs = [];
(pack.remixes || []).forEach((remix, r) => {
  if (wantRemix !== null && r !== wantRemix) return;
  for (const variant of remix.variants || []) {
    if (wantVariant !== null && variant.id !== wantVariant) continue;
    const blocked = lint?.variants?.find((v) => v.remix === r && v.id === variant.id && !v.ok);
    if (blocked && !args.force) {
      console.log(`skip remix ${r} ${variant.id}: lint errors (${blocked.errors.length}); fix them or pass --force`);
      continue;
    }
    const refs = (variant.prompt?.reference_images || []).map((ref) => {
      const full = kitAsset(kitPath, ref);
      if (!full || !existsSync(full)) {
        console.error(`remix ${r} ${variant.id}: reference "${ref}" is not a file inside the kit folder`);
        process.exit(2);
      }
      return full;
    });
    if (variant.prompt?.layout_reference === 'original') {
      const url = String(remix.original?.image_url ?? '');
      if (!/^https:\/\/[a-z0-9-]+\.r2\.dev\/[^\s]+$/i.test(url)) {
        console.error(`remix ${r} ${variant.id}: layout_reference needs the original's AdSpendSpy image URL (https://….r2.dev/…)`);
        process.exit(2);
      }
      refs.push({ url, id: remix.original.internal_ad_id });
    }
    if (!String(variant.prompt?.text ?? '').trim()) {
      console.error(`remix ${r} ${variant.id}: prompt.text is empty`);
      process.exit(2);
    }
    jobs.push({ r, variant, refs });
  }
});

if (jobs.length === 0) {
  console.log('Nothing to generate.');
  process.exit(0);
}
const model = typeof args.model === 'string' ? args.model : null;
console.log(`Plan: ${jobs.length} image(s), billed to your OpenAI key.`);
for (const { r, variant, refs } of jobs) {
  console.log(`  remix ${r} ${variant.id}: ${model ?? variant.prompt?.model ?? 'gpt-image-2.6-flare'}, ${variant.size ?? '1024x1280'}, quality ${args.quality ?? variant.prompt?.quality ?? 'high'}, ${refs.length} reference image(s): ${refs.map((f) => (typeof f === 'string' ? basename(f) : `original ad ${f.id} (layout reference)`)).join(', ') || 'none'}, prompt ${String(variant.prompt.text).length} chars`);
}
if (jobs.length > max) {
  console.error(`${jobs.length} images exceed --max ${max}. Narrow --remix/--variant or raise --max after the user agreed.`);
  process.exit(1);
}
if (!args.yes) {
  console.log('Dry run. Re-run with --yes after the user agreed to the cost.');
  process.exit(0);
}
const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error('OPENAI_API_KEY is not set.');
  process.exit(2);
}

// Layout references: the original ad's permanent AdSpendSpy copy, fetched once per run.
for (const job of jobs) {
  for (let i = 0; i < job.refs.length; i++) {
    const ref = job.refs[i];
    if (typeof ref === 'string') continue;
    const refDir = join(dirname(packPath), 'refs');
    mkdirSync(refDir, { recursive: true });
    const ext = (ref.url.match(/\.(png|jpe?g|webp)(?:$|\?)/i)?.[1] ?? 'jpg').toLowerCase();
    const file = join(refDir, `original-${ref.id}.${ext}`);
    if (!existsSync(file)) {
      const response = await fetch(ref.url);
      if (!response.ok) {
        console.error(`Could not load the layout reference ${ref.url}: HTTP ${response.status}`);
        process.exit(1);
      }
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    job.refs[i] = file;
  }
}

const outDir = join(dirname(packPath), 'out');
mkdirSync(outDir, { recursive: true });
const mime = (f) => (/\.png$/i.test(f) ? 'image/png' : /\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg');

async function call({ variant, refs }) {
  const body = {
    model: model ?? variant.prompt?.model ?? 'gpt-image-2.6-flare',
    prompt: String(variant.prompt.text),
    size: variant.size ?? '1024x1280',
    quality: args.quality ?? variant.prompt?.quality ?? 'high',
    n: 1,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600_000);
  try {
    let response;
    if (refs.length) {
      const form = new FormData();
      for (const [k, v] of Object.entries(body)) form.append(k, String(v));
      for (const f of refs) form.append('image[]', new Blob([readFileSync(f)], { type: mime(f) }), basename(f));
      response = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: controller.signal });
    } else {
      response = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json?.error?.message || `HTTP ${response.status}`);
    const b64 = json?.data?.[0]?.b64_json;
    if (!b64) throw new Error('no image in the answer');
    return { bytes: Buffer.from(b64, 'base64'), model: body.model, usage: json.usage ?? null };
  } finally {
    clearTimeout(timer);
  }
}

let failed = 0;
for (const job of jobs) {
  const { r, variant } = job;
  try {
    const result = await call(job);
    let file = join(outDir, `remix${r}-${variant.id}.png`);
    for (let i = 2; existsSync(file); i++) file = join(outDir, `remix${r}-${variant.id}-${i}.png`);
    writeFileSync(file, result.bytes);
    variant.outputs = Array.isArray(variant.outputs) ? variant.outputs : [];
    variant.outputs.push({ path: relative(dirname(packPath), file), model: result.model, created_at: new Date().toISOString() });
    writeFileSync(packPath, JSON.stringify(pack, null, 2) + '\n');
    console.log(`ok   remix ${r} ${variant.id} -> ${relative(process.cwd(), file)}`);
  } catch (e) {
    failed++;
    console.error(`fail remix ${r} ${variant.id}: ${e.name === 'AbortError' ? 'timeout after 600 s (billing state unknown, check your OpenAI usage before retrying)' : e.message}`);
  }
}
process.exit(failed ? 1 : 0);
