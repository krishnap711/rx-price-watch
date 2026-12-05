"""NADAC: what retail pharmacies pay, per unit, for ~30,000 drug products, published weekly.

Each calendar-year file holds every weekly reference file of that year (one row per NDC per
week, ~1.5M rows). Rows are reduced here to one row per drug product (the NDC description,
e.g. "ATORVASTATIN 20 MG TABLET") per week, taking the median across that product's NDCs.
Past years are downloaded once; the current year is refreshed whenever a new file appears.
"""
from __future__ import annotations

import json
import re
import tempfile
from datetime import date
from pathlib import Path

import duckdb

from config import DATA_DIR, DATAGOV_SEARCH, MEDICAID_METASTORE, NADAC_URLS, NADAC_YEARS
from fetch import download, get_json

OUT = DATA_DIR / "nadac"
MANIFEST = OUT / "manifest.json"
TITLE = re.compile(r"^NADAC \(National Average Drug Acquisition Cost\)\s+(\d{4})$", re.I)


def _dist_urls(dist) -> list[str]:
    urls = []
    for d in dist or []:
        d = d.get("data", d)
        u = d.get("downloadURL") or d.get("accessURL")
        if u and u.lower().endswith(".csv"):
            urls.append(u)
    return urls


def discover() -> dict[int, str]:
    if NADAC_URLS:   # offline / manual override
        return {int(k): v for k, v in (p.split("=", 1) for p in NADAC_URLS.split(","))}
    found: dict[int, str] = {}
    try:
        items = get_json(MEDICAID_METASTORE, {"show-reference-ids": "false"}) or []
        for ds in items:
            m = TITLE.match(str(ds.get("title", "")).strip())
            if m and (u := _dist_urls(ds.get("distribution"))):
                found[int(m.group(1))] = u[0]
    except Exception as e:
        print(f"  medicaid catalog failed ({e}); trying data.gov")
    if not found:
        res = get_json(DATAGOV_SEARCH, {"q": 'title:"NADAC (National Average Drug Acquisition Cost)"', "rows": 50}) or {}
        for pkg in res.get("result", {}).get("results", []):
            m = TITLE.match(str(pkg.get("title", "")).strip())
            urls = [r.get("url", "") for r in pkg.get("resources", []) if str(r.get("url", "")).lower().endswith(".csv")]
            if m and urls:
                found[int(m.group(1))] = urls[0]
    if not found:
        raise SystemExit("NADAC: could not find any yearly files in the Medicaid or data.gov catalogs")
    return found


# The CSV headers have changed wording over the years; match them loosely.
WANT = {
    "description": ["ndc description"],
    "ndc": ["ndc"],
    "price": ["nadac per unit", "nadac_per_unit"],
    "effective": ["effective date"],
    "unit": ["pricing unit"],
    "otc": ["otc"],
    "klass": ["classification for rate setting"],
    "generic_price": ["corresponding generic drug nadac per unit"],
    "as_of": ["as of date"],
}


def column_map(cols: list[str]) -> dict[str, str]:
    norm = {re.sub(r"[^a-z0-9]+", " ", c.lower()).strip(): c for c in cols}
    out = {}
    for key, options in WANT.items():
        for o in options:
            if o in norm:
                out[key] = norm[o]
                break
    missing = [k for k in ["description", "price", "unit", "as_of"] if k not in out]
    if missing:
        raise SystemExit(f"NADAC: missing columns {missing}; file has {cols}")
    return out


def aggregate(csv: Path, dest: Path) -> int:
    con = duckdb.connect()
    cols = [r[0] for r in con.execute(f"describe select * from read_csv('{csv}', all_varchar=true, header=true)").fetchall()]
    c = column_map(cols)
    q = lambda k: f'"{c[k]}"' if k in c else "null"   # noqa: E731
    date = lambda k: f"coalesce(try_strptime({q(k)}, '%m/%d/%Y'), try_strptime({q(k)}, '%Y-%m-%d'))::date"   # noqa: E731
    num = lambda k: f"try_cast(replace({q(k)}, ',', '') as double)"   # noqa: E731
    con.execute(f"""
        copy (
          select {date('as_of')} as as_of_date,
                 upper(trim({q('description')}))            as description,
                 upper(trim({q('unit')}))                   as pricing_unit,
                 coalesce(upper(trim({q('klass')})), '?')    as classification,
                 coalesce(upper(trim({q('otc')})), 'N')      as otc,
                 median({num('price')})                     as nadac_per_unit,
                 median({num('generic_price')})             as generic_nadac_per_unit,
                 count(distinct {q('ndc')})                 as ndcs,
                 max({date('effective')})                   as latest_effective_date
          from read_csv('{csv}', all_varchar=true, header=true)
          where {num('price')} > 0 and {date('as_of')} is not null
          group by all
        ) to '{dest}' (format parquet)
    """)
    return con.execute(f"select count(*) from '{dest}'").fetchone()[0]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
    urls = discover()
    this_year = date.today().year
    years = [y for y in sorted(urls) if y > this_year - NADAC_YEARS]
    for y in years:
        dest = OUT / f"year={y}.parquet"
        if dest.exists() and manifest.get(str(y)) == urls[y]:
            print(f"NADAC {y}: up to date")
            continue
        with tempfile.TemporaryDirectory() as tmp:
            csv = Path(tmp) / f"nadac_{y}.csv"
            print(f"NADAC {y}: downloading {urls[y]}")
            download(urls[y], csv)
            n = aggregate(csv, dest)
        manifest[str(y)] = urls[y]
        print(f"NADAC {y}: {n:,} product-weeks")
    for old in OUT.glob("year=*.parquet"):        # keep the window small
        if int(old.stem.split("=")[1]) not in years:
            old.unlink()
            manifest.pop(old.stem.split("=")[1], None)
    MANIFEST.write_text(json.dumps(manifest, indent=1))


if __name__ == "__main__":
    main()
