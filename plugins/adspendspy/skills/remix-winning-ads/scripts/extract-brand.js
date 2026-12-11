// Browser eval snippet: reads brand signals from the user's own website for the brand kit
// (references/brand-kit.md). Run it on the homepage and on the hero product page; returns JSON.
// Colors are counted by where they are used, so roles can be assigned: buttons/links -> primary,
// body background -> background, body text -> text. Nothing is sent anywhere.
(() => {
  const toHex = (c) => {
    const m = String(c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
    return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const saturation = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    return max === 0 ? 0 : (max - min) / max;
  };
  const tally = {};
  const add = (hex, where, weight = 1) => {
    if (!hex) return;
    tally[hex] = tally[hex] || { hex, count: 0, where: {} };
    tally[hex].count += weight;
    tally[hex].where[where] = (tally[hex].where[where] || 0) + weight;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const els = [...document.querySelectorAll('body *')].filter(visible).slice(0, 4000);
  for (const el of els) {
    const cs = getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    const isButton = tag === 'button' || el.getAttribute('role') === 'button' || /\b(btn|button|cta)\b/i.test(el.className && el.className.toString ? el.className.toString() : '') || (tag === 'a' && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(cs.paddingLeft) >= 8);
    if (isButton) {
      add(toHex(cs.backgroundColor), 'button background', 5);
      add(toHex(cs.color), 'button text', 2);
    } else if (tag === 'a') {
      add(toHex(cs.color), 'link', 2);
    } else if (/^h[1-3]$/.test(tag)) {
      add(toHex(cs.color), 'heading', 2);
    } else if (el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      add(toHex(cs.color), 'text', 1);
    }
    const bg = toHex(cs.backgroundColor);
    if (bg && !isButton) add(bg, 'section background', Math.min(20, Math.round((el.offsetWidth * el.offsetHeight) / 200000)));
  }
  add(toHex(getComputedStyle(document.body).backgroundColor), 'page background', 20);

  const rootStyle = getComputedStyle(document.documentElement);
  const tokens = {};
  for (const sheet of [...document.styleSheets]) {
    let rules = [];
    try { rules = [...sheet.cssRules]; } catch (e) { continue; }
    for (const rule of rules) {
      if (!rule.style || !/^(:root|html|body)$/.test(rule.selectorText || '')) continue;
      for (const prop of [...rule.style]) {
        if (prop.startsWith('--') && /(brand|primary|secondary|accent|color|bg|background|text)/i.test(prop)) {
          const v = rootStyle.getPropertyValue(prop).trim();
          if (/^#[0-9a-f]{3,8}$/i.test(v) || /^rgb/.test(v)) tokens[prop] = v;
        }
      }
    }
  }

  const font = (sel) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim() : null;
  };
  const logos = [...document.querySelectorAll('header img, header svg, [class*="logo" i] img, img[alt*="logo" i], a[href="/"] img')]
    .slice(0, 5)
    .map((el) => (el.tagName.toLowerCase() === 'img' ? { type: 'img', src: el.currentSrc || el.src, alt: el.alt || null } : { type: 'svg', note: 'inline SVG in the header; save it as logo.svg' }));
  const icon = document.querySelector('link[rel~="icon"]')?.href || null;
  const meta = (name) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.content || null;

  const products = [];
  const ratings = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try { data = JSON.parse(s.textContent); } catch (e) { continue; }
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const type = [].concat(n['@type'] || []);
      if (type.includes('Product')) {
        const offer = [].concat(n.offers || [])[0] || {};
        products.push({ name: n.name || null, price: offer.price ? `${offer.priceCurrency || ''} ${offer.price}`.trim() : null, image: [].concat(n.image || [])[0] || null });
      }
      if (n.aggregateRating) ratings.push({ rating: n.aggregateRating.ratingValue ?? null, count: n.aggregateRating.reviewCount ?? n.aggregateRating.ratingCount ?? null, of: n.name || null });
      Object.values(n).forEach(walk);
    };
    walk(data);
  }

  const colors = Object.values(tally)
    .map((c) => ({ ...c, saturation: +saturation(c.hex).toFixed(2), where: Object.entries(c.where).sort((a, b) => b[1] - a[1]).map(([k]) => k) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  const brandish = colors.filter((c) => c.saturation > 0.25).sort((a, b) => (b.where.includes('button background') - a.where.includes('button background')) || b.count - a.count);

  return JSON.stringify({
    url: location.href,
    title: document.title,
    description: meta('description') || meta('og:description'),
    og_image: meta('og:image'),
    logo_candidates: logos,
    icon,
    fonts: { headline: font('h1') || font('h2'), body: font('p') || font('body') },
    css_tokens: tokens,
    colors,
    suggested_roles: {
      primary: brandish[0]?.hex || null,
      secondary: brandish[1]?.hex || null,
      background: colors.find((c) => c.where.includes('page background'))?.hex || null,
      text: colors.find((c) => c.where[0] === 'text')?.hex || null,
    },
    products: products.slice(0, 10),
    proof_on_page: ratings.slice(0, 5),
  }, null, 2);
})();
