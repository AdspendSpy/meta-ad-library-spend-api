#!/usr/bin/env node
// Lints a remix pack (adspendspy.remix-pack/v1) against its brand kit and the original ads.
// Usage: node prompt-lint.mjs <remix-pack.json> [--kit brand-kit.json] [--evidence evidence.json]
//        [--out lint-report.json] [--min 8] [--json]
// Errors block generation; warnings are shown on the board. Exit 1 on any error.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assetExists, fidelityOf, hexesIn, isMain, parseArgs, PLACEHOLDER_RE, readJson, resolveKitPath, sentences, sharedRuns,
  stripPlaceholders, toWords, variantCopyFields, variantPromptText,
} from './lib.mjs';

const COMMON_CAPITALIZED = new Set(['I', 'The', 'This', 'That', 'Then', 'You', 'Your', 'We', 'Our', 'It', 'If', 'And', 'But', 'Or', 'So', 'Every', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'AI', 'CEO', 'Facebook', 'Instagram', 'Meta', 'Google', 'QuickBooks', 'Xero']);

/** Names in the original: capitalized words inside a sentence (Alex, Vantage). Kit words are allowed. */
function properNouns(sources, kitText) {
  const names = new Set();
  for (const source of sources) {
    for (const sentence of String(source).split(/(?<=[.!?…:])\s+|\n+/)) {
      const tokens = sentence.trim().split(/\s+/);
      // Mid-sentence only when the previous token ends in a letter, digit or comma (not after an emoji, bullet or arrow).
      const words = tokens.filter((t, i) => i > 0 && /[\p{L}\p{N},]$/u.test(tokens[i - 1]));
      for (const raw of words) {
        const w = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/'s$/, '');
        if (/^\p{Lu}\p{Ll}{2,}$/u.test(w) && !COMMON_CAPITALIZED.has(w) && !kitText.includes(w.toLowerCase())) names.add(w);
      }
    }
  }
  return [...names];
}

/** Share of the candidate's 3-word sequences that also occur in the original (0-100). */
function copySimilarity(sources, candidate) {
  const grams = (words) => words.slice(0, Math.max(0, words.length - 2)).map((_, i) => words.slice(i, i + 3).join(' '));
  const source = new Set(sources.flatMap((s) => grams(toWords(s))));
  const own = grams(toWords(candidate));
  if (own.length === 0 || source.size === 0) return null;
  return Math.round((own.filter((g) => source.has(g)).length / own.length) * 100);
}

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
    const nouns = properNouns(sources, corpusLower + '\n' + String(kit.brand_name ?? '').toLowerCase());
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
      const fidelity = fidelityOf(pack, variant);
      if (!['clone', 'brand'].includes(fidelity.visual)) errors.push(`fidelity.visual "${fidelity.visual}" must be clone or brand`);
      if (!['clone', 'adapt'].includes(fidelity.copy)) errors.push(`fidelity.copy "${fidelity.copy}" must be clone or adapt`);

      // Originality: names, products and people of the advertiser never carry over, in any mode.
      for (const name of names) {
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
        if (re.test(everything)) errors.push(`names the advertiser "${name}"`);
      }
      for (const noun of nouns) {
        if (new RegExp(`(^|[^\\p{L}])${noun}($|[^\\p{L}])`, 'u').test(stripPlaceholders(copyAll))) errors.push(`keeps the original's name or product "${noun}": swap it for the brand's own`);
      }
      let verbatim = 0;
      // Similarity compares like with like: the on-image text with the original's on-image text when known.
      const originalOnImage = (Array.isArray(remix?.original?.on_image_text) ? remix.original.on_image_text : [remix?.original?.on_image_text]).filter((t) => typeof t === 'string' && t.trim());
      const similarity = originalOnImage.length
        ? copySimilarity(originalOnImage, stripPlaceholders(copy.on_image_text))
        : copySimilarity(sources, stripPlaceholders(copy.on_image_text + '\n' + copy.primary_text));
      const originalWords = toWords(originalOnImage.join(' ')).length;
      if (fidelity.copy === 'clone') {
        // 1:1 copy: the original's sentence frames with every specific swapped. A sentence repeated
        // word for word swaps nothing; very low similarity means the frames were not kept.
        // Generic sentences without a name or number ("Then the door shuts.") may stay word for word;
        // more than half of the original's sentences word for word is a copy, not a remix.
        const originals = new Set(sources.flatMap(sentences).map((s) => toWords(s).join(' ')));
        const kept = new Set();
        for (const field of ['on_image_text', 'primary_text', 'headline']) {
          for (const s of sentences(copy[field])) {
            const key = toWords(s).join(' ');
            if (!originals.has(key)) continue;
            if (/\p{N}/u.test(s) || nouns.some((n) => s.includes(n))) errors.push(`${field} repeats an original sentence with its specifics: "${s}" — swap them`);
            else kept.add(key);
          }
        }
        verbatim = kept.size;
        if (originals.size && kept.size / originals.size > 0.5) errors.push(`${kept.size} of ${originals.size} original sentences are repeated word for word: that is a copy, not a remix`);
        if (similarity !== null && similarity < 15 && originalWords >= 25) warnings.push(`copy similarity ${similarity}%: copy mode is 1:1 but the original's sentence frames are not recognizable`);
      } else {
        for (const [field, text] of Object.entries({ ...copy, prompt })) {
          for (const run of sharedRuns(sources, text, min)) errors.push(`${field} copies ${toWords(run).length} words of the original: "${run}" (copy mode adapt)`);
        }
      }
      const refs = Array.isArray(variant.prompt?.reference_images) ? variant.prompt.reference_images : [];
      for (const ref of refs) {
        if (media.has(ref) || /^https?:/i.test(String(ref))) errors.push(`reference image "${ref}" is a URL: kit files go in reference_images, the original only as prompt.layout_reference`);
        else if (!assetExists(kitPath, ref)) errors.push(`reference image "${ref}" not found inside the kit folder`);
      }
      for (const url of media) if (url && prompt.includes(url)) errors.push('the prompt contains a URL of the advertiser\'s media');
      if (variant.prompt?.layout_reference !== undefined && variant.prompt?.layout_reference !== null) {
        if (variant.prompt.layout_reference !== 'original') errors.push('prompt.layout_reference must be "original" or absent');
        else if (fidelity.visual !== 'clone') errors.push('the original may be a layout reference only in visual mode clone');
        else if (!remix?.original?.image_url) errors.push('layout_reference "original" needs original.image_url');
        else {
          if (!/layout (and style )?reference/i.test(prompt)) errors.push('name the original\'s role in the prompt: "layout reference" (layout, typography, spacing, colors only)');
          if (!/(replace|rewrite) (all|every|the) (text|words|copy)/i.test(prompt)) errors.push('the prompt must say to replace all text of the layout reference');
          if (!/do not (copy|reproduce|keep)[^.\n]{0,60}(people|person|face|logo)/i.test(prompt)) errors.push('the prompt must forbid copying people and logos of the layout reference');
        }
      }

      // Elements (correction 2026-12-11: an ebook cover became a laptop in a "1:1" remix): in visual 1:1 every
      // element of the original keeps its type (book stays a book, person stays a person), filled with the brand's own.
      const elements = Array.isArray(remix?.dna?.elements) ? remix.dna.elements : [];
      if (fidelity.visual === 'clone' && elements.length) {
        const map = Array.isArray(variant.element_map) ? variant.element_map : [];
        const norm = (t) => String(t ?? '').trim().toLowerCase();
        for (const el of elements) {
          const hit = map.find((m) => norm(m.element) === norm(el.element));
          if (!hit) errors.push(`visual 1:1: element "${el.element}" (${el.type}) is missing in element_map`);
          else if (norm(hit.type) !== norm(el.type)) errors.push(`visual 1:1: "${el.element}" is a ${el.type} in the original but a ${hit.type} here; keep the type or use visual brand`);
          if (hit && norm(el.type) === 'person' && kit.people?.allowed === false) errors.push(`visual 1:1 needs a person for "${el.element}" but the kit allows no people: ask the user (founder photo, people allowed) or use visual brand`);
        }
        if (elements.some((el) => norm(el.type) === 'person') && !/(different person|not the person|do not copy[^.\n]{0,60}(face|person))/i.test(prompt)) errors.push('a person slot needs a different person: say "a completely different person" and forbid copying the original\'s face');
      }

      // Look: clone keeps the original's palette; brand applies the kit, except on plain text cards.
      const promptHexes = hexesIn(prompt);
      const dnaHexes = new Set((remix?.dna?.palette_roles || []).map((p) => String(p.hex ?? '').toUpperCase()).filter((h) => /^#[0-9A-F]{6}$/.test(h)));
      const plain = remix?.dna?.design === 'plain';
      if (fidelity.visual === 'clone' || plain) {
        if (dnaHexes.size && !promptHexes.some((h) => dnaHexes.has(h))) errors.push(`visual ${plain ? 'of a plain card' : 'mode clone'}: name the original's colors (${[...dnaHexes].join(', ')}) in the prompt`);
      } else {
        if (!promptHexes.some((h) => kitHexes.has(h))) errors.push(`no brand color: name at least one kit HEX (${[...kitHexes].join(', ')}) in the prompt`);
        const foreign = promptHexes.filter((h) => !kitHexes.has(h));
        if (foreign.length) warnings.push(`colors not in the kit: ${foreign.join(', ')} (leftover from the original?)`);
      }
      // A logo the prompt asks for but does not send gets invented, and borrows the layout reference's logo
      // (2026-12-11: a shirt logo came out like the original's). Send the kit logo whenever the prompt draws it.
      const brandRe = String(kit.brand_name ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (logo && !refs.includes(logo) && new RegExp(`((${brandRe})[^.\\n]{0,15}logo|brand logo|logo of the brand)`, 'i').test(prompt.replace(/no (other|unrelated) logos?/gi, ''))) errors.push(`the prompt draws the ${kit.brand_name} logo but does not send ${logo}: add it to reference_images, or the model invents one (and borrows the original's)`);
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
      if (onImageWords > Math.max(30, Math.round(originalWords * 1.3))) warnings.push(`${onImageWords} words on the image${originalWords ? ` (original: ${originalWords})` : ''}: check legibility at phone size`);
      if (!copy.on_image_text.trim() && !variant.video_prompt) warnings.push('no on-image text');
      const placeholders = (everything.match(PLACEHOLDER_RE) || []).length;
      if (placeholders) warnings.push(`${placeholders} placeholder(s) to fill before generating`);

      report.variants.push({ remix: r, id, ok: errors.length === 0, fidelity, copy_similarity: similarity, verbatim_generic_sentences: verbatim, errors, warnings, placeholders });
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
      console.log(`${v.ok ? 'PASS' : 'FAIL'} remix ${v.remix} ${v.id} · visual ${v.fidelity.visual} · copy ${v.fidelity.copy}${v.copy_similarity !== null ? ` · similarity ${v.copy_similarity}%` : ''}${v.placeholders ? ` (${v.placeholders} placeholder(s))` : ''}`);
      v.errors.forEach((m) => console.log(`  error:   ${m}`));
      v.warnings.forEach((m) => console.log(`  warning: ${m}`));
    }
    console.log(`${report.ok ? 'OK' : 'FAILED'}: ${report.errors} error(s), ${report.warnings} warning(s)`);
  }
  process.exit(report.ok ? 0 : 1);
}
