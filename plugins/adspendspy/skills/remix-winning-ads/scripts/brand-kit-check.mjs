#!/usr/bin/env node
// Validates brand kits (adspendspy.brand-kit/v1, references/brand-kit.md).
// Usage: node brand-kit-check.mjs <brand-kits/slug | brand-kits/slug/brand-kit.json | brand-kits/> [--json]
// A parent folder checks every <slug>/brand-kit.json in it (multi-brand). Exit 1 on any error.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assetExists, isMain, parseArgs, readJson } from './lib.mjs';

const ROLES = ['primary', 'secondary', 'accent', 'background', 'text'];
const STAGES = ['unaware', 'problem', 'solution', 'product', 'most_aware'];

export function checkKit(kitPath) {
  const kit = readJson(kitPath, 'brand kit');
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);
  const str = (v) => typeof v === 'string' && v.trim() !== '';
  const arr = (v) => Array.isArray(v);

  if (kit.schema !== 'adspendspy.brand-kit/v1') err('schema must be "adspendspy.brand-kit/v1"');
  if (!str(kit.slug) || !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(kit.slug)) err('slug: 2-40 lowercase letters, digits, hyphens');
  else if (basename(dirname(resolve(kitPath))) !== kit.slug) err(`slug "${kit.slug}" must equal the folder name "${basename(dirname(resolve(kitPath)))}"`);
  if (!str(kit.brand_name)) err('brand_name is required');
  if (!str(kit.category)) err('category is required');
  if (kit.website !== undefined && kit.website !== null && !/^https?:\/\/\S+$/.test(String(kit.website))) err('website must be an http(s) URL');

  if (!arr(kit.products) || kit.products.length === 0) err('products: at least one product');
  else {
    const heroes = kit.products.filter((p) => p && p.hero === true);
    if (heroes.length !== 1) err(`products: exactly one product needs "hero": true (found ${heroes.length})`);
    kit.products.forEach((p, i) => {
      if (!str(p?.name)) err(`products[${i}].name is required`);
      if (!arr(p?.photos) || p.photos.length === 0) (p?.hero ? err : warn)(`products[${i}].photos: add a product photo on a clean background (the main reference image)`);
      else p.photos.forEach((f) => { if (!assetExists(kitPath, f)) err(`products[${i}].photos: "${f}" not found inside the kit folder`); });
    });
  }

  const a = kit.audience || {};
  if (!str(a.who)) err('audience.who is required');
  if (!arr(a.pains) || a.pains.length === 0) warn('audience.pains is empty');
  if (!STAGES.includes(a.awareness_stage)) err(`audience.awareness_stage must be one of ${STAGES.join(', ')}`);

  if (!arr(kit.usps) || kit.usps.length === 0) err('usps: at least one USP');
  else kit.usps.forEach((u, i) => {
    if (!str(u?.claim)) err(`usps[${i}].claim is required`);
    if (u?.proof === null || u?.proof === undefined || u?.proof === '') warn(`usps[${i}] "${u?.claim ?? ''}" has no proof: [[NEEDS PROOF]], it stays out of ads`);
  });

  const v = kit.voice || {};
  if (!arr(v.adjectives) || v.adjectives.length === 0) err('voice.adjectives: name the voice (3 adjectives)');
  else if (v.adjectives.length !== 3) warn('voice.adjectives: 3 adjectives work best');
  if (!str(v.sample)) warn('voice.sample: one sentence in the brand voice helps every variant');
  if (v.words_to_avoid !== undefined && !arr(v.words_to_avoid)) err('voice.words_to_avoid must be an array');

  const vis = kit.visual || {};
  if (!arr(vis.colors) || vis.colors.length < 2) err('visual.colors: at least 2 colors');
  else vis.colors.forEach((c, i) => {
    if (!/^#[0-9A-Fa-f]{6}$/.test(String(c?.hex ?? ''))) err(`visual.colors[${i}].hex must be #RRGGBB`);
    if (!ROLES.includes(c?.role)) err(`visual.colors[${i}].role must be one of ${ROLES.join(', ')}`);
  });
  if (arr(vis.colors) && !vis.colors.some((c) => c?.role === 'primary')) err('visual.colors: one color needs role "primary"');
  if (!str(vis.fonts?.headline) || !str(vis.fonts?.body)) err('visual.fonts.headline and visual.fonts.body are required');
  if (vis.logo === undefined || vis.logo === null || vis.logo === '') warn('visual.logo: no logo file; ads will carry the brand name only');
  else if (!assetExists(kitPath, vis.logo)) err(`visual.logo: "${vis.logo}" not found inside the kit folder`);
  for (const k of ['dos', 'donts']) if (vis[k] !== undefined && !arr(vis[k])) err(`visual.${k} must be an array`);

  if (typeof kit.people?.allowed !== 'boolean') err('people.allowed must be true or false');
  const c = kit.compliance || {};
  if (typeof c.regulated !== 'boolean') err('compliance.regulated must be true or false');
  for (const k of ['banned_claims', 'required_disclaimers']) if (!arr(c[k])) err(`compliance.${k} must be an array (may be empty)`);
  if (!arr(kit.markets) || kit.markets.length === 0) err('markets: at least one market, e.g. ["US"]');
  if (!arr(kit.languages) || kit.languages.length === 0) err('languages: at least one language, e.g. ["en"]');
  if (kit.competitors !== undefined) {
    if (!arr(kit.competitors)) err('competitors must be an array');
    else kit.competitors.forEach((x, i) => {
      if (!str(x?.name)) err(`competitors[${i}].name is required`);
      if (x?.page_id !== undefined && x?.page_id !== null && !/^[0-9]{5,25}$/.test(String(x.page_id))) err(`competitors[${i}].page_id must be a numeric Meta page ID string`);
    });
  } else warn('competitors: add 2-5 competitors with page_id to remix their winning ads');

  return { kit: kitPath, slug: kit.slug ?? null, brand_name: kit.brand_name ?? null, ok: errors.length === 0, errors, warnings };
}

function kitsAt(target) {
  const full = resolve(target);
  if (!existsSync(full)) {
    console.error(`Not found: ${target}`);
    process.exit(2);
  }
  if (statSync(full).isFile()) return [full];
  if (existsSync(join(full, 'brand-kit.json'))) return [join(full, 'brand-kit.json')];
  return readdirSync(full).map((d) => join(full, d, 'brand-kit.json')).filter((p) => existsSync(p)).sort();
}

if (isMain(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args._.length !== 1) {
    console.error('Usage: node brand-kit-check.mjs <kit folder | brand-kit.json | brand-kits/> [--json]');
    process.exit(2);
  }
  const paths = kitsAt(args._[0]);
  if (paths.length === 0) {
    console.error(`No brand-kit.json found in ${args._[0]}`);
    process.exit(1);
  }
  const results = paths.map(checkKit);
  if (args.json) console.log(JSON.stringify(results, null, 2));
  else for (const r of results) {
    console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.slug ?? '?'} (${r.brand_name ?? '?'}) — ${r.errors.length} error(s), ${r.warnings.length} warning(s)`);
    r.errors.forEach((m) => console.log(`  error:   ${m}`));
    r.warnings.forEach((m) => console.log(`  warning: ${m}`));
  }
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
