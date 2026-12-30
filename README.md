# JEE Main Score Planner

**GitHub:** https://github.com/apchow/jee-main-score-planner
**Production:** https://jee-main-score-planner.vercel.app

A Next.js app for exploring **historical JEE Main Paper 1 (B.E./B.Tech) marks–percentile estimates** from clearly labeled third-party aggregate reference tables. It supports both directions:

- **Marks → Percentile:** estimate a median percentile and a historical range across shifts.
- **Percentile → Marks:** estimate typical and conservative whole-number marks needed for a target.

January and April are modeled separately and can be compared. The app never treats an estimate as an official NTA prediction or a guarantee.

## Stack

- Next.js App Router, React, TypeScript
- Tailwind CSS
- Server-side Route Handlers
- SQLite through Node's built-in `node:sqlite` module (no native database npm package)
- Vitest automated tests

## Quick start (Node 22.5+)

```bash
cd Repos/jee-main-score-planner
npm install
cp .env.example .env.local
# Edit ADMIN_PASSWORD and ADMIN_SESSION_SECRET in .env.local.
npm run seed
npm run dev
```

Open `http://localhost:3000`. Replace the example admin credentials before using the app outside local development. `npm run seed` runs the real, expanded, historical, and subject seeds, preserving earlier versions while adding the non-demo `published-2020-2026-v4` dataset. Re-running a seed with the same row count leaves its observations unchanged. Seed scripts use `node --import tsx` directly to avoid the hanging `tsx` CLI on Windows.

## Data coverage

The default non-demo dataset is **`published-2020-2026-v4`**, with **605 validated rows** in `data/real-observations-subjects-combined.csv`. The original **`published-2025-2026-v1`**, **`published-2023-2026-v2`**, and **`published-2020-2026-v3`** datasets remain available separately. These are **third-party aggregate marks–percentile threshold tables and labeled estimates**, not candidate-level observations, synthetic curves, or official NTA data. Usage rights have not been cleared for redistribution; review the source terms and obtain permission before deploying or sharing the dataset. Total-score coverage is limited to the following sessions:

| Year | Session | Validated rows | Distinct shifts | Percentile range |
| --- | --- | ---: | ---: | --- |
| 2020 | January | 93 | 6 | 60–100 |
| 2023 | January | 92 | 12 | 96–99.5 |
| 2025 | January | 139 | 10 | 90–99 |
| 2025 | April | 115 | 9 | 92–99 |
| 2026 | January | 40 | 10 | 90–99 |
| 2026 | April | 90 | 9 | 90–99 |

Subject-wise coverage is intentionally limited to the two shifts published by PW; no other subject shifts or years are inferred:

| Subject | Year / session | Validated rows | Distinct shifts | Percentile range |
| --- | --- | ---: | ---: | --- |
| Mathematics | 2026 January 21 S1/S2 | 12 | 2 | 90–99 |
| Physics | 2026 January 21 S1/S2 | 12 | 2 | 90–99 |
| Chemistry | 2026 January 21 S1/S2 | 12 | 2 | 90–99 |

The source URLs are:

- [Sri Chaitanya — 2020 January slot-wise thresholds](https://static.collegedekho.com/media/django-summernote/2020-03-17/2370b54b-dc88-466f-9bb3-eac9bcfca40a.pdf), with blank cells and percentage rows excluded
- [Rankers — 2023 January shift-wise table](https://myrankers.com/wp-content/uploads/2023/02/JAN-ATTEMPT-mark-vs-percentile.pdf), cross-checked against the [AdityaOnam structured transcription](https://raw.githubusercontent.com/AdityaOnam/jee-percentile-predictor/main/data/percentiles/jee-main-2023-january-percentiles.json)
- [Vedantu — 2025 January and April shift-wise tables](https://www.vedantu.com/jee-main/jee-main-marks-vs-percentile-2025)
- [PW — 2026 January shift-wise table](https://www.pw.live/news/jee-mains-marks-vs-percentile-2026-subject-wise)
- [PW — 2026 January 21 subject-wise estimates](https://www.pw.live/news/jee-mains-marks-vs-percentile-2026-subject-wise), limited to two shifts and six percentile tiers per subject
- [JEE Predictor — 2026 April shift-wise table](https://jeepredictor.in/articles/jee-mains-marks-vs-percentile-vs-rank-2026)

**Rights and official-data limitation:** third-party terms may restrict systematic retrieval, reproduction, or commercial use. Scraping was performed for local research at your request; deployment or redistribution still requires usage-rights review. The official [NTA 2026 Paper 1 result PDF](https://cdnbbsr.s3waas.gov.in/s3f8e59f4b2fe7c5705bf878bbd494ccdf/uploads/2026/04/20260423459353913.pdf) contains date/shift/percentile-range/candidate-count distributions but no raw-marks field, so it is reference material only and is not used to train a marks curve.

The combined snapshot covers **2020 January, 2023 January, 2025, and 2026**, plus limited **2026 January 21 subject-wise estimates**. The 2020 table contributes 93 numeric thresholds across all six January shifts; its blank cells and separate percentage rows are excluded, and its `>=` percentile semantics remain labeled as unofficial thresholds. The PW subject table contributes 36 rows across Mathematics, Physics, and Chemistry, but only two shifts; those coverage limits are visible in the predictor and are not presented as full historical coverage. For the requested 2016–2026 January/April window, **2016–2019, 2021–2022, 2023 April, and 2024 remain missing** because no verifiable shift-wise matched tables for those sessions have been found; the planner does not extrapolate them. A recovered 2022 table is June Session 1 and was not relabeled as January or April. The 2023 January table has 96 raw rows across all 12 shifts; four rows involved in two contradictory duplicate mark points are preserved in `data/real-observations-2023-raw.csv` but excluded from the publishable CSV. Range-valued cells are not imputed. The combined raw snapshot contains 612 rows and the publishable snapshot contains 605 rows; see `data/source-manifest-subjects.json` and `data/predictor-source-inventory.json` for provenance and predictor-tool review. Subject options are enabled with their two-shift limitation; validation remains **Not yet validated** where held-out evidence is insufficient.

To refresh the real-data snapshot from those sources, run:

```bash
python scripts/scrape_real_sources.py
python scripts/scrape_predictor_tools.py
python scripts/scrape_2020.py
python scripts/scrape_subjects.py
npm run seed:expanded
npm run seed:historical
npm run seed:subjects
```

These are manual research/import utilities. Review their output and validate the CSV before publishing a new dataset version. Percentile inputs accept up to two decimal places.

## Pages

### Predictor (`/`)

- January / April / Compare both
- Marks → Percentile and Percentile → Marks
- Total, Mathematics, Physics, Chemistry models kept separate; subject options show their limited two-shift coverage
- Scoring-scheme validation (total 0–300, subjects 0–100, whole marks)
- Decimal percentile targets, with valid-input and supported-coverage states distinguished
- Median/range or typical/conservative targets, shift coverage, optional mock-score gaps
- Responsive SVG chart with a non-chart result fallback

Every result is labeled: **Historical estimate, not an official NTA prediction.**

### Data & Accuracy (`/data`)

Shows dataset versions, years, sessions, sources, shifts, and forward-chaining validation results for each available score type. Later exam years are held out while only earlier years train. Separate session models and a pooled baseline are compared on the same cases. Insufficient evidence is shown as **Not yet validated**.

### Admin API (no public page)

The visible `/admin` page has been removed. Password-protected CSV validation and versioned publishing remain available through `/api/admin/*`. Download `public/csv-template.csv` or use `/csv-template.csv`. Uploads are previewed before publication. The app flags duplicate/contradictory rows, missing shifts, invalid values, and incompatible scoring schemes with row numbers. It does not collect names, roll numbers, or other candidate identifiers.

## CSV format

Required columns:

```text
year,session,exam_date,shift,score_type,raw_marks,percentile,source,source_quality,scoring_scheme_id
```

Optional column:

```text
observation_kind
```

Allowed values:

- `session`: `January` or `April`
- `score_type`: `total`, `mathematics`, `physics`, `chemistry`
- `source_quality`: `official` or `unofficial`
- `observation_kind`: `final_key_official` or `unofficial_estimate`
- `scoring_scheme_id`: `jee_main_paper1_total_v1` for total; `jee_main_paper1_subject_v1` for subjects

Each row is one matched marks–percentile observation. Multiple observations per shift are supported. The included snapshot uses `unofficial` / `unofficial_estimate`; official final-key/official-percentile records remain distinguishable in the database and UI.

## Prediction method

1. Group observations by dataset version, session, year, shift, score type, and scoring scheme.
2. Build a separate monotonic curve for each group; interpolate between supported observations only.
3. Do not extrapolate or silently bridge gaps larger than the score-type gap limit.
4. Estimate each eligible shift first, then weight shifts equally in the baseline.
5. Marks → Percentile reports the median and, with adequate coverage, the 10th–90th percentile range.
6. Percentile → Marks finds the lowest whole-number mark reaching the target in each shift, then reports the median and rounded-up 90th-percentile conservative target.
7. Sparse coverage withholds ranges/conservative targets. Unsupported inputs return `Not enough historical data for this input.`
8. Forward-chaining held-out MAE selects between separate January/April models and the pooled baseline on the same cases. If separate sessions do not improve, the API uses and labels the pooled baseline; insufficient evidence is labeled rather than presented as a proven session difference.

Total and subject models are never averaged together. A dataset containing only a 99-percentile cutoff supports that cutoff only; it does not invent a full curve.

## Validation

```bash
npm test
npm run typecheck
npm run build
```

Tests cover both prediction directions, both sessions, subject switching, duplicate/contradictory imports, cutoff-only datasets, sparse coverage, unsupported 99.9 targets, monotonic interpolation, equal shift weighting, and forward-chaining backtests.

## API

- `POST /api/predict` — prediction request; returns one result or January/April comparison results
- `GET /api/datasets` — versions, coverage, and sources
- `GET /api/accuracy` — forward-chaining validation summary
- `POST /api/admin/login` — admin authentication
- `POST /api/admin/logout` — clear admin session
- `POST /api/admin/validate` — authenticated CSV preview/validation
- `POST /api/admin/publish` — authenticated versioned dataset publication

## Database

`database/schema.sql` defines `dataset_versions` and `observations`, including indexes and constraints. The default database is `data/jee-score-planner.db`; override it with `DATABASE_PATH`.

## Deployment

### Node server / Docker-style deployment

1. Set strong `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` environment variables. Keep `COOKIE_SECURE=true` (the production default) behind HTTPS; use `COOKIE_SECURE=false` only for local HTTP preview.
2. Use a persistent disk for the SQLite file and set `DATABASE_PATH` to a writable location.
3. Initialize the schema with `database/schema.sql` or run the app's database initialization, then publish real datasets through the protected `/api/admin/publish` route. The included seed is available for loading the local real-data snapshot.
4. Run:

```bash
npm ci
npm run build
npm start
```

### Vercel

1. Import the repository into Vercel. `vercel.json` uses `npm ci` and `npm run build`; `.nvmrc` selects Node 22. The app requires **Node 22.5+** for `node:sqlite`.
2. Set strong `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` values in Vercel and keep `COOKIE_SECURE=true` behind HTTPS.
3. The public API routes use a **read-only in-memory SQLite snapshot** seeded from the four validated CSV files. `next.config.ts` explicitly traces those CSVs and `database/schema.sql` into the serverless functions. This mode does not persist writes.
4. `/api/admin/publish` returns **503** on Vercel because local serverless storage is not durable. For writable admin publishing, use a managed SQL database or another persistent database adapter; do not rely on a local SQLite file or an ephemeral `/tmp` database.
5. The connected project is `bt-74a8/jee-main-score-planner`; pushes to `main` trigger production deployments.

The Node server deployment instructions above remain the option for full writable SQLite admin publishing.

## Privacy and accuracy

No student account is required. Do not upload candidate names, roll numbers, application numbers, or other identifiers. Historical estimates can vary by shift, session, scoring scheme, and data quality; always read the coverage and validation panels before using a result.

## Campus imagery

The hero uses locally optimized Wikimedia Commons images; no Secret Study content or assets are copied.

- [IIT Delhi campus](https://commons.wikimedia.org/wiki/File:Iit_Delhi_campus.jpg) — Manishontop02, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0).
- [IIT Kanpur 4](https://commons.wikimedia.org/wiki/File:IIT_Kanpur_4.jpg) — NiteshSingh6789, [CC0](https://creativecommons.org/publicdomain/zero/1.0/deed.en).
- [IIT Madras campus main gate](https://commons.wikimedia.org/wiki/File:IIT_Madras_campus_main_gate.jpg) — Tester051005, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0).

Images are resized for the web. Delhi and Madras derivatives remain under CC BY-SA 4.0; attribution is also available in the site footer.
