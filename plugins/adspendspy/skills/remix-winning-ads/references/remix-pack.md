# Remix pack (`adspendspy.remix-pack/v1`)

The pack is the contract between the agent, `scripts/prompt-lint.mjs`, `scripts/openai-image.mjs` and `scripts/remix-board.mjs`. Write it as `remixes/<brand-slug>/<run>/remix-pack.json`. A full example is `assets/remix-pack.example.json`.

```json
{
  "schema": "adspendspy.remix-pack/v1",
  "brand_slug": "acme-socks",
  "kit_path": "../../../brand-kits/acme-socks/brand-kit.json",
  "created_at": "2026-12-11T10:00:00Z",
  "mode": "demo | account",
  "generator": "openai | higgsfield | copy_paste",
  "fidelity": { "visual": "clone | brand", "copy": "clone | adapt" },
  "remixes": [
    {
      "original": {
        "internal_ad_id": 20679,
        "advertiser": "Alex Hormozi",
        "format": "image",
        "ad_library_url": "https://www.facebook.com/ads/library/?id=…",
        "image_url": "https://…r2.dev/…jpg",
        "video_url": null,
        "hook": "…",
        "size": "600x600",
        "on_image_text": ["every word on the image, one entry per block, reading order"],
        "evidence": { "estimated_spend_eur": 71662.89, "x_advertiser_median": 13.2, "days_live": 70, "evidence_level": "strong", "signals_met": ["top_decile", "spend_outlier", "long_runner", "relaunched"], "visual_tests": 10 }
      },
      "dna": { "angle": "…", "hook_pattern": "callout", "awareness_stage": "problem", "format": "static", "layout": [{ "zone": "headline", "area": "top 25%", "content": "…" }], "text_hierarchy": [{ "level": "H1", "words": 9 }], "palette_roles": [{ "role": "background", "hex": "#0B1F4D" }], "typography": "…", "subject": "…", "proof_device": "…", "offer_mechanic": "…", "cta": "…", "beats": [] },
      "why_it_works": [{ "point": "…", "data": "same_copy_variants: 9" }],
      "transfer_map": [{ "element": "headline", "original": "callout of the buyer by revenue", "ours": "callout of the buyer by job", "action": "keep structure" }],
      "variants": [
        {
          "id": "V1",
          "variable": "closest structural transfer",
          "aspect": "4:5",
          "size": "1024x1280",
          "fidelity": { "visual": "clone", "copy": "clone" },
          "on_image_text": [{ "text": "…", "weight": "bold", "size": "m" }, { "text": "…", "weight": "regular" }, { "product": true }],
          "element_map": [{ "element": "ebook cover with a big title", "type": "book", "ours": "the brand's own ebook" }],
          "canvas": { "background": "#FFFFFF", "text_color": "#1B1D2A", "align": "center", "logo": false, "button": false },
          "primary_text": "…",
          "headline": "…",
          "cta": "Shop now",
          "claims_used": ["…"],
          "prompt": {
            "generator": "openai",
            "model": "gpt-image-2.6-flare",
            "quality": "high",
            "text": "Use: Meta feed ad, 4:5 …",
            "reference_images": ["assets/product-hero.png", "assets/logo.png"],
            "layout_reference": "original"
          },
          "video_prompt": null,
          "outputs": []
        }
      ]
    }
  ]
}
```

Field rules:

- `kit_path` is relative to the pack file. `reference_images` are relative to the kit folder and must be inside it.
- `original` keeps what the board shows plus `on_image_text` (the exact transcription) and `size`. The full tool result lives in `evidence.json`.
- `fidelity` on the pack is the default; a variant's own `fidelity` wins. Missing = 1:1 for both.
- `on_image_text` entries are strings or blocks: `text`, `weight` (`regular`, `bold`, `black`), `size` (`s`, `m`, `l`, `xl`, `xxl`), optional `align`, `color`, `uppercase`, `box` (a highlight box color); `{ "product": true }` places the kit product photo, `{ "spacer": true }` pushes the next blocks down.
- `canvas` draws the board mock: `background`, optional `gradient` (second color), `text_color`, `align`, `font`, `logo`, `button`, `button_color`. Without it the board draws a generic brand mock.
- `dna.elements` lists the original's visible elements with `type`; in visual 1:1 every variant's `element_map` names each of them with the same `type` and the brand's content (`ours`).
- A block with `mock_only: true` is a label for the board mock only ("[founder next to the book]"); it is not ad text.
- `prompt.layout_reference: "original"` sends the original ad as the last reference image; only with `fidelity.visual: "clone"`.
- `variants[].id` is `V1`, `V2`, `V3`; each has a different `variable`. V1 carries the chosen fidelity (default 1:1).
- `claims_used` lists kit `usps[].claim` values (or product price/offer) the copy relies on. Every number in the copy must come from one of them.
- `outputs` holds generated files (relative to the pack) or URLs returned by Higgsfield: `{ "path": "out/V1.png" }` or `{ "url": "…", "model": "…" }`. Scripts append; never delete entries.
- `mock_background` (optional) names the kit color role the board mock uses as background when the prompt's scene is not the kit background, e.g. `"primary"` for a navy gradient.
- Placeholders are written `[[PLACEHOLDER: what is needed]]`; the lint counts them and the board highlights them.
