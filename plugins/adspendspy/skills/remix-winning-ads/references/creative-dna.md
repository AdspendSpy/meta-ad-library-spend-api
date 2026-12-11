# Creative DNA: why an ad works

Deconstruct before you remix. The DNA card describes the mechanism, not the content, so it can carry over to another brand.

## The card

| Field | What to write | Values |
|---|---|---|
| `design` | Is there a design system, or is it a plain card? | `plain` (dark text on white, no visual design: keeps neutral colors in every remix), `designed` |
| `audience_temperature` | Who the ad is written for, with `temperature_reason` (label it inferred: the Ad Library has no targeting data) | `cold`, `warm`, `retargeting` — signs of warm/retargeting: names people or programs without introducing them, refers to a previous step, sells a closing window or a reminder |
| `elements` | Every visible element with its type and position | `[{element:"ebook cover with a big title", type:"book", position:"left 60%"}, {element:"founder next to the book", type:"person", position:"right 40%"}]` — in visual 1:1 each keeps its type |
| `copy_frames` | Each original sentence as a frame with `{slots}` for every specific | `"For the next {N} days, you can put your biggest {problem} in front of {expert}. Then the door shuts."` |
| `angle` | The core reason to care, in one line | e.g. scarcity of access, enemy, identity, transformation, curiosity, social proof, price anchor |
| `hook_pattern` | How the first line or frame stops the scroll | `announcement`, `callout` ("If you're a $1M+ owner…"), `question`, `bold claim`, `contrarian`, `stat`, `pattern interrupt`, `confession`, `us vs them`, `listicle`, `POV`, `demo` |
| `awareness_stage` | Schwartz stage of the reader the ad is written for | `unaware`, `problem`, `solution`, `product`, `most_aware` |
| `format` | Container | `static`, `letter static` (text-only), `carousel`, `DCO versions`, `UGC video`, `talking head`, `podcast clip`, `screen recording`, `slideshow`, `motion graphic` |
| `layout` | Zones of the canvas, top to bottom, each with % of height and content type | e.g. `[{zone:"headline", area:"top 25%", content:"3-line headline, centered"}, …]` |
| `text_hierarchy` | Levels with word counts | `[{level:"H1", words:9}, {level:"body", words:42}, {level:"CTA", words:2}]` |
| `palette_roles` | Sampled colors and their job | `[{role:"background", hex:"#0B1F4D"}, {role:"highlight box", hex:"#FFFFFF"}]` |
| `typography` | Class, weight, case, emphasis method | "geometric sans, bold headline, sentence case, keywords bolded inside body" |
| `subject` | What is pictured and how it is framed | "founder, waist-up, smiling, right third, looking at camera" |
| `proof_device` | How it earns belief | testimonial, number, authority, demo, before/after, UGC, press logo, none |
| `offer_mechanic` | What the reader gets and why now | free download, workshop seat, discount, trial, application, waitlist, deadline |
| `cta` | Button and the action in the copy | "Learn more" + "book a call" |
| `beats` (video) | One row per beat | `[{t:"0-2s", shot:"close-up", on_screen:"…", voice:"…", purpose:"hook"}]` |

Transcribe the original's on-image text exactly (`original.on_image_text`, one entry per block, reading order). The frames come from it; the variants swap every slot with the kit's specifics. Plain cards: note that size and weight are the whole design (often one size, bold only for the first and last paragraph) and keep that exactly.

## Why it works: evidence first

Write 3 points. Each point names the mechanism and the data line that supports it:

| Data line in `get_winning_creatives` | What it tells you |
|---|---|
| `evidence.signals.top_decile`, `x_advertiser_median` | The advertiser put far more budget behind this ad than behind its average ad. Media buyers cut losers fast, so budget share is the strongest signal. |
| `signals.long_runner` (`days_live`) | It kept earning budget for weeks: not a one-day test. |
| `signals.relaunched` (`creative_group.copies`) | The same creative was relaunched under new ad IDs: the buyer scaled it or tested it in new campaigns. |
| `same_copy_variants` | The same copy ran with several visuals: the copy is the proven part, the visual was the test variable. Remix the copy structure; vary the visual. |
| `cards` on a `DCO` ad | Meta mixed these versions per person; the versions show which elements the advertiser thought were interchangeable. |
| `labels` (`ugc-ads`, `testimonial-ads`, `podcast-ads` …) | The style class; use it to pick the format and the people rule from the kit. |
| `audience.top_segments`, `top_countries` | Who Meta actually showed it to (EU/UK reach). If it skews 55+ female, the remix must still fit the user's buyer. |
| `hook.type` | `video` = spoken opening line, `text` = on-image text, `body` = first sentence of the copy. |
| `still_running` | It is working now, not two years ago. |

Example (Alex Hormozi, demo data):

> 1. **Callout beats branding.** The headline names the buyer ("$1M+ business owner") before the offer. Data: same copy ran with 10 visuals (`same_copy_variants` 9) — the callout copy is the constant.
> 2. **Budget proof.** 13.2× the advertiser's median estimated spend, rank 4 of 3,266 ads with an estimate.
> 3. **Staying power.** 70 days live and relaunched under 2 ad IDs.

## Transfer rules

| Keep (structure) | Replace (from the kit) | Drop |
|---|---|---|
| angle, hook pattern, awareness stage, audience temperature | product, offer, price, deadline, CTA target | the advertiser's name, logo, people, trademarks |
| layout grid, zone sizes, aspect | colors (HEX) and fonts — only in `visual: brand`, never on a plain card | their numbers, testimonials, awards |
| 1:1 copy: the sentence frames; adapted: hierarchy and word counts | proof (only kit proof) | their sentences with specifics; in adapted copy any 8-word run |
| pacing and beat lengths (video) | people: a different person in the same place and pose (kit `people` rule; if the kit allows none, ask) | their product shots, backgrounds and the person's face |
| element types in visual 1:1 (book, person, sign, screen…) | each element's content with the brand's own of the same type (its ebook, its founder, its sign) | — |
| proof device type | voice (kit adjectives and sample) | anything that would make a viewer think it is their ad |
