#!/usr/bin/env node
// Lints a remix pack (adspendspy.remix-pack/v1) against its brand kit and the original ads.
// Usage: node prompt-lint.mjs <remix-pack.json> [--kit brand-kit.json] [--evidence evidence.json]
//        [--out lint-report.json] [--min 8] [--json]
// Errors block generation; warnings are shown on the board. Exit 1 on any error.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assetExists, hexesIn, isMain, parseArgs, PLACEHOLDER_RE, readJson, resolveKitPath, sharedRuns,
  stripPlaceholders, toWords, variantCopyFields, variantPromptText,
} from './lib.mjs';

// Meta personal attributes: copy that asserts or implies the reader's condition.
const PERSONAL_ATTRIBUTE_RES = [
  /\b(are|r) (you|u)\b[^.?!\n]{0,40}\b(overweight|fat|obese|diabetic|depressed|anxious|in debt|broke|bald|balding|single|divorced|infertile|sick|ill|addicted|gay|lesbian|christian|muslim|jewish|pregnant)\b/i,
  /\b(your|ur)\b[^.?!\n]{0,25}\b(diabetes|depression|anxiety|debt|acne|hair loss|erectile|infertility|obesity|bankruptcy|credit score|addiction)\b/i,
  /\b(struggling|suffering|dealing) with (your )?(weight|debt|diabetes|depression|anxiety|acne|hair loss|addiction|infertility)\b/i,
  /\bother (diabetics|singles|christians|muslims|addicts|divorcees|introverts)\b/i,
];
const SUPERLATIVE_RE = /(#\s?1\b|\bnumber one\b|\bno\.?\s?1\b|\bbest\b|\bfastest\b|\bcheapest\b|\bworld'?s first\b|\bguaranteed?\b|\b100% (safe|natural|effective)\b|\bcure[sd]?\b)/gi;
const NUMBER_RE = /(?:[$€£¥]\s?\d[\d.,]*\s?[kKmM]?|\d[\d.,]*\s?(?:%|x\b|×|[kKmM]\b|\+)?)/g;
const FAKE_UI_RE = /\b(play button|notification (badge|dot)|close button|close ["']?x["']?|unread (message|badge)|messenger bubble|fake (ui|button|interface)|like button)\b/i;
const OPENAI_SIZE_RE = /^(\d{2,4})x(\d{2,4})$/;
const ASPECTS = { '1:1': 1, '4:5': 0.8, '9:16': 0.5625, '16:9': 16 / 9, '1.91:1': 1.91, '2:3': 2 / 3, '3:2': 1.5 };

function normalizeNumber(token) {
  return token.replace(/[\s$€£¥,]/g, '').replace(/[.]+$/, '').replace(/\.0+$/, '').toLowerCase();
}

function negated(text, index) {
  return /\b(no|not|never|without|avoid)\b[^.\n]{0,25}$/i.test(text.slice(Math.max(0, index - 40), index));
}

function sourceTextsFor(remix, evidence) {
  const id = remix?.original?.internal_ad_id;
  const creative = (evidence?.creatives || []).find((c) => c.internal_ad_id === id);
  const texts = [];
  if (creative) {
    texts.push(creative.copy?.primary_text, creative.copy?.headline, creative.hook?.text, creative.media?.transcript);
    for (const card of creative.cards || []) texts.push(card.title, card.body_text, card.link_description);
  }
  const o = remix?.original || {};
  texts.push(o.hook, o.primary_text, o.headline, o.transcript, ...(Array.isArray(o.on_image_text) ? o.on_image_text : [o.on_image_text]));
  return texts.filter((t) => typeof t === 'string' && t.trim() !== '');
}

function advertiserNamesFor(remix, evidence, kit) {
  const names = new Set();
  const add = (n) => {
    const v = String(n ?? '').trim();
    if (v.length >= 3 && v.toLowerCase() !== String(kit.brand_name ?? '').trim().toLowerCase()) names.add(v);
  };
  add(remix?.original?.advertiser);
  const id = remix?.original?.internal_ad_id;
  const creative = (evidence?.creatives || []).find((c) => c.internal_ad_id === id);
  if (creative) add(creative.advertiser);
  return [...names];
}

function advertiserMediaUrls(remix, evidence) {
  const urls = new Set([remix?.original?.image_url, remix?.original?.video_url].filter(Boolean));
  for (const c of evidence?.creatives || []) {
    for (const u of [c.media?.image_url, c.media?.video_url, c.media?.thumbnail_url]) if (u) urls.add(u);
    for (const card of c.cards || []) for (const u of [card.image_url, card.video_url]) if (u) urls.add(u);
    for (const s of c.same_copy_variants || []) if (s.image_url) urls.add(s.image_url);
  }
  return urls;
}

function kitCorpus(kit) {
  const parts = [];
  for (const u of kit.usps || []) if (u?.proof !== null && u?.proof !== undefined && u?.proof !== '') parts.push(u.claim, u.proof, u.source);
  for (const p of kit.products || []) parts.push(p.name, p.price, p.offer);
  for (const d of kit.compliance?.required_disclaimers || []) parts.push(d);
  // Who the ad addresses is targeting, not a claim: "agencies with 5 to 50 people" may be named.
  parts.push(kit.brand_name, kit.audience?.who, kit.voice?.sample);
  return parts.filter((x) => x !== undefined && x !== null).map(String).join('\n');
}

export function lintPack(pack, kit, { kitPath, evidence = null, min = 8 } = {}) {
  const report = { ok: true, errors: 0, warnings: 0, kit: kit.slug ?? null, pack_errors: [], variants: [] };
  if (pack.schema !== 'adspendspy.remix-pack/v1') report.pack_errors.push('schema must be "adspendspy.remix-pack/v1"');
  if (pack.brand_slug && kit.slug && pack.brand_slug !== kit.slug) report.pack_errors.push(`pack is for "${pack.brand_slug}" but the kit is "${kit.slug}": never mix brands`);
  if (!Array.isArray(pack.remixes) || pack.remixes.length === 0) report.pack_errors.push('remixes is empty');

  const kitHexes = new Set((kit.visual?.colors || []).map((c) => String(c.hex).toUpperCase()));
  const corpus = kitCorpus(kit);
  const corpusNumbers = new Set((corpus.match(NUMBER_RE) || []).map(normalizeNumber));
  const corpusLower = corpus.toLowerCase();
  const avoid = (kit.voice?.words_to_avoid || []).map((w) => String(w).toLowerCase()).filter(Boolean);
  const banned = (kit.compliance?.banned_claims || []).map((w) => String(w).toLowerCase()).filter(Boolean);
  const provenClaims = new Set((kit.usps || []).filter((u) => u?.proof).map((u) => String(u.claim).trim().toLowerCase()));
  const unprovenClaims = new Set((kit.usps || []).filter((u) => !u?.proof).map((u) => String(u.claim).trim().toLowerCase()));
  const productFacts = new Set((kit.products || []).flatMap((p) => [p.price, p.offer]).filter(Boolean).map((x) => String(x).trim().toLowerCase()));
  const logo = kit.visual?.logo;

  (pack.remixes || []).forEach((remix, r) => {
    const sources = sourceTextsFor(remix, evidence);
    const names = advertiserNamesFor(remix, evidence, kit);
    const media = advertiserMediaUrls(remix, evidence);
    const variants = Array.isArray(remix.variants) ? remix.variants : [];
    const seenIds = new Set();
    const seenVariables = new Set();
    if (variants.length !== 3) report.pack_errors.push(`remix ${r}: ${variants.length} variant(s); the test matrix has 3 (V1, V2, V3)`);

    variants.forEach((variant) => {
      const errors = [];
      const warnings = [];
      const id = String(variant.id ?? '?');
      if (seenIds.has(id)) errors.push(`duplicate variant id ${id}`);
      seenIds.add(id);
      const variable = String(variant.variable ?? '').trim().toLowerCase();
      if (!variable) errors.push('variable is missing: each variant tests one named variable');
      else if (seenVariables.has(variable)) errors.push(`variable "${variant.variable}" repeats another variant`);
      seenVariables.add(variable);

      const copy = variantCopyFields(variant);
      const copyAll = Object.values(copy).join('\n');
      const prompt = variantPromptText(variant);
      const everything = copyAll + '\n' + prompt;

      // Originality.
      for (const name of names) {
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
        if (re.test(everything)) errors.push(`names the advertiser "${name}"`);
      }
      for (const [field, text] of Object.entries({ ...copy, prompt })) {
        for (const run of sharedRuns(sources, text, min)) errors.push(`${field} copies ${toWords(run).length} words of the original: "${run}"`);
      }
      const refs = Array.isArray(variant.prompt?.reference_images) ? variant.prompt.reference_images : [];
      for (const ref of refs) {
        if (media.has(ref) || /^https?:/i.test(String(ref))) errors.push(`reference image "${ref}" is a URL: only the brand's own kit files may be references`);
        else if (!assetExists(kitPath, ref)) errors.push(`reference image "${ref}" not found inside the kit folder`);
      }
      for (const url of media) if (url && prompt.includes(url)) errors.push('the prompt contains a URL of the advertiser\'s media');

      // Brand.
      const promptHexes = hexesIn(prompt);
      if (!promptHexes.some((h) => kitHexes.has(h))) errors.push(`no brand color: name at least one kit HEX (${[...kitHexes].join(', ')}) in the prompt`);
      const foreign = promptHexes.filter((h) => !kitHexes.has(h));
      if (foreign.length) warnings.push(`colors not in the kit: ${foreign.join(', ')} (leftover from the original?)`);
      const hasBrand = everything.toLowerCase().includes(String(kit.brand_name ?? '').toLowerCase()) || (logo && refs.includes(logo));
      if (!hasBrand) warnings.push('neither the brand name nor the logo reference appears');

      // Kit rules.
      const copyLower = stripPlaceholders(copyAll).toLowerCase();
      for (const w of avoid) if (w && copyLower.includes(w)) errors.push(`uses "${w}" from voice.words_to_avoid`);
      for (const b of banned) if (b && copyLower.includes(b)) errors.push(`uses the banned claim "${b}"`);
      for (const token of stripPlaceholders(copyAll).match(NUMBER_RE) || []) {
        const n = normalizeNumber(token);
        if (n === '' || /^[0-9]$/.test(n)) continue;
        if (!corpusNumbers.has(n)) errors.push(`number "${token.trim()}" is not backed by the kit (usps proof, price, offer)`);
      }
      for (const m of stripPlaceholders(copyAll).matchAll(SUPERLATIVE_RE)) {
        if (!corpusLower.includes(m[0].toLowerCase())) errors.push(`superlative "${m[0]}" needs proof in the kit; write a specific, true statement instead`);
      }
      for (const claim of Array.isArray(variant.claims_used) ? variant.claims_used : []) {
        const c = String(claim).trim().toLowerCase();
        if (unprovenClaims.has(c)) errors.push(`claim "${claim}" has no proof in the kit`);
        else if (!provenClaims.has(c) && !productFacts.has(c)) warnings.push(`claim "${claim}" is not a kit USP, price or offer`);
      }
      for (const d of kit.compliance?.required_disclaimers || []) {
        if (d && !copy.primary_text.toLowerCase().includes(String(d).toLowerCase())) errors.push(`primary text misses the required disclaimer "${d}"`);
      }

      // Meta ad policy.
      for (const re of PERSONAL_ATTRIBUTE_RES) {
        const m = copyAll.match(re);
        if (m) errors.push(`Meta personal attributes: "${m[0]}" asserts the reader's condition`);
      }
      if (/\bbefore\b[^.\n]{0,20}\bafter\b/i.test(everything) && /\b(weight|lbs|kg|body|skin|fat)\b/i.test(everything)) warnings.push('before/after with body or weight: Meta restricts this');
      const ui = prompt.match(FAKE_UI_RE);
      if (ui && !negated(prompt, ui.index)) warnings.push(`fake UI element "${ui[0]}" can be rejected as misleading`);

      // Generator.
      const generator = variant.prompt?.generator ?? pack.generator;
      if (!String(variant.prompt?.text ?? '').trim()) errors.push('prompt.text is empty');
      const size = String(variant.size ?? '');
      const sm = size.match(OPENAI_SIZE_RE);
      if (generator === 'openai') {
        if (!sm) errors.push(`size "${size}" must be WIDTHxHEIGHT, e.g. 1024x1280`);
        else {
          const [w, h] = [Number(sm[1]), Number(sm[2])];
          if (w % 16 || h % 16) errors.push(`size ${size}: both sides must be multiples of 16 for gpt-image`);
          if (w / h > 3 || h / w > 3) errors.push(`size ${size}: aspect must be between 1:3 and 3:1`);
          if (Math.max(w, h) > 3840) errors.push(`size ${size}: longest side above 3840`);
        }
      }
      if (sm && ASPECTS[variant.aspect] && Math.abs(Number(sm[1]) / Number(sm[2]) - ASPECTS[variant.aspect]) / ASPECTS[variant.aspect] > 0.03) warnings.push(`size ${size} does not match aspect ${variant.aspect}`);

      // Readability.
      const onImageWords = toWords(stripPlaceholders(copy.on_image_text)).length;
      if (onImageWords > 30) warnings.push(`${onImageWords} words on the image: fine for a letter-style static, check legibility at phone size`);
      if (!copy.on_image_text.trim() && !variant.video_prompt) warnings.push('no on-image text');
      const placeholders = (everything.match(PLACEHOLDER_RE) || []).length;
      if (placeholders) warnings.push(`${placeholders} placeholder(s) to fill before generating`);

      report.variants.push({ remix: r, id, ok: errors.length === 0, errors, warnings, placeholders });
      report.errors += errors.length;
      report.warnings += warnings.length;
    });
  });
  report.errors += report.pack_errors.length;
  report.ok = report.errors === 0;
  return report;
}

if (isMain(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args._.length !== 1) {
    console.error('Usage: node prompt-lint.mjs <remix-pack.json> [--kit brand-kit.json] [--evidence evidence.json] [--out lint-report.json] [--min 8] [--json]');
    process.exit(2);
  }
  const packPath = args._[0];
  const pack = readJson(packPath, 'remix pack');
  const kitPath = resolveKitPath(packPath, pack, args.kit);
  if (!kitPath) {
    console.error('No kit: pass --kit or set kit_path in the pack.');
    process.exit(2);
  }
  const kit = readJson(kitPath, 'brand kit');
  const evidence = typeof args.evidence === 'string' ? readJson(args.evidence, 'evidence') : null;
  const min = Math.max(4, Number(args.min) || 8);
  const report = lintPack(pack, kit, { kitPath, evidence, min });
  report.pack = resolve(packPath);
  report.checked_at = new Date().toISOString();
  if (typeof args.out === 'string') writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n');
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else {
    report.pack_errors.forEach((m) => console.log(`pack error: ${m}`));
    for (const v of report.variants) {
      console.log(`${v.ok ? 'PASS' : 'FAIL'} remix ${v.remix} ${v.id}${v.placeholders ? ` (${v.placeholders} placeholder(s))` : ''}`);
      v.errors.forEach((m) => console.log(`  error:   ${m}`));
      v.warnings.forEach((m) => console.log(`  warning: ${m}`));
    }
    console.log(`${report.ok ? 'OK' : 'FAILED'}: ${report.errors} error(s), ${report.warnings} warning(s)`);
  }
  process.exit(report.ok ? 0 : 1);
}
