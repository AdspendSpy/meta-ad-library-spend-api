# Generator prompts

One variant = one prompt. Prompts are written in English even when the on-image text is in another language. On-image text is always quoted exactly, once, with position and weight.

## Sizes

| Placement | Aspect | OpenAI size | Notes |
|---|---|---|---|
| Feed (default) | 4:5 | `1024x1280` | Facebook and Instagram feed |
| Story, Reels | 9:16 | `1008x1792` | keep text out of the top 14% and bottom 20% (UI overlays) |
| Square | 1:1 | `1024x1024` | marketplace, carousel cards |
| Landscape | 1.91:1 | `1536x800` | right column, link ads |

OpenAI image sizes must be multiples of 16 with an aspect between 1:3 and 3:1. Meta accepts these sizes and scales them.

## OpenAI image API (gpt-image-2.6)

Endpoint `POST https://api.openai.com/v1/images/edits` with reference images (multipart, `image[]`, up to 16 files), or `POST /v1/images/generations` without references. Model `gpt-image-2.6-flare` (fast) or `gpt-image-2.6-sunburst`. Quality `high` when the ad has small text. Do not send `input_fidelity` (the 2.6 guide says to omit it). `scripts/openai-image.mjs` builds the request.

Prompt structure (labeled sections, in this order):

```
Use: Meta feed ad, 4:5, for <brand_name> (<category>).
Reference images: image 1 = the product (<product name>), keep its exact shape, color, label and proportions; image 2 = the brand logo, place it small <position>, unchanged.
Scene: <setting, surface, props, light; from the kit style_notes>.
Subject: <what is shown and how it is framed; from the DNA subject, rebuilt with the kit's people rule>.
Layout: <zones top to bottom with % of height, from the DNA layout>.
Text (render exactly, once, legible on a phone, no other text):
  - Headline, top 22%, bold <headline font class>, color #RRGGBB: "<on-image headline>"
  - Highlight box, white rounded rectangle, color #RRGGBB text: "<callout>"
  - Button-like label bottom right, fill #RRGGBB, white text: "<CTA>"
Style: <brand palette with HEX and roles>, <typography class>, <photography or illustration style>.
Constraints: no other logos, no watermark, no extra text, no misspellings, no fake UI buttons, product label unchanged.
```

Rules:
- Number every reference image and state its role. Kit files first (product photo, logo), the layout reference last.
- Colors as HEX with their role: the original's palette in visual 1:1 and on plain cards, the kit's palette in brand look. Fonts by class ("geometric sans like Poppins, bold") — the model does not load font files.
- Spell unusual brand words letter by letter in a note when they are rendered wrong; repeat long words that appear twice (cover title and spine) with their spelling.
- Whenever the image shows the brand's logo (shirt, sign, corner), send the kit logo file and say where it goes. A logo described only in words is invented, and with a layout reference it borrows the original's logo shape.
- Visual 1:1 may add the original ad as the last image (`prompt.layout_reference: "original"`; `scripts/openai-image.mjs` downloads AdSpendSpy's permanent copy). Name it exactly: `image N = layout reference (the original ad): copy its layout, typography, spacing, text sizes, colors and lighting only; replace all text with the text below; keep the person's position, pose and framing but show a completely different person (described below); do not copy the face, hair, beard, clothing or logos of the person in image N.` Describe every element with its type kept: "a hardcover ebook standing upright … cover title …", "the founder: a woman in her late 30s …". Brand look never sends it.

1:1 plain card (dark text on white), the pattern that loses most when it is "designed":

```
Use: Meta feed ad, 1:1, for <brand>. Recreate the look of image 1 one to one with new text.
Reference images: image 1 = layout reference (the original ad): copy its layout, typography, spacing, text sizes and colors only; replace all text with the text below; do not copy any people, faces or logos from it.
Scene: plain white background #FFFFFF and nothing else: no logo, no photo, no button, no border, no shadow.
Layout: four centered paragraphs stacked in the middle of the canvas, equal gaps, side margins about 12%, square canvas like the original.
Text (render exactly, once each, centered, color #1B1D2A, geometric sans like Poppins, ALL paragraphs the same font size; bold only by weight):
  - Paragraph 1, bold: "<frame 1 with the brand's specifics>"
  - Paragraph 2, regular: "…"
  - Paragraph 3, regular: "…"
  - Paragraph 4, bold: "…"
Constraints: no other text, no logo, no emoji, no misspellings, no headline that is larger than the rest.
```

## Higgsfield (MCP)

Higgsfield's MCP server is `https://mcp.higgsfield.ai/mcp` (connect it in the agent; Higgsfield login, no key in files). Its page lists image models (Nano Banana Pro, GPT-Image, Seedream) and video models (Seedance, Kling, Google Omni Flash).

1. List the server's tools and read their input schemas. Never guess tool or parameter names; model names change.
2. Statics: an image model that accepts reference images; send the same prompt as for OpenAI and the kit's product photo (and logo) as references.
3. Video: generate or pick the approved still first, then image-to-video (Seedance or Kling) with the shot prompt below. One clip per beat when the model limits duration; the board lists the beats in order.
4. Show model, count and that it spends the user's Higgsfield credits; generate only after a yes. Record the returned URLs in `variants[].outputs`.

If the MCP is not connected, the copy-and-paste prompt works on higgsfield.ai.

## Video prompt (Seedance, Kling, Veo, Higgsfield)

Rebuild the beats of the original's DNA, not its words:

```
Format: 9:16 vertical, <total>s, <style: UGC handheld phone / studio talking head / product demo>.
Reference: image 1 = product (keep exact), image 2 = start frame (the approved still).
Beat 1 (0-2s) HOOK: <shot, camera move, action>. On-screen text: "<hook text>". Voice: "<line>".
Beat 2 (2-6s) PROBLEM/PROOF: ...
Beat 3 (6-11s) DEMO: ...
Beat 4 (11-15s) CTA: <product hero shot>. On-screen text: "<CTA>".
Look: <kit palette HEX>, <light>, <grain/realism notes>. Audio: <music feel or voice tone from kit voice>.
Constraints: no logos except the brand logo, no text other than listed, product label unchanged.
```

Keep the original's beat lengths and hook timing (the first 2 seconds decide). Video models render text poorly: put on-screen text in the edit (CapCut, Premiere) when it must be exact, and say so.

## Copy and paste

One self-contained block per variant: the OpenAI-style prompt above, followed by `Attach: 1) <product photo file> 2) <logo file>`. Works in ChatGPT image generation, Higgsfield, Midjourney (`--ar 4:5`, drop the text section and add text in an editor), Ideogram (strong at text).
