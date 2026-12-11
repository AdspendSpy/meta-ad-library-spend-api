#!/usr/bin/env node
// Renders a remix pack as one self-contained HTML board: proven original + evidence -> Creative DNA ->
// why it works -> transfer map -> 3 on-brand variants (generated image or a live brand mock), prompt
// with copy button, lint status. All third-party text is escaped.
// Usage: node remix-board.mjs <remix-pack.json> [--kit brand-kit.json] [--lint lint-report.json] [--out remix-board.html]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { blockText, fidelityOf, kitAsset, parseArgs, readJson, resolveKitPath } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (args._.length !== 1) {
  console.error('Usage: node remix-board.mjs <remix-pack.json> [--kit brand-kit.json] [--lint lint-report.json] [--out remix-board.html]');
  process.exit(2);
}
const packPath = resolve(args._[0]);
const pack = readJson(packPath, 'remix pack');
const kitPath = resolveKitPath(packPath, pack, args.kit);
const kit = kitPath && existsSync(kitPath) ? readJson(kitPath, 'brand kit') : {};
const lintPath = typeof args.lint === 'string' ? resolve(args.lint) : join(dirname(packPath), 'lint-report.json');
const lint = existsSync(lintPath) ? JSON.parse(readFileSync(lintPath, 'utf8')) : null;
const outPath = resolve(typeof args.out === 'string' ? args.out : join(dirname(packPath), 'remix-board.html'));
const outDir = dirname(outPath);

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const withPlaceholders = (v) => esc(v).replace(/\[\[([^\]]*)\]\]/g, '<mark class="ph">[[$1]]</mark>');
const urlOk = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
const relUrl = (full) => relative(outDir, full).split(sep).map(encodeURIComponent).join('/');
const kitFile = (p) => {
  const full = kitPath ? kitAsset(kitPath, p) : null;
  return full && existsSync(full) ? relUrl(full) : null;
};
const packFile = (p) => {
  if (typeof p !== 'string' || /^[a-z]+:/i.test(p)) return null;
  const full = resolve(dirname(packPath), p);
  return existsSync(full) ? relUrl(full) : null;
};
const eur = (n) => (typeof n === 'number' && n > 0 ? '€' + Math.round(n).toLocaleString('en-US') : 'no estimate');
const family = (f, fallback) => {
  const name = String(f ?? '').split('(')[0].trim();
  return name ? `'${name.replace(/'/g, '')}', ${fallback}` : fallback;
};
const lum = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  if (!m) return 1;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onColor = (hex) => (lum(hex) > 0.45 ? '#111111' : '#FFFFFF');

const colors = Array.isArray(kit.visual?.colors) ? kit.visual.colors : [];
const role = (r, fallback) => colors.find((c) => c.role === r)?.hex ?? fallback;
const C = {
  primary: role('primary', '#1877F2'),
  bg: role('background', '#FFFFFF'),
  text: role('text', '#111111'),
  accent: role('accent', role('secondary', role('primary', '#1877F2'))),
};
const headlineFont = family(kit.visual?.fonts?.headline, 'system-ui, sans-serif');
const bodyFont = family(kit.visual?.fonts?.body, 'system-ui, sans-serif');
const hero = (kit.products || []).find((p) => p?.hero) ?? (kit.products || [])[0];
const heroImg = hero?.photos?.[0] ? kitFile(hero.photos[0]) : null;
const logoImg = kit.visual?.logo ? kitFile(kit.visual.logo) : null;

function lintFor(r, id) {
  return lint?.variants?.find((v) => v.remix === r && v.id === id) ?? null;
}

function lintBadge(l) {
  if (!l) return '<span class="lint none">not linted</span>';
  if (!l.ok) return `<span class="lint fail">✕ ${l.errors.length} error${l.errors.length === 1 ? '' : 's'}</span>`;
  if (l.warnings.length) return `<span class="lint warn">! ${l.warnings.length} warning${l.warnings.length === 1 ? '' : 's'}</span>`;
  return '<span class="lint pass">✓ lint passed</span>';
}

function sizeRatio(v) {
  const m = /^(\d+)x(\d+)$/.exec(String(v.size ?? ''));
  if (m) return `${m[1]} / ${m[2]}`;
  return { '9:16': '9 / 16', '1:1': '1 / 1', '1.91:1': '1.91 / 1', '16:9': '16 / 9' }[v.aspect] ?? '4 / 5';
}

function canvas(v) {
  const out = (v.outputs || []).map((o) => packFile(o.path) ?? (urlOk(o.url) ? o.url : null)).find(Boolean);
  if (out) return `<div class="canvas gen" style="aspect-ratio:${sizeRatio(v)}"><img src="${esc(out)}" alt="Generated ${esc(v.id)}" loading="lazy"><span class="tag">Generated</span></div>`;
  const lines = Array.isArray(v.on_image_text) ? v.on_image_text : v.on_image_text ? [v.on_image_text] : [];
  if (v.canvas && typeof v.canvas === 'object') return faithfulCanvas(v, lines);
  // The mock shows a product only when the prompt sends one of the kit's product photos.
  const productPhotos = new Set((kit.products || []).flatMap((p) => p?.photos || []));
  const productRef = (v.prompt?.reference_images || []).find((p) => productPhotos.has(p));
  const productImg = productRef ? kitFile(productRef) : null;
  const showProduct = Boolean(productImg);
  const [first, ...rest] = lines;
  // mock_background names a kit color role (primary, accent, background …) when the prompt's scene is not the kit background.
  const bg = colors.find((c) => c.role === v.mock_background)?.hex ?? C.bg;
  const fg = bg === C.bg ? C.text : onColor(bg);
  const pillBg = bg === C.primary ? C.accent : C.primary;
  const cta = v.cta ? `<span class="pill" style="background:${esc(pillBg)};color:${onColor(pillBg)}">${withPlaceholders(v.cta)}</span>` : '';
  return `<div class="canvas mock" style="aspect-ratio:${sizeRatio(v)};background:${esc(bg)};color:${esc(fg)}">
    ${logoImg ? `<img class="mlogo" src="${esc(logoImg)}" alt=""${bg === C.bg ? '' : ' style="background:#fff;border-radius:6px;padding:4px"'}>` : `<span class="mbrand" style="color:${esc(bg === C.bg ? C.primary : fg)}">${esc(kit.brand_name ?? '')}</span>`}
    <div class="mtext">
      ${first ? `<div class="mh" style="font-family:${esc(headlineFont)}">${withPlaceholders(first)}</div>` : ''}
      ${rest.map((t) => `<div class="mp" style="font-family:${esc(bodyFont)}">${withPlaceholders(t)}</div>`).join('')}
    </div>
    ${showProduct ? `<img class="mprod" src="${esc(productImg)}" alt="">` : '<div class="mspacer"></div>'}
    <div class="mfoot">${cta}</div>
    <span class="tag">Brand mock · not generated</span>
  </div>`;
}

// A faithful mock: the variant's own canvas (background, text color, alignment, weights, sizes), so a
// 1:1 remix can be compared with the original at a glance. Sizes scale with the card (container units).
function faithfulCanvas(v, lines) {
  const cv = v.canvas;
  const hex = (h, f) => (/^#[0-9a-f]{6}$/i.test(String(h ?? '')) ? h : f);
  const bg = hex(cv.background, '#FFFFFF');
  const fg = hex(cv.text_color, '#111111');
  const align = ['left', 'center', 'right'].includes(cv.align) ? cv.align : 'center';
  const scale = { s: 0.85, m: 1, l: 1.3, xl: 1.75, xxl: 2.4 };
  const font = String(cv.font ?? "Poppins, Inter, system-ui, sans-serif").replace(/[<>"]/g, '');
  const productPhotos = new Set((kit.products || []).flatMap((p) => p?.photos || []));
  const productRef = (v.prompt?.reference_images || []).find((p) => productPhotos.has(p));
  const productSrc = productRef ? kitFile(productRef) : null;
  let productShown = false;
  const blocks = lines.map((b) => {
    const block = typeof b === 'string' ? { text: b } : b;
    if (block.spacer) return '<div class="fspace"></div>';
    if (block.product) {
      productShown = Boolean(productSrc);
      return productSrc ? `<img class="fprod" src="${esc(productSrc)}" alt="" style="${block.align === 'left' ? 'object-position:left center;' : block.align === 'right' ? 'object-position:right center;' : ''}">` : '';
    }
    const selfAlign = ['left', 'center', 'right'].includes(block.align) ? `text-align:${block.align};` : '';
    const weight = block.weight === 'bold' ? 700 : block.weight === 'black' ? 900 : 400;
    const size = scale[block.size] ?? 1;
    const color = hex(block.color, null);
    if (block.mock_only) return `<div class="fb fmock" style="${selfAlign}">${esc(blockText(block))}</div>`;
    return `<div class="fb" style="${selfAlign}font-weight:${weight};font-size:calc(${(3.3 * size).toFixed(2)}cqw);line-height:${size >= 1.75 ? 1.02 : 1.32};${block.uppercase ? 'text-transform:uppercase;' : ''}${color ? `color:${color};` : ''}${block.box ? `background:${hex(block.box, '#FFFFFF')};padding:2.5cqw 3cqw;border-radius:2cqw;` : ''}">${withPlaceholders(blockText(block))}</div>`;
  }).join('');
  const button = cv.button && v.cta ? `<div class="fbtn" style="justify-content:${align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'}"><span class="pill" style="background:${esc(hex(cv.button_color, C.primary))};color:${onColor(hex(cv.button_color, C.primary))}">${withPlaceholders(v.cta)}</span></div>` : '';
  const logo = cv.logo && logoImg ? `<img class="flogo" src="${esc(logoImg)}" alt=""${lum(hex(cv.background, '#FFFFFF')) < 0.3 ? ' style="background:#fff;border-radius:1.5cqw;padding:1cqw 2cqw"' : ''}>` : '';
  const product = cv.product && !productShown && productSrc ? `<img class="fprod" src="${esc(productSrc)}" alt="">` : '';
  return `<div class="canvas faithful" style="aspect-ratio:${sizeRatio(v)};background:${esc(cv.gradient ? `linear-gradient(180deg, ${hex(cv.background, '#000000')}, ${hex(cv.gradient, '#000000')})` : bg)};color:${esc(fg)};text-align:${align};font-family:${esc(font)}">
    ${logo}<div class="fbody">${blocks}</div>${product}${button}
    <span class="tag">Mock · not generated</span>
  </div>`;
}

function variantCard(v, r) {
  const l = lintFor(r, v.id);
  const fid = fidelityOf(pack, v);
  const refs = [...(v.prompt?.reference_images || []), ...(v.prompt?.layout_reference === 'original' ? ['@original'] : [])].map((p, i) => {
    if (p === '@original') {
      const src = urlOk(pack.remixes?.[r]?.original?.image_url) ? pack.remixes[r].original.image_url : null;
      return `<li>${src ? `<img src="${esc(src)}" alt="">` : '<span class="noimg">?</span>'}<span>image ${i + 1}: original ad — layout reference only</span></li>`;
    }
    const src = kitFile(p);
    return `<li>${src ? `<img src="${esc(src)}" alt="">` : '<span class="noimg">?</span>'}<span>image ${i + 1}: ${esc(p)}</span></li>`;
  }).join('');
  const msgs = l ? [...l.errors.map((m) => `<li class="e">${esc(m)}</li>`), ...l.warnings.map((m) => `<li class="w">${esc(m)}</li>`)].join('') : '';
  const pid = `p-${r}-${esc(v.id)}`;
  const video = v.video_prompt ? `<details class="vp"><summary>Video prompt</summary><pre id="${pid}-v">${withPlaceholders(typeof v.video_prompt === 'string' ? v.video_prompt : v.video_prompt.text)}</pre><button class="copy" data-target="${pid}-v">Copy video prompt</button></details>` : '';
  return `<article class="variant">
    <header><b>${esc(v.id)}</b><span class="var">${esc(v.variable)}</span>${lintBadge(l)}</header>
    <div class="fid"><span>Visual <b>${fid.visual === 'clone' ? '1:1' : 'brand'}</b></span><span>Copy <b>${fid.copy === 'clone' ? '1:1' : 'adapted'}</b></span>${typeof l?.copy_similarity === 'number' ? `<span>similarity <b>${l.copy_similarity}%</b></span>` : ''}</div>
    ${canvas(v)}
    <div class="copyblock">
      ${v.headline ? `<div><label>Headline</label><p class="hl">${withPlaceholders(v.headline)}</p></div>` : ''}
      ${v.primary_text ? `<div><label>Primary text</label><p class="pt">${withPlaceholders(v.primary_text)}</p></div>` : ''}
      <div class="meta"><span>${esc(v.aspect ?? '')} · ${esc(v.size ?? '')}</span><span>${esc(v.prompt?.model ?? v.prompt?.generator ?? pack.generator ?? '')}</span></div>
    </div>
    <div class="prompt">
      <div class="phead"><label>Prompt</label><button class="copy" data-target="${pid}">Copy prompt</button></div>
      <pre id="${pid}">${withPlaceholders(v.prompt?.text ?? '')}</pre>
      ${refs ? `<ul class="refs">${refs}</ul>` : ''}
      ${video}
    </div>
    ${msgs ? `<ul class="msgs">${msgs}</ul>` : ''}
  </article>`;
}

function layoutBars(layout) {
  if (!Array.isArray(layout) || !layout.length) return '';
  const rows = layout.map((z) => {
    const pct = Number((String(z.area ?? '').match(/(\d{1,3})\s*%/) || [])[1]) || Math.round(100 / layout.length);
    return `<div class="zone" style="flex:${Math.max(6, Math.min(100, pct))}"><b>${esc(z.zone)}</b><span>${esc(z.content ?? '')}</span></div>`;
  }).join('');
  return `<div class="zones">${rows}</div>`;
}

function remixSection(remix, r) {
  const o = remix.original ?? {};
  const e = o.evidence ?? {};
  const level = ['strong', 'medium', 'weak'].includes(e.evidence_level) ? e.evidence_level : 'weak';
  const dna = remix.dna ?? {};
  const dnaRows = [['Angle', dna.angle], ['Hook pattern', dna.hook_pattern], ['Awareness', dna.awareness_stage], ['Format', dna.format], ['Typography', dna.typography], ['Subject', dna.subject], ['Proof device', dna.proof_device], ['Offer', dna.offer_mechanic], ['CTA', dna.cta]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  const palette = (dna.palette_roles || []).map((p) => `<span class="sw" title="${esc(p.role)}"><i style="background:${/^#[0-9a-f]{6}$/i.test(p.hex) ? p.hex : '#ccc'}"></i>${esc(p.role)}</span>`).join('');
  const beats = Array.isArray(dna.beats) && dna.beats.length ? `<ol class="beats">${dna.beats.map((b) => `<li><b>${esc(b.t)}</b> ${esc(b.purpose ?? '')} — ${esc(b.shot ?? '')}</li>`).join('')}</ol>` : '';
  const why = (remix.why_it_works || []).map((w) => `<li><p>${esc(w.point)}</p>${w.data ? `<code>${esc(w.data)}</code>` : ''}</li>`).join('');
  const transfer = (remix.transfer_map || []).map((t) => `<tr><td>${esc(t.element)}</td><td>${esc(t.original)}</td><td>${withPlaceholders(t.ours)}</td><td><span class="act ${esc(String(t.action ?? '').split(' ')[0])}">${esc(t.action)}</span></td></tr>`).join('');
  const img = urlOk(o.image_url) ? o.image_url : null;
  const signals = (e.signals_met || []).map((s) => `<span class="sig">${esc(String(s).replace(/_/g, ' '))}</span>`).join('');
  return `<section class="remix">
    <div class="rhead">
      <span class="level ${level}">${level} evidence</span>
      <h2>${esc(o.hook ?? 'Winning ad')}</h2>
      <div class="rsub">${esc(o.advertiser ?? '')} · ${esc(o.format ?? '')}${urlOk(o.ad_library_url) ? ` · <a href="${esc(o.ad_library_url)}" target="_blank" rel="noopener noreferrer">Meta Ad Library ↗</a>` : ''}</div>
    </div>
    <div class="grid3">
      <article class="card original">
        <div class="omedia">${img ? `<img src="${esc(img)}" alt="Original ad" loading="lazy">` : '<div class="noimg big">No image</div>'}<span class="tag dark">Original · for analysis only</span></div>
        <div class="stats">
          <div><b>${eur(e.estimated_spend_eur)}</b><span>est. spend</span></div>
          <div><b>${e.x_advertiser_median ? esc(e.x_advertiser_median) + '×' : '—'}</b><span>advertiser median</span></div>
          <div><b>${e.days_live ?? '—'}</b><span>days live</span></div>
          <div><b>${e.visual_tests ?? 1}</b><span>visuals tested</span></div>
        </div>
        <div class="sigs">${signals}</div>
      </article>
      <article class="card">
        <h3>Creative DNA</h3>
        <dl class="dna">${dnaRows}</dl>
        ${layoutBars(dna.layout)}
        ${palette ? `<div class="pal">${palette}</div>` : ''}
        ${beats}
      </article>
      <article class="card why">
        <h3>Why it works</h3>
        <ol>${why}</ol>
      </article>
    </div>
    ${transfer ? `<details class="transfer"><summary>Transfer map · ${(remix.transfer_map || []).length} elements</summary><table><thead><tr><th>Element</th><th>Original</th><th>${esc(kit.brand_name ?? 'Ours')}</th><th>Action</th></tr></thead><tbody>${transfer}</tbody></table></details>` : ''}
    <div class="variants">${(remix.variants || []).map((v) => variantCard(v, r)).join('')}</div>
  </section>`;
}

const remixes = Array.isArray(pack.remixes) ? pack.remixes : [];
const variantCount = remixes.reduce((n, x) => n + (x.variants || []).length, 0);
const advertisers = [...new Set(remixes.map((x) => x.original?.advertiser).filter(Boolean))];
const kitChips = colors.map((c) => `<span class="sw big" title="${esc(c.role)}"><i style="background:${/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#ccc'}"></i><b>${esc(c.hex)}</b><small>${esc(c.role)}</small></span>`).join('');
const lintSummary = lint ? (lint.ok ? `<span class="lint pass">✓ ${variantCount} variants passed the lint</span>` : `<span class="lint fail">✕ ${lint.errors} lint error${lint.errors === 1 ? '' : 's'}</span>`) : '<span class="lint none">not linted yet</span>';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Remix board · ${esc(kit.brand_name ?? pack.brand_slug ?? '')}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F4F5F7;color:#14171F;font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:#1877F2}main{max-width:1320px;margin:0 auto;padding:32px 24px 64px}
.top{background:#0E1424;color:#fff;border-radius:24px;padding:36px 36px 28px;position:relative;overflow:hidden}
.top:after{content:"";position:absolute;right:-120px;top:-120px;width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,${esc(C.primary)}55,transparent 70%)}
.eyebrow{display:flex;gap:10px;align-items:center;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#9AA3B5}
.eyebrow i{width:10px;height:10px;border-radius:50%;background:#1877F2;box-shadow:0 0 0 4px #1877F233}
.top h1{font-size:clamp(28px,4vw,46px);line-height:1.08;margin:14px 0 10px;max-width:880px;letter-spacing:-.02em}
.top h1 span{color:${esc(C.primary)};${lum(C.primary) < 0.06 ? 'color:#8FB8FF;' : ''}}
.top .sub{color:#B8C0D0;margin:0 0 22px}
.kit{display:flex;flex-wrap:wrap;gap:10px;align-items:center;position:relative;z-index:1}
.sw{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#5B6475}.sw i{width:14px;height:14px;border-radius:4px;border:1px solid #0002;display:inline-block}
.sw.big{background:#ffffff12;border:1px solid #ffffff22;border-radius:12px;padding:6px 10px;color:#fff}.sw.big i{width:22px;height:22px;border-radius:6px}.sw.big small{color:#9AA3B5}
.kpill{background:#ffffff12;border:1px solid #ffffff22;border-radius:12px;padding:8px 12px;font-size:12px;color:#DDE3EE}
.kprod{height:46px;border-radius:10px;background:#fff;padding:4px}
.summary{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;position:relative;z-index:1}
.remix{margin-top:40px}.rhead h2{font-size:24px;line-height:1.2;margin:8px 0 4px;letter-spacing:-.01em}.rsub{color:#5B6475;font-size:14px}
.level{display:inline-block;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:4px 10px;border-radius:999px}
.level.strong{background:#DDF5E6;color:#0B6B33}.level.medium{background:#FFF1D6;color:#8A5300}.level.weak{background:#ECEEF2;color:#5B6475}
.grid3{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,1fr);gap:16px;margin-top:16px}
.card{background:#fff;border:1px solid #E3E6EC;border-radius:18px;padding:18px;min-width:0}.card h3{margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#5B6475}
.omedia{position:relative;border-radius:12px;overflow:hidden;background:#EEF0F3}.omedia img{display:block;width:100%;height:auto}
.tag{position:absolute;left:10px;top:10px;font-size:11px;font-weight:600;padding:4px 8px;border-radius:8px;background:#ffffffE6;color:#14171F}.tag.dark{background:#0E1424D9;color:#fff}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}.stats div{background:#F6F7F9;border-radius:12px;padding:10px}.stats b{display:block;font-size:17px;letter-spacing:-.01em}.stats span{font-size:11px;color:#5B6475}
.sigs{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.sig{font-size:12px;background:#E8F0FE;color:#145DBF;border-radius:999px;padding:3px 9px}
dl.dna{display:grid;grid-template-columns:110px 1fr;gap:6px 12px;margin:0;font-size:14px}dl.dna dt{color:#5B6475}dl.dna dd{margin:0}
.zones{display:flex;flex-direction:column;height:250px;margin-top:14px;border:1px dashed #C9CED8;border-radius:12px;overflow:hidden}
.zone{display:flex;flex-direction:column;justify-content:center;padding:3px 10px;border-bottom:1px dashed #C9CED8;font-size:11px;background:#FAFBFC;min-height:34px;min-width:0;overflow:hidden}.zone:last-child{border-bottom:0}.zone b{font-size:11px;text-transform:uppercase;letter-spacing:.05em}.zone span{color:#5B6475;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pal{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.beats{font-size:13px;padding-left:18px;margin:12px 0 0}
.why ol{margin:0;padding-left:20px}.why li{margin-bottom:14px}.why p{margin:0 0 4px;font-weight:600}.why code{display:inline-block;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;background:#F1F3F6;border-radius:6px;padding:3px 6px;color:#3B4456}
.transfer{margin-top:16px;background:#fff;border:1px solid #E3E6EC;border-radius:18px;padding:14px 18px}.transfer summary{cursor:pointer;font-weight:600}
table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}th,td{text-align:left;padding:8px;border-top:1px solid #EEF0F3;vertical-align:top}th{font-size:12px;color:#5B6475;text-transform:uppercase;letter-spacing:.05em}
.act{font-size:12px;border-radius:999px;padding:2px 8px;background:#ECEEF2;white-space:nowrap}.act.keep{background:#E8F0FE;color:#145DBF}.act.replace{background:#DDF5E6;color:#0B6B33}.act.drop{background:#FDE7E7;color:#A61B1B}
.variants{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:16px}
.variant{background:#fff;border:1px solid #E3E6EC;border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:12px;min-width:0}
.variant header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.variant header b{background:#14171F;color:#fff;border-radius:8px;padding:2px 8px;font-size:13px}.var{font-size:13px;color:#3B4456;flex:1}
.lint{font-size:12px;font-weight:600;border-radius:999px;padding:3px 9px;white-space:nowrap}.lint.pass{background:#DDF5E6;color:#0B6B33}.lint.warn{background:#FFF1D6;color:#8A5300}.lint.fail{background:#FDE7E7;color:#A61B1B}.lint.none{background:#ECEEF2;color:#5B6475}
.canvas{position:relative;border-radius:12px;overflow:hidden;border:1px solid #E3E6EC;width:100%}.canvas.gen img{width:100%;height:100%;object-fit:cover;display:block}
.faithful{container-type:inline-size;display:flex;flex-direction:column;justify-content:center;padding:9% 9%;gap:5cqw;line-height:1.32}.faithful .fbody{display:flex;flex-direction:column;gap:4.2cqw;flex:1;min-height:0;justify-content:center}.fspace{flex:1}.fmock{font-size:2.8cqw;font-style:italic;opacity:.75;border:1px dashed currentColor;border-radius:1.5cqw;padding:2cqw 3cqw}.faithful .tag{top:10px;left:auto;right:10px;background:#0E1424B3;color:#fff}.flogo{height:7cqw;object-fit:contain;align-self:center}.fprod{width:100%;min-height:0;flex:1;object-fit:contain}.fbtn{display:flex}.faithful .pill{font-size:3.4cqw;padding:2cqw 4cqw}
.fid{display:flex;gap:6px;flex-wrap:wrap;font-size:12px;color:#5B6475}.fid span{background:#F1F3F6;border-radius:8px;padding:2px 8px}.fid b{color:#14171F}
.mock{display:flex;flex-direction:column;padding:7% 7% 6%;gap:4%}.mock .tag{top:10px;left:auto;right:10px;background:#0E1424B3;color:#fff}.mspacer{flex:1}
.mlogo{height:7%;max-width:40%;object-fit:contain;align-self:flex-start}.mbrand{font-weight:800;font-size:13px;letter-spacing:.02em}
.mtext{display:flex;flex-direction:column;gap:8px}.mh{font-weight:800;font-size:clamp(16px,1.9vw,26px);line-height:1.1;letter-spacing:-.01em}.mp{font-size:13px;line-height:1.35;opacity:.92}
.mprod{flex:1;min-height:0;width:100%;object-fit:contain}.mfoot{display:flex;justify-content:flex-end}.pill{font-weight:700;font-size:13px;border-radius:999px;padding:7px 14px}
.copyblock label,.prompt label{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#5B6475}.copyblock p{margin:2px 0 8px}.hl{font-weight:700}.pt{font-size:14px;color:#3B4456;white-space:pre-line;max-height:9.5em;overflow:auto}
.meta{display:flex;justify-content:space-between;font-size:12px;color:#5B6475}
.prompt{background:#0E1424;color:#E6EAF2;border-radius:12px;padding:10px 12px}.prompt label{color:#9AA3B5}.phead{display:flex;justify-content:space-between;align-items:center}
.prompt pre{white-space:pre-wrap;word-break:break-word;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:220px;overflow:auto;margin:8px 0}
button.copy{font:600 12px Inter,system-ui,sans-serif;background:#1877F2;color:#fff;border:0;border-radius:8px;padding:6px 10px;cursor:pointer}button.copy:hover,button.copy:focus-visible{background:#145DBF;outline:none}
.refs{list-style:none;padding:0;margin:6px 0 0;display:flex;flex-direction:column;gap:6px;font-size:12px;color:#B8C0D0}.refs li{display:flex;gap:8px;align-items:center}.refs img{width:34px;height:34px;object-fit:contain;background:#fff;border-radius:6px}
.noimg{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:6px;background:#ffffff1a}.noimg.big{width:100%;height:240px;color:#5B6475;background:#EEF0F3}
.vp summary{cursor:pointer;font-size:12px;color:#B8C0D0}
.msgs{margin:0;padding-left:18px;font-size:12px}.msgs .e{color:#A61B1B}.msgs .w{color:#8A5300}
mark.ph{background:#FFE58F;color:#14171F;border-radius:4px;padding:0 3px}
footer{margin-top:48px;color:#5B6475;font-size:13px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
@media (max-width:1000px){.grid3,.variants{grid-template-columns:minmax(0,1fr)}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:600px){main{padding:16px 12px 48px}.top{padding:24px 20px 20px;border-radius:18px}dl.dna{grid-template-columns:92px minmax(0,1fr)}.kpill{white-space:normal}}
</style>
</head>
<body>
<main>
  <header class="top">
    <div class="eyebrow"><i></i>AdSpendSpy · Remix board</div>
    <h1>Proven Meta ads, rebuilt for <span>${esc(kit.brand_name ?? pack.brand_slug ?? 'your brand')}</span></h1>
    <p class="sub">${remixes.length} winning ad${remixes.length === 1 ? '' : 's'}${advertisers.length ? ' from ' + esc(advertisers.join(', ')) : ''} · ${variantCount} variants · ${esc(pack.generator ?? 'copy_paste')} · ${esc(String(pack.created_at ?? '').slice(0, 10))}</p>
    <div class="kit">
      ${heroImg ? `<img class="kprod" src="${esc(heroImg)}" alt="">` : ''}
      ${kitChips}
      ${kit.visual?.fonts ? `<span class="kpill">${esc(kit.visual.fonts.headline ?? '')} / ${esc(kit.visual.fonts.body ?? '')}</span>` : ''}
      ${Array.isArray(kit.voice?.adjectives) ? `<span class="kpill">${esc(kit.voice.adjectives.join(' · '))}</span>` : ''}
    </div>
    <div class="summary">${lintSummary}</div>
  </header>
  ${remixes.map(remixSection).join('')}
  <footer><span>Data: AdSpendSpy — estimated spend, cumulative EUR estimate. Originals are shown for analysis only.</span><span>Generated ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC</span></footer>
</main>
<script>
document.querySelectorAll('button.copy').forEach(function (b) {
  b.addEventListener('click', function () {
    var el = document.getElementById(b.getAttribute('data-target'));
    if (!el) return;
    navigator.clipboard.writeText(el.innerText).then(function () { var t = b.textContent; b.textContent = 'Copied'; setTimeout(function () { b.textContent = t; }, 1400); });
  });
});
</script>
</body>
</html>
`;
writeFileSync(outPath, html);
console.log(`Wrote ${relative(process.cwd(), outPath) || outPath}`);
