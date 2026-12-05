"""Medicare Part D spending by drug (national, five years per release) and by state.

The national file is "wide": one column per metric per year (Tot_Spndng_2024 ...). It is
reshaped here to one row per drug, manufacturer and year so the warehouse stays simple.
"""
from __future__ import annotations

import json
import re

import pandas as pd

from config import CMS_API, DATA_DIR, DATAGOV_SEARCH, PARTD_GEO_FALLBACK, PARTD_GEO_TITLE, PARTD_SPENDING_ID, STATES
from fetch import get_json

PAGE = 5000
OUT = DATA_DIR / "partd"

# CMS column stem -> our name. Anything else year-suffixed is ignored.
METRICS = {
    "Tot_Spndng": "total_spending",
    "Tot_Dsg_Unts": "total_units",
    "Tot_Clms": "total_claims",
    "Tot_Benes": "total_beneficiaries",
    "Avg_Spnd_Per_Dsg_Unt_Wghtd": "spend_per_unit",
    "Avg_Spnd_Per_Clm": "spend_per_claim",
    "Avg_Spnd_Per_Bene": "spend_per_beneficiary",
    "Outlier_Flag": "outlier_flag",
}


def fetch_all(dataset_id: str, filters: dict | None = None) -> pd.DataFrame:
    rows, offset = [], 0
    url = f"{CMS_API}/{dataset_id}/data"
    while True:
        params = {"size": PAGE, "offset": offset, **{f"filter[{k}]": v for k, v in (filters or {}).items()}}
        page = get_json(url, params) or []
        rows.extend(page)
        if len(page) < PAGE:
            break
        offset += PAGE
    df = pd.DataFrame(rows)
    for k, v in (filters or {}).items():   # the API filters server-side; this also covers local files
        if k in df.columns:
            df = df[df[k] == v]
    return df


def to_num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.astype(str).str.replace(",", "").str.strip().replace({"": None}), errors="coerce")


def spending() -> pd.DataFrame:
    wide = fetch_all(PARTD_SPENDING_ID)
    if wide.empty:
        raise SystemExit("Part D spending: no rows returned")
    need = {"Brnd_Name", "Gnrc_Name", "Mftr_Name"}
    if not need <= set(wide.columns):
        raise SystemExit(f"Part D spending: expected columns {need}, got {sorted(wide.columns)[:20]}")
    years = sorted({int(m.group(1)) for c in wide.columns if (m := re.search(r"_(\d{4})$", c))})
    long = []
    for y in years:
        cols = {f"{stem}_{y}": name for stem, name in METRICS.items() if f"{stem}_{y}" in wide.columns}
        part = wide[["Brnd_Name", "Gnrc_Name", "Mftr_Name"] + list(cols)].rename(columns=cols)
        for c in cols.values():
            part[c] = to_num(part[c])
        part["year"] = y
        long.append(part)
    df = pd.concat(long, ignore_index=True).rename(
        columns={"Brnd_Name": "brand_name", "Gnrc_Name": "generic_name", "Mftr_Name": "manufacturer"})
    for c in ["brand_name", "generic_name", "manufacturer"]:
        df[c] = df[c].astype(str).str.strip()
    df = df[df["total_spending"].notna() | df["total_claims"].notna()]
    print(f"Part D spending: {len(wide):,} drug/manufacturer rows, years {years[0]}-{years[-1]}")
    return df


def geo_dataset() -> tuple[int, str]:
    """Newest yearly release of the state-level file, found through the data.gov catalog."""
    try:
        res = get_json(DATAGOV_SEARCH, {"q": f'title:"{PARTD_GEO_TITLE}"', "rows": 20})
        found = {}
        for pkg in (res or {}).get("result", {}).get("results", []):
            for r in pkg.get("resources", []):
                text = f"{r.get('name', '')} {r.get('description', '')}"
                m = re.search(r":\s*(\d{4})-\d{2}-\d{2}", text)
                u = r.get("url", "")
                mid = re.search(r"/data-api/v1/dataset/([0-9a-f-]{36})/data$", u)
                if m and mid:
                    found[int(m.group(1))] = mid.group(1)
        if found:
            y = max(found)
            return y, found[y]
    except Exception as e:  # catalog hiccups must not stop the run
        print(f"  geo discovery failed ({e}); using the known release")
    y = max(PARTD_GEO_FALLBACK)
    return y, PARTD_GEO_FALLBACK[y]


def by_state() -> pd.DataFrame:
    year, ds = geo_dataset()
    frames = []
    for state in STATES:
        f = fetch_all(ds, {"Prscrbr_Geo_Desc": state})
        frames.append(f)
    nat = fetch_all(ds, {"Prscrbr_Geo_Lvl": "National"})
    frames.append(nat)
    df = pd.concat(frames, ignore_index=True)
    if df.empty:
        raise SystemExit("Part D by state: no rows returned")
    keep = {"Prscrbr_Geo_Lvl": "geo_level", "Prscrbr_Geo_Desc": "geo", "Brnd_Name": "brand_name", "Gnrc_Name": "generic_name",
            "Tot_Prscrbrs": "prescribers", "Tot_Clms": "claims", "Tot_30day_Fills": "fills_30day",
            "Tot_Drug_Cst": "drug_cost", "Tot_Benes": "beneficiaries"}
    missing = [k for k in keep if k not in df.columns]
    if missing:
        raise SystemExit(f"Part D by state: missing columns {missing}; got {sorted(df.columns)}")
    df = df[list(keep)].rename(columns=keep)
    for c in ["prescribers", "claims", "fills_30day", "drug_cost", "beneficiaries"]:
        df[c] = to_num(df[c])
    df["year"] = year
    print(f"Part D by state: {year}, {len(df):,} rows ({', '.join(STATES)} + national)")
    return df


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    s = spending()
    s.to_parquet(OUT / "spending_by_drug.parquet", index=False)
    g = by_state()
    g.to_parquet(OUT / "by_state.parquet", index=False)
    (OUT / "manifest.json").write_text(json.dumps({
        "spending_years": sorted(int(y) for y in s["year"].unique()), "state_year": int(g["year"].iloc[0]),
        "fetched_at": pd.Timestamp.now(tz="America/New_York").isoformat(timespec="minutes")}, indent=1))
