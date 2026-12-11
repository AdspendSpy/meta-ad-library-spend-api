# Brand kit (`adspendspy.brand-kit/v1`)

One kit per brand. An agency keeps one folder per client; a pack always names the kit it was built from, so two brands never mix.

```
brand-kits/<slug>/brand-kit.json
brand-kits/<slug>/assets/product-hero.png    # product on a clean background: the most important file
brand-kits/<slug>/assets/logo.png            # transparent PNG or SVG
brand-kits/<slug>/assets/lifestyle-1.jpg     # optional, the user's own photos only
```

`<slug>`: lowercase letters, digits and hyphens, 2–40 characters (`acme-socks`).

## Schema

A complete example is `assets/brand-kit.example.json`. `scripts/brand-kit-check.mjs` validates it.

| Key | Type | Required | Notes |
|---|---|---|---|
| `schema` | `"adspendspy.brand-kit/v1"` | yes | |
| `slug` | string | yes | equals the folder name |
| `brand_name` | string | yes | as written in ads |
| `website` | URL | no | |
| `category` | string | yes | e.g. "DTC socks", "B2B SaaS", "local dentist" |
| `products[]` | `{name, price, offer, hero, photos[]}` | 1+ | exactly one `hero: true`; `photos` are paths in `assets/` |
| `audience` | `{who, pains[], desires[], awareness_stage}` | yes | stage: `unaware`, `problem`, `solution`, `product`, `most_aware` |
| `usps[]` | `{claim, proof, source}` | 1+ | `proof: null` = not usable in ads yet |
| `voice` | `{adjectives[], sample, words_to_avoid[]}` | yes | 3 adjectives; one sample sentence in the brand's voice |
| `visual.colors[]` | `{hex, role}` | 2+ | `#RRGGBB`; roles: `primary`, `secondary`, `accent`, `background`, `text` |
| `visual.fonts` | `{headline, body}` | yes | family names; a fallback class in brackets is fine: "Inter (geometric sans)" |
| `visual.logo` | path | no | in `assets/` |
| `visual.style_notes` | string | no | photography, lighting, props, mood |
| `visual.dos[]`, `visual.donts[]` | strings | no | e.g. "always show the product in use", "no stock-photo smiles" |
| `people` | `{allowed, notes}` | yes | may real people or creators appear; any look or diversity notes |
| `compliance` | `{regulated, banned_claims[], required_disclaimers[]}` | yes | health, finance, alcohol, supplements … |
| `markets[]`, `languages[]` | ISO codes | yes | `["US","GB"]`, `["en"]` |
| `competitors[]` | `{name, page_id}` | no | Meta page IDs; the source of winning ads |

## Read the website first

Run `scripts/extract-brand.js` in a browser tool on the homepage and on the hero product page. It returns:

- colors with where they were used (button background, links, headings, body text, page background) and how often,
- CSS custom properties that look like brand tokens (`--brand`, `--primary` …),
- font families of headings and body,
- logo candidates (header `img`/`svg`, `link rel=icon`), `og:image`, title, meta description,
- prices and product names found in JSON-LD `Product` data,
- proof found on the page: rating values and review counts in JSON-LD `AggregateRating`.

Map colors to roles: the most used saturated color on buttons and links is `primary`; the page background is `background`; body text is `text`. Show the result as a table and ask the user to confirm or correct it. Without a browser tool, fetch the HTML and CSS and read the same values from the source.

## Then ask only the gaps

One message, at most 8 questions, skip what the site answered:

1. Hero product and the offer you run in ads now (price, discount, bundle, trial, guarantee)?
2. Who buys, and the one pain or desire that makes them buy?
3. Your 3 strongest USPs, each with its proof (number + source: reviews, test, award, customer count).
4. Voice: 3 adjectives, and words you never use?
5. Visual dos and don'ts (e.g. "always on white", "no models", "no red")?
6. May real people or creators appear in your ads?
7. Regulated category or claims you may not make (health, income, before/after)?
8. Markets and ad languages? Which competitors do you watch?

Ask for the files: product photo on a clean background, logo, and any lifestyle photos the user owns.

## Proof rules

- A number in an ad must be a number in `usps[].proof`, `products[].price` or `products[].offer`.
- A superlative ("best", "#1", "fastest") needs a proof with source; otherwise rewrite it as a specific, true statement.
- A claim the user cannot prove stays in the kit with `"proof": null`. The lint blocks it in ads.
