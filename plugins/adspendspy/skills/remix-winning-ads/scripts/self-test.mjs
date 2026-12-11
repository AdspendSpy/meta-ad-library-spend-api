#!/usr/bin/env node
// Known-answer test of the lint and the kit check: builds a throwaway kit and pack in the system temp
// folder, then asserts that every rule fires on a bad variant and stays silent on a clean one.
// Usage: node self-test.mjs   (exit 1 when a rule misses)
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lintPack } from './prompt-lint.mjs';
import { checkKit } from './brand-kit-check.mjs';
import { sharedRuns } from './lib.mjs';

let passed = 0;
let failed = 0;
const expect = (ok, label) => {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${label}`);
  }
};

const root = mkdtempSync(join(tmpdir(), 'remix-self-test-'));
const kitDir = join(root, 'brand-kits', 'demo-brand');
mkdirSync(join(kitDir, 'assets'), { recursive: true });
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5ff0000000049454e44ae426082', 'hex');
writeFileSync(join(kitDir, 'assets', 'product.png'), png);
writeFileSync(join(kitDir, 'assets', 'logo.png'), png);
const kit = {
  schema: 'adspendspy.brand-kit/v1', slug: 'demo-brand', brand_name: 'Demo Brand', category: 'test',
  products: [{ name: 'Demo Socks', price: '$19', offer: '2 pairs free', hero: true, photos: ['assets/product.png'] }],
  audience: { who: 'runners', pains: ['blisters'], desires: [], awareness_stage: 'problem' },
  usps: [{ claim: 'rated 4.8 by 3,000 runners', proof: '4.8 average from 3,000 reviews', source: 'shop' }, { claim: 'the best sock ever', proof: null, source: null }],
  voice: { adjectives: ['warm', 'clear', 'dry'], sample: 'Run longer.', words_to_avoid: ['hustle'] },
  visual: { colors: [{ hex: '#112233', role: 'primary' }, { hex: '#FFFFFF', role: 'background' }], fonts: { headline: 'Inter', body: 'Inter' }, logo: 'assets/logo.png' },
  people: { allowed: false }, compliance: { regulated: false, banned_claims: ['cures blisters'], required_disclaimers: [] },
  markets: ['US'], languages: ['en'], competitors: [{ name: 'Rival', page_id: '123456789' }],
};
const kitPath = join(kitDir, 'brand-kit.json');
writeFileSync(kitPath, JSON.stringify(kit));

// Kit check.
const kitResult = checkKit(kitPath);
expect(kitResult.ok && kitResult.warnings.some((w) => w.includes('has no proof')), 'valid kit passes and warns about the unproven USP');
writeFileSync(kitPath + '.bad.json', JSON.stringify({ ...kit, slug: 'Other', visual: { colors: [{ hex: 'blue', role: 'x' }, { hex: '#FFFFFF', role: 'background' }], fonts: {} }, products: [{ name: 'x', hero: false, photos: ['../../etc/passwd'] }] }));
const badKit = checkKit(kitPath + '.bad.json');
for (const needle of ['slug', 'exactly one product', 'not found inside the kit folder', 'must be #RRGGBB', 'role "primary"', 'fonts']) {
  expect(badKit.errors.some((e) => e.includes(needle)), `bad kit: ${needle}`);
}

// Lint.
const originalCopy = 'Our merino socks keep your feet dry for the whole marathon and beyond, guaranteed by Rival Running.';
const evidence = { creatives: [{ internal_ad_id: 1, advertiser: 'Rival Running', copy: { primary_text: originalCopy, headline: 'Dry feet' }, media: { image_url: 'https://pub-x.r2.dev/a.jpg' }, cards: [], same_copy_variants: [] }] };
const clean = {
  id: 'V1', variable: 'closest transfer', aspect: '4:5', size: '1024x1280',
  on_image_text: ['Rated 4.8 by 3,000 runners', 'Run longer in Demo Socks'], primary_text: 'Demo Socks, $19. Get 2 pairs free.', headline: 'Run longer', cta: 'Shop now',
  claims_used: ['rated 4.8 by 3,000 runners'],
  prompt: { generator: 'openai', text: 'Use: feed ad. Palette #112233 and #FFFFFF. Constraints: no fake UI buttons.', reference_images: ['assets/product.png', 'assets/logo.png'] },
};
const variant = (id, variable, patch) => ({ ...clean, id, variable, ...patch, prompt: { ...clean.prompt, ...(patch.prompt || {}) } });
const pack = {
  schema: 'adspendspy.remix-pack/v1', brand_slug: 'demo-brand', generator: 'openai',
  remixes: [{ original: { internal_ad_id: 1, advertiser: 'Rival Running', image_url: 'https://pub-x.r2.dev/a.jpg' }, variants: [
    clean,
    variant('V2', 'bad 1', { primary_text: 'Better than Rival Running. Are you overweight? The best sock. Save 70%. No more hustle, it cures blisters.', claims_used: ['the best sock ever'], prompt: { text: 'Use: feed ad in blue. Show a play button.', reference_images: ['https://pub-x.r2.dev/a.jpg', 'assets/missing.png'] } }),
    variant('V3', 'bad 2', { size: '1080x1350', on_image_text: ['keep your feet dry for the whole marathon and beyond'] }),
  ] }],
};
const report = lintPack(pack, kit, { kitPath, evidence });
const byId = Object.fromEntries(report.variants.map((v) => [v.id, v]));
expect(byId.V1.ok && byId.V1.errors.length === 0, `clean variant passes (${byId.V1.errors.join(' | ')})`);
expect(!byId.V1.warnings.some((w) => w.includes('fake UI')), 'a negated "no fake UI buttons" is not flagged');
const v2 = byId.V2.errors.join('\n');
for (const [needle, label] of [
  ['names the advertiser', 'advertiser name'],
  ['personal attributes', 'Meta personal attributes'],
  ['superlative "best"', 'unproven superlative'],
  ['number "70%"', 'number not in kit'],
  ['voice.words_to_avoid', 'words to avoid'],
  ['banned claim', 'banned claim'],
  ['has no proof in the kit', 'unproven claim used'],
  ['is a URL', 'advertiser media as reference'],
  ['not found inside the kit folder', 'missing reference file'],
  ['no brand color', 'missing kit HEX'],
]) expect(v2.includes(needle), `lint catches: ${label}`);
expect(byId.V2.warnings.some((w) => w.includes('fake UI')), 'lint warns about fake UI');
const v3 = byId.V3.errors.join('\n');
expect(v3.includes('copies 10 words of the original'), 'lint catches a copied 8+ word run');
expect(v3.includes('multiples of 16'), 'lint catches a size gpt-image cannot make');
const mixed = lintPack({ ...pack, brand_slug: 'other-brand' }, kit, { kitPath, evidence });
expect(mixed.pack_errors.some((e) => e.includes('never mix brands')), 'lint refuses a pack built for another brand');
const dup = lintPack({ ...pack, remixes: [{ ...pack.remixes[0], variants: [clean, { ...clean }] }] }, kit, { kitPath, evidence });
expect(dup.variants[1].errors.some((e) => e.includes('duplicate variant id')) && dup.pack_errors.some((e) => e.includes('3 (V1, V2, V3)')), 'duplicate ids and a short matrix are caught');
expect(sharedRuns(['one two three four five six seven eight nine'], 'x one two three four five six seven eight y', 8).length === 1, 'overlap finds an 8-word run');
expect(sharedRuns(['one two three four five six seven eight'], 'one two three four five six seven', 8).length === 0, 'overlap ignores 7 words');

console.log(`self-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
