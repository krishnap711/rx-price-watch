"""Medicare negotiated prices ("maximum fair prices") from CMS's selected-drug data file.

One row per drug package (NDC) and price period. A price gets a new row when it starts,
is adjusted for inflation each January, or ends because the drug left the program. The
warehouse turns these rows into one timeline per drug.

If CMS can't be reached, the last saved copy is kept. On a first run with no copy at all,
the rows are built from the announced prices in the warehouse seed so the site still works.
"""
from __future__ import annotations

import csv
import json
import re
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import duckdb

from config import CMS_MFP_FILE, DATA_DIR, ROOT
from fetch import download

OUT = DATA_DIR / "negotiated"
DEST = OUT / "mfp.parquet"
SEED = ROOT / "warehouse" / "seeds" / "negotiated_drugs.csv"

# our name -> words to look for in CMS's column header (headers are matched loosely)
WANT = {
    "ipay": ["ipay"],
    "drug_name": ["selected drug name"],
    "ingredient": ["active ingredient"],
    "ndc11": ["ndc 11"],
    "hcpcs": ["hcpcs code"],
    "mfp_30day": ["single mfp per 30"],
    "effective_date": ["mfp effective date"],
    "end_date": ["mfp end date"],
    "as_of_date": ["as of date"],
    "update_type": ["type of update"],
    "remarks": ["remarks"],
}


def norm(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", h.lower()).strip()


def column_map(cols: list[str]) -> dict[str, str]:
    out = {}
    for key, words in WANT.items():
        for c in cols:
            n = norm(c)
            # "hcpcs code" must not pick "hcpcs code dosage" and "ndc 11" must not pick "xref ndc 11"
            if any(n == w or (n.startswith(w) and key not in ("hcpcs", "ndc11")) for w in words):
                out.setdefault(key, c)
    missing = {"ipay", "drug_name", "mfp_30day", "effective_date"} - out.keys()
    if missing:
        raise SystemExit(f"negotiated prices: columns not found: {sorted(missing)} in {cols}")
    return out


def find_csv(path: Path, tmp: Path) -> Path:
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if n.lower().endswith(".csv")]
            if not names:
                raise SystemExit("negotiated prices: no CSV inside the CMS zip file")
            return Path(z.extract(max(names, key=lambda n: z.getinfo(n).file_size), tmp))
    return path


def write(csv_path: Path) -> int:
    con = duckdb.connect()
    cols = [r[0] for r in con.execute(
        f"describe select * from read_csv('{csv_path}', all_varchar=true, header=true)").fetchall()]
    c = column_map(cols)
    col = lambda k: f'"{c[k]}"' if k in c else "null"   # noqa: E731
    date = lambda k: f"coalesce(try_strptime({col(k)}, '%m/%d/%Y'), try_strptime({col(k)}, '%Y-%m-%d'))::date"   # noqa: E731
    money = lambda k: f"try_cast(regexp_replace({col(k)}, '[$,\\s]', '', 'g') as double)"   # noqa: E731
    con.execute(f"""
        copy (
          select try_cast({col('ipay')} as integer)        as ipay,
                 trim({col('drug_name')})                  as drug_name,
                 trim({col('ingredient')})                 as ingredient,
                 trim({col('ndc11')})                      as ndc11,
                 nullif(trim({col('hcpcs')}), '')          as hcpcs,
                 {money('mfp_30day')}                      as mfp_30day,
                 {date('effective_date')}                  as effective_date,
                 {date('end_date')}                        as end_date,
                 {date('as_of_date')}                      as as_of_date,
                 trim({col('update_type')})                as update_type,
                 trim({col('remarks')})                    as remarks
          from read_csv('{csv_path}', all_varchar=true, header=true)
          where nullif(trim({col('drug_name')}), '') is not null
        ) to '{DEST}' (format parquet)
    """)
    return con.execute(f"select count(*) from '{DEST}'").fetchone()[0]


def from_seed() -> int:
    """Announced prices only (no inflation updates or end dates): a stand-in until CMS is reachable."""
    rows = list(csv.DictReader(SEED.open()))
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "seed.csv"
        with p.open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["IPAY", "Selected Drug Name", "Active Ingredient Name", "Single MFP per 30 DES",
                        "MFP Effective Date", "Type of Update"])
            for r in rows:
                w.writerow([r["price_year"], r["drug_name"].upper(), r["generic_key"], r["negotiated_price_30day"],
                            f"1/1/{r['price_year']}", "Announced price (fact sheet)"])
        return write(p)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    source = CMS_MFP_FILE
    try:
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp) / "mfp_download"
            download(CMS_MFP_FILE, raw)
            n = write(find_csv(raw, Path(tmp)))
    except Exception as e:                       # noqa: BLE001  any failure: keep what we have
        if DEST.exists():
            print(f"negotiated prices: CMS file not available ({e}); keeping the saved copy")
            return
        print(f"negotiated prices: CMS file not available ({e}); using the announced prices in the seed")
        source, n = "seed", from_seed()
    (OUT / "manifest.json").write_text(json.dumps(
        {"source": source, "rows": n, "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")}, indent=1))
    print(f"negotiated prices: {n:,} rows from {source}")


if __name__ == "__main__":
    main()
