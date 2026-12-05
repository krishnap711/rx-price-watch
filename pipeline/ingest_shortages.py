"""FDA drug shortages (openFDA, updated daily): one row per shortage record."""
from __future__ import annotations

import pandas as pd

from config import DATA_DIR, OPENFDA_SHORTAGES
from fetch import get_json

OUT = DATA_DIR / "shortages"
LIMIT = 100          # openFDA maximum page size


def first(x):
    if isinstance(x, list):
        return x[0] if x else None
    return x


def join(x):
    if isinstance(x, list):
        return "; ".join(str(v) for v in x if v)
    return x


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rows, skip, total = [], 0, None
    while total is None or skip < total:
        page = get_json(OPENFDA_SHORTAGES, {"limit": LIMIT, "skip": skip}) or {}
        total = page.get("meta", {}).get("results", {}).get("total", 0) if total is None else total
        res = page.get("results", [])
        if not res:
            break
        rows.extend(res)
        skip += LIMIT
        if skip >= 25000:      # openFDA's paging ceiling
            break
    if not rows:
        raise SystemExit("openFDA shortages: no records returned")
    out = []
    for r in rows:
        o = r.get("openfda", {}) or {}
        out.append({
            "generic_name": first(r.get("generic_name")),
            "proprietary_name": first(r.get("proprietary_name")),
            "openfda_generic_name": first(o.get("generic_name")),
            "openfda_brand_name": first(o.get("brand_name")),
            "substance_name": join(o.get("substance_name")),
            "company_name": first(r.get("company_name")),
            "status": first(r.get("status")),
            "availability": first(r.get("availability")),
            "dosage_form": first(r.get("dosage_form")),
            "presentation": first(r.get("presentation")),
            "therapeutic_category": join(r.get("therapeutic_category")),
            "shortage_reason": first(r.get("shortage_reason")),
            "package_ndc": first(r.get("package_ndc")),
            "initial_posting_date": first(r.get("initial_posting_date")),
            "update_date": first(r.get("update_date")),
            "discontinued_date": first(r.get("discontinued_date")),
        })
    df = pd.DataFrame(out)
    for c in ["initial_posting_date", "update_date", "discontinued_date"]:
        df[c] = pd.to_datetime(df[c], errors="coerce", format="mixed").dt.date
    df.to_parquet(OUT / "shortages.parquet", index=False)
    print(f"openFDA shortages: {len(df):,} records ({(df['status'] == 'Current').sum():,} current)")


if __name__ == "__main__":
    main()
