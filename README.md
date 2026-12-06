# Rx Price Watch: what prescription drugs really cost

**Live site → https://krishnap711.github.io/rx-price-watch/**

A public tool and data story built from four free government sources. Anyone can type the name of a medicine and see:

- what retail pharmacies pay for it **this week**, and how that has moved over three years
- whether it is on the **FDA shortage list** right now
- how much **Medicare** spends on it and how many people use it
- whether a **generic** version exists and how much cheaper it is
- whether it has a new **Medicare negotiated price**

Below the lookup, a scroll story answers the bigger questions: where Medicare's drug money goes, how much GLP-1 drugs (Ozempic, Mounjaro) changed the picture, how far brand and generic prices sit apart, which prices are spiking, whether shortages push prices up, and how New Jersey and New York compare.

The site refreshes itself twice a day. Nobody has to run anything.

---

## Questions it answers

| Section | Question | Method |
|---|---|---|
| **Look up** | What does this medicine cost, is it available, is there a cheaper version? | Joins all sources on one medicine key; the plain-language summary is generated from the data |
| **Medicare spending** | Why did Part D spending change? | Exact **price vs volume decomposition** (midpoint method) for drugs present in both years, plus new and discontinued drugs |
| **Brand vs generic** | How much more do brands cost, and what could switching save? | Brand NADAC price vs its corresponding generic; Medicare brand units re-priced at the generic's average unit cost |
| **Price moves** | Are pharmacy prices going up or down? | **Chained Jevons price index** (monthly, generic and brand); 4/13/52-week changes; spike rule: ≥50% in 13 weeks |
| **Shortages** | Do prices jump when a shortage starts? | **Event study**: generic price change 13 weeks either side of the posting date, minus the change for all other generics, with a bootstrap 95% interval |
| **Negotiated prices** | How big are the Medicare negotiated discounts, and what has changed since? | CMS's negotiated-price data file turned into one timeline per drug (start, yearly inflation steps, end dates, renegotiations), joined to fact-sheet list prices and Medicare's own spending; a dbt test checks the file against the announced prices |
| **NJ & NY** | Which drugs cost Medicare the most here? | CMS Part D prescriber data by state |

## Architecture

```mermaid
flowchart LR
  A[CMS Part D spending by drug<br/>yearly] --> P1[ingest_partd.py]
  B[CMS Part D by state<br/>yearly] --> P1
  C[Medicaid NADAC<br/>weekly pharmacy costs] --> P2[ingest_nadac.py]
  D[openFDA drug shortages<br/>daily] --> P3[ingest_shortages.py]
  E[CMS negotiated-price file<br/>when CMS updates it] --> P4[ingest_negotiated.py]
  F[CMS fact sheets<br/>list prices, costs: dbt seed] --> W
  P1 & P2 & P3 & P4 --> S[(Parquet<br/>data branch)]
  S --> W[dbt + DuckDB<br/>staging → intermediate → marts<br/>tests incl. match rates]
  W --> AN[analysis/run_analysis.py<br/>event study, findings, lookup files]
  AN --> J[JSON]
  J --> SITE[Static site<br/>Vite · Observable Plot]
  SITE --> GP[GitHub Pages]
```

**Why this design:** all of it runs free on GitHub Actions and Pages. The site is static, so it never sleeps. NADAC's weekly files (about 1.5 million rows a year) are reduced during ingest to one row per drug product per week, so the warehouse builds in seconds. If one source is down on a given day, the others still refresh and the last good copy is used.

## The hard part: matching one medicine across four sources

Each source names the same medicine differently:

| Source | Example |
|---|---|
| Medicare | `Amlodipine Besylate/Benazepril Hcl` |
| NADAC | `AMLODIPINE-BENAZEPRIL 10-20 MG CAPSULE` |
| NADAC (brand) | `ELIQUIS 5 MG TABLET` |
| FDA | `Amlodipine Besylate Tablet` |

The `ingredient_key` dbt macro builds one key per medicine:
1. Upper-case the name.
2. Cut the strength.
3. Drop salt and dosage-form words, but never the first word, so `POTASSIUM CHLORIDE` survives.
4. Split combination drugs and sort their parts.

Brand products are then resolved through Medicare's brand-to-generic table, so Eliquis becomes apixaban. A looser 8-letter key catches names Medicare cuts off at 30 characters. Match rates are reported on the site and tested in dbt.

## Tech stack

- **Ingestion:** Python, `requests`, DuckDB over the raw CSV and JSON, Parquet
- **Warehouse:** dbt-core + dbt-duckdb. It has staging views, intermediate entity resolution and marts for every question, plus generic and singular tests (keys, accepted values, match-rate thresholds, the decomposition adding up exactly, no future-dated prices).
- **Analysis:** pandas, NumPy (event study with bootstrap)
- **Front end:** Vite, Observable Plot, canvas animation; light and dark mode; colour-blind-checked palette; respects reduced-motion settings
- **Automation:** GitHub Actions (twice daily) → GitHub Pages

## Run it locally

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Option A: real data (downloads ~3 years of NADAC files, a few minutes)
./run_pipeline.sh --ingest

# Option B: offline sample data in the real file formats (seconds)
python tests/make_sample_data.py /tmp/rx_sample
eval "$(python tests/make_sample_data.py /tmp/rx_sample --env)"
./run_pipeline.sh --ingest

cd site && npm install && npm run dev
```

## Limitations

- **NADAC is what pharmacies pay, not what patients pay.** Copays depend on insurance.
- **Medicare spending is gross**, before confidential manufacturer rebates.
- **The generic-savings estimate is rough.** It assumes brand and generic units are comparable.
- **The event study is observational.** It shows association, not cause.
- **Name matching is rule-based.** A small share of products stay unmatched, and the site reports how many.
- **NADAC survey changes move rates by themselves.** In 2024 CMS changed its method and survey sample, and generic rates swung by 10% or more within months. The price-index chart marks these dates and also shows the last 12 months on their own.
- **Supplies are counted but not listed.** Part D also pays for syringes, pen needles and similar supplies. They stay in the spending totals but are left out of the medicine directory.
- **Pharmacy-only store brands are not listed.** NADAC products that match no medicine Medicare knows (mostly over-the-counter store brands) count in the price trends but have no page of their own.

---

Data: [CMS Medicare Part D](https://data.cms.gov/), [Medicaid NADAC](https://www.medicaid.gov/medicaid/prescription-drugs/pharmacy-pricing), [openFDA](https://open.fda.gov/apis/drug/drugshortages/), [CMS negotiated prices](https://www.cms.gov/initiatives/medicare-prescription-drug-affordability/overview/medicare-drug-price-negotiation-program/selected-drugs-negotiated-prices). Not affiliated with any government agency. Not medical advice.
Built by [Krishna Patel](https://www.linkedin.com/in/krishnapatel711/).
