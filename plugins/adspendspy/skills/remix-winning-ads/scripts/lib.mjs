// Shared helpers for the remix-winning-ads scripts. No dependencies (Node 18+).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** True when the module is the script node was started with. */
export function isMain(metaUrl) {
  return Boolean(process.argv[1]) && fileURLToPath(metaUrl) === resolve(process.argv[1]);
}

export function readJson(path, label = 'file') {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    fail(`Cannot read ${label} ${path}: ${e.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    fail(`${label} ${path} is not valid JSON: ${e.message}`);
  }
}

export function fail(message, code = 2) {
  console.error(message);
  process.exit(code);
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 0) {
      out[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[a.slice(2)] = argv[++i];
    } else {
      out[a.slice(2)] = true;
    }
  }
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: '-', hellip: '...' };

/** Lowercased words (letters/digits, inner apostrophes kept), HTML stripped. */
export function toWords(raw) {
  const text = String(raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? ' ')
    .replace(/[‘’]/g, "'")
    .toLowerCase();
  return text.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
}

/** Runs of >= min consecutive words of `candidate` that also occur in any source text. */
export function sharedRuns(sources, candidate, min = 8) {
  const shingles = new Set();
  for (const source of sources) {
    const w = toWords(source);
    for (let i = 0; i + min <= w.length; i++) shingles.add(w.slice(i, i + min).join(' '));
  }
  const words = toWords(candidate);
  const runs = [];
  let i = 0;
  while (i + min <= words.length) {
    if (!shingles.has(words.slice(i, i + min).join(' '))) {
      i++;
      continue;
    }
    let end = i + min;
    while (end < words.length && shingles.has(words.slice(end - min + 1, end + 1).join(' '))) end++;
    runs.push(words.slice(i, end).join(' '));
    i = end;
  }
  return runs;
}

export const HEX_RE = /#[0-9a-f]{6}\b/gi;

export function hexesIn(text) {
  return [...new Set((String(text ?? '').match(HEX_RE) || []).map((h) => h.toUpperCase()))];
}

export function kitDir(kitPath) {
  return dirname(resolve(kitPath));
}

/** Resolves a kit-relative asset path; null when it escapes the kit folder or is a URL. */
export function kitAsset(kitPath, assetPath) {
  if (typeof assetPath !== 'string' || assetPath === '' || /^[a-z]+:/i.test(assetPath) || isAbsolute(assetPath)) return null;
  const base = kitDir(kitPath);
  const full = resolve(base, assetPath);
  const rel = relative(base, full);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return full;
}

export function assetExists(kitPath, assetPath) {
  const full = kitAsset(kitPath, assetPath);
  return full !== null && existsSync(full);
}

/** Resolves the kit of a pack: --kit wins, else pack.kit_path relative to the pack file. */
export function resolveKitPath(packPath, pack, explicit) {
  if (typeof explicit === 'string') return resolve(explicit);
  if (typeof pack?.kit_path === 'string') return resolve(dirname(resolve(packPath)), pack.kit_path);
  return null;
}

/** on_image_text entries are strings or {text, weight, size} blocks. */
export function blockText(block) {
  return typeof block === 'string' ? block : String(block?.text ?? '');
}

export function variantCopyFields(variant) {
  // mock_only blocks are labels for the board mock ("[founder next to the book]"), not ad text.
  const blocks = Array.isArray(variant.on_image_text) ? variant.on_image_text.filter((b) => !(b && typeof b === 'object' && b.mock_only)) : null;
  return {
    on_image_text: blocks ? blocks.map(blockText).join('\n') : blockText(variant.on_image_text),
    primary_text: String(variant.primary_text ?? ''),
    headline: String(variant.headline ?? ''),
    cta: String(variant.cta ?? ''),
  };
}

export function variantPromptText(variant) {
  const parts = [variant?.prompt?.text ?? ''];
  if (variant?.video_prompt) parts.push(typeof variant.video_prompt === 'string' ? variant.video_prompt : variant.video_prompt.text ?? '');
  return parts.join('\n');
}

/** Sentences with 4+ words. */
export function sentences(text) {
  return String(text ?? '').split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter((s) => toWords(s).length >= 4);
}

/**
 * Fidelity of a variant: visual "clone" (the original's look 1:1) or "brand" (layout kept, brand look);
 * copy "clone" (the original's sentence frames 1:1, specifics swapped) or "adapt" (own sentences).
 * Variant value wins over the pack default; the default is clone/clone (decision 2026-12-11).
 */
export function fidelityOf(pack, variant) {
  const visual = variant?.fidelity?.visual ?? pack?.fidelity?.visual ?? 'clone';
  const copy = variant?.fidelity?.copy ?? pack?.fidelity?.copy ?? 'clone';
  return { visual, copy };
}

export const PLACEHOLDER_RE = /\[\[[^\]]*\]\]/g;

export function stripPlaceholders(text) {
  return String(text ?? '').replace(PLACEHOLDER_RE, ' ');
}
