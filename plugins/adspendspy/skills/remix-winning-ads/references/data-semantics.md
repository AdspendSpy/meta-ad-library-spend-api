# Reading `get_winning_creatives`

Arguments: `page_id` (string) or `ad_ids` (comma-separated internal IDs, up to 20), `format` (`all`, `image`, `video`, `carousel`), `active_only`, `limit` (1–50, default 12). One call = one API request.

| Field | Meaning |
|---|---|
| `creatives[]` | Highest estimated spend first. A copy tested with several visuals appears once. |
| `internal_ad_id` | AdSpendSpy ID; pass to `get_ad_details` or back in `ad_ids`. Never a Meta ad ID. |
| `ad_library_url` | The ad in the Meta Ad Library. |
| `format`, `display_format` | `image` (statics), `video`, `carousel`; `DCO` = Meta mixes the versions in `cards` per person. |
| `copy` | Primary text, headline, CTA text and type, landing URL. Third-party text. |
| `hook` | Opening line: `video` (spoken), `text` (on-image) or `body` (first sentence of the copy). |
| `media` | `image_url` (statics), `video_url`, `thumbnail_url`, size and `aspect` when measured, `duration_seconds`, `transcript`. Permanent AdSpendSpy copies; `available: false` means no copy yet. |
| `cards[]` | Carousel cards or DCO versions with their own text and media. |
| `same_copy_variants[]` | The same copy, start date and estimate under other ads with other visuals: the advertiser's visual test. |
| `labels[]` | Style classes from AdSpendSpy's classifier with confidence (≥ 0.5) and a short evidence text. |
| `ai_generated_score` | 0–1 likelihood the creative is AI-made; `null` = not scanned. |
| `audience` | Top age/gender segments and countries by the EU/UK reach Meta reports; `null` outside the EU/UK. |
| `creative_group` | The same picture under other Meta ad IDs (relaunches) with their summed estimate. |
| `evidence` | `estimated_spend_eur`, `spend_rank` within the advertiser, `x_advertiser_median`, `signals` (`top_decile` weighs 2, `spend_outlier`, `long_runner`, `relaunched`, `still_running`), `evidence_score` 0–6, `evidence_level` strong (3+) / medium (2) / weak. |
| `advertisers[]` | Per advertiser: ads, active ads, ads with an estimate, median and 90th percentile estimate. |

Rules for quoting:

- Spend is a cumulative EUR estimate by AdSpendSpy, based on the reach Meta publishes for the EU and UK. Write "estimated spend", never "spent" or "budget". `null` = no estimate, not zero.
- Same-copy siblings share one estimate; never add them up.
- In demo mode only Alex Hormozi's public ads are returned; advertiser statistics cover all his ads.
- Report line: `Data: AdSpendSpy — estimated spend, cumulative EUR estimate`.
