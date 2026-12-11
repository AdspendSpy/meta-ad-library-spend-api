# Worked example: remix winning ads

A complete run of the `remix-winning-ads` skill against the public AdSpendSpy demo
(`https://www.adspendspy.com/mcp-demo`, Alex Hormozi only) for a **fictional** brand, Acme Cashflow.

| File | What it is |
|---|---|
| `brand-kits/acme-cashflow/brand-kit.json` + `assets/` | The brand kit (adspendspy.brand-kit/v1); one folder per brand |
| `remixes/acme-cashflow/2026-12-11-alex-hormozi/evidence.json` | Raw `get_winning_creatives` result (format `image`) |
| `…/remix-pack.json` | 3 winning ads → Creative DNA (incl. transcription, copy frames, audience temperature), why it works, transfer map, 3 variants each: V1 1:1 look + 1:1 copy, V2 new hook, V3 brand look or new format; gpt-image-2.6 prompts with the original as layout reference; one 9:16 video prompt |
| `…/lint-report.json` | `prompt-lint.mjs`: 0 errors |
| `…/remix-board.html` | The board: open it in a browser |

Re-run the checks:

```bash
S=../../plugins/adspendspy/skills/remix-winning-ads/scripts
node $S/brand-kit-check.mjs brand-kits/
node $S/prompt-lint.mjs remixes/acme-cashflow/2026-12-11-alex-hormozi/remix-pack.json --evidence remixes/acme-cashflow/2026-12-11-alex-hormozi/evidence.json
node $S/remix-board.mjs remixes/acme-cashflow/2026-12-11-alex-hormozi/remix-pack.json
```

Images were not generated (that is billed to your own OpenAI key or Higgsfield credits):
`node $S/openai-image.mjs --pack remixes/acme-cashflow/2026-12-11-alex-hormozi/remix-pack.json` prints the plan.
Original ads are shown for analysis only. Spend is an AdSpendSpy estimate (cumulative EUR), not a figure reported by Meta.
