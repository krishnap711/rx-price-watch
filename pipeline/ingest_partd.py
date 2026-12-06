"""Medicare Part D spending by drug (national, five years per release) and by state.

The national file is "wide": one column per metric per year (Tot_Spndng_2024 ...). It is
reshaped here to one row per drug, manufacturer and year so the warehouse stays simple.
"""
from __future__ import annotations

import json
import re

import pandas as pd

from config import CMS_API, CMS_CATALOG, DATA_DIR, DATAGOV_SEARCH, PARTD_GEO_FALLBACK, PARTD_GEO_TITLE, PARTD_SPENDING_ID, STATES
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


YEAR = re.compile(r":\s*(\d{4})-\d{2}-\d{2}")
DATASET_ID = re.compile(r"/data-api/v1/dataset/([0-9a-f-]{36})/data$")


def _releases_from_cms() -> dict[int, str]:
    """Yearly releases listed in CMS's own catalog (data.cms.gov/data.json)."""
    found = {}
    cat = get_json(CMS_CATALOG) or {}
    for ds in cat.get("dataset", []):
        if str(ds.get("title", "")).strip() != PARTD_GEO_TITLE:
            continue
        for d in ds.get("distribution", []):
            m, mid = YEAR.search(str(d.get("title", ""))), DATASET_ID.search(str(d.get("accessURL") or d.get("downloadURL") or ""))
            if m and mid:
                found.setdefault(int(m.group(1)), mid.group(1))
    return found


def _releases_from_datagov() -> dict[int, str]:
    """The same list through the data.gov catalog search."""
    found = {}
    res = get_json(DATAGOV_SEARCH, {"q": f'title:"{PARTD_GEO_TITLE}"', "rows": 20}) or {}
    for pkg in res.get("result", {}).get("results", []):
        for r in pkg.get("resources", []):
            m = YEAR.search(f"{r.get('name', '')} {r.get('description', '')}")
            mid = DATASET_ID.search(str(r.get("url", "")))
            if m and mid:
                found.setdefault(int(m.group(1)), mid.group(1))
    return found


def geo_dataset() -> tuple[int, str]:
    """Newest yearly release of the state-level file: CMS's catalog first, then data.gov,
    then the newest release known when this was written."""
    found: dict[int, str] = {}
    for name, look in (("CMS catalog", _releases_from_cms), ("data.gov", _releases_from_datagov)):
        try:
            found = look()
        except Exception as e:  # noqa: BLE001  a catalog hiccup must not stop the run
            print(f"  state file lookup via {name} failed ({e})")
            continue
        if found:
            print(f"  state file releases via {name}: {sorted(found)}")
            break
    known = found or PARTD_GEO_FALLBACK
    y = max(known)
    if not found:
        print(f"::warning::no catalog answered; using the known {y} state release")
    return y, known[y]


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
