"""Write small FAKE files in the real formats of every source, so the whole pipeline can be
run and tested offline. Real names are used for realism; every number here is invented.

    python tests/make_sample_data.py /tmp/rx_sample
    eval "$(python tests/make_sample_data.py /tmp/rx_sample --env)"   # point the pipeline at it
"""
import csv
import json
import random
import sys
import zlib
from datetime import date, timedelta
from pathlib import Path

random.seed(7)
SPEND_ID = "7e0b4365-fd63-4a29-8f5e-e0ac9f66a81b"
GEO_ID = "00000000-0000-4000-8000-000000002023"

# brand, generic (CMS style), nadac description stem, unit, base unit price, brand?, generic twin
DRUGS = [
    ("Eliquis", "Apixaban", "ELIQUIS", "EA", 9.8, True, None),
    ("Jardiance", "Empagliflozin", "JARDIANCE", "EA", 19.5, True, None),
    ("Ozempic", "Semaglutide", "OZEMPIC", "ML", 320.0, True, None),
    ("Mounjaro", "Tirzepatide", "MOUNJARO", "ML", 450.0, True, None),
    ("Trulicity", "Dulaglutide", "TRULICITY", "ML", 380.0, True, None),
    ("Januvia", "Sitagliptin Phosphate", "JANUVIA", "EA", 17.0, True, None),
    ("Farxiga", "Dapagliflozin Propanediol", "FARXIGA", "EA", 18.5, True, None),
    ("Xarelto", "Rivaroxaban", "XARELTO", "EA", 17.2, True, None),
    ("Entresto", "Sacubitril/Valsartan", "ENTRESTO", "EA", 10.5, True, None),
    ("Trelegy Ellipta", "Fluticasone/Umeclidin/Vilanter", "TRELEGY ELLIPTA", "EA", 21.0, True, None),
    ("Lipitor", "Atorvastatin Calcium", "LIPITOR", "EA", 12.0, True, "Atorvastatin Calcium"),
    ("Atorvastatin Calcium", "Atorvastatin Calcium", "ATORVASTATIN CALCIUM", "EA", 0.05, False, None),
    ("Synthroid", "Levothyroxine Sodium", "SYNTHROID", "EA", 1.9, True, "Levothyroxine Sodium"),
    ("Levothyroxine Sodium", "Levothyroxine Sodium", "LEVOTHYROXINE SODIUM", "EA", 0.16, False, None),
    ("Norvasc", "Amlodipine Besylate", "NORVASC", "EA", 3.4, True, "Amlodipine Besylate"),
    ("Amlodipine Besylate", "Amlodipine Besylate", "AMLODIPINE BESYLATE", "EA", 0.02, False, None),
    ("Metformin Hcl", "Metformin Hcl", "METFORMIN HCL", "EA", 0.03, False, None),
    ("Lisinopril", "Lisinopril", "LISINOPRIL", "EA", 0.03, False, None),
    ("Amoxicillin", "Amoxicillin", "AMOXICILLIN", "EA", 0.12, False, None),
    ("Albuterol Sulfate HFA", "Albuterol Sulfate", "ALBUTEROL SULFATE HFA", "GM", 1.6, False, None),
    ("Adderall", "Dextroamphetamine Sacc/Amphetamine", "ADDERALL", "EA", 8.0, True, "Dextroamphetamine Sacc/Amphetamine"),
    ("Dextroamphetamine Sacc/Amphetamine", "Dextroamphetamine Sacc/Amphetamine", "DEXTROAMPHETAMINE-AMPHETAMINE", "EA", 0.55, False, None),
    ("Gabapentin", "Gabapentin", "GABAPENTIN", "EA", 0.04, False, None),
    ("Omeprazole", "Omeprazole", "OMEPRAZOLE DR", "EA", 0.05, False, None),
    ("Losartan Potassium", "Losartan Potassium", "LOSARTAN POTASSIUM", "EA", 0.04, False, None),
    ("Sertraline Hcl", "Sertraline Hcl", "SERTRALINE HCL", "EA", 0.04, False, None),
    ("Imbruvica", "Ibrutinib", "IMBRUVICA", "EA", 470.0, True, None),
    ("Xtandi", "Enzalutamide", "XTANDI", "EA", 115.0, True, None),
    ("Methotrexate Sodium", "Methotrexate Sodium", "METHOTREXATE", "EA", 0.45, False, None),
    ("Cisplatin", "Cisplatin", "CISPLATIN", "ML", 0.6, False, None),
    # the rest of the drugs on Medicare's negotiated-price lists
    ("Novolog", "Insulin Aspart", "NOVOLOG", "ML", 30.0, True, None),
    ("Enbrel", "Etanercept", "ENBREL", "ML", 1400.0, True, None),
    ("Stelara", "Ustekinumab", "STELARA", "ML", 13000.0, True, None),
    ("Pomalyst", "Pomalidomide", "POMALYST", "EA", 780.0, True, None),
    ("Ofev", "Nintedanib Esylate", "OFEV", "EA", 210.0, True, None),
    ("Ibrance", "Palbociclib", "IBRANCE", "EA", 690.0, True, None),
    ("Linzess", "Linaclotide", "LINZESS", "EA", 18.0, True, None),
    ("Calquence", "Acalabrutinib", "CALQUENCE", "EA", 255.0, True, None),
    ("Austedo", "Deutetrabenazine", "AUSTEDO", "EA", 120.0, True, None),
    ("Breo Ellipta", "Fluticasone/Vilanterol", "BREO ELLIPTA", "EA", 11.0, True, None),
    ("Xifaxan", "Rifaximin", "XIFAXAN", "EA", 50.0, True, None),
    ("Vraylar", "Cariprazine Hcl", "VRAYLAR", "EA", 50.0, True, None),
    ("Tradjenta", "Linagliptin", "TRADJENTA", "EA", 18.0, True, None),
    ("Janumet", "Sitagliptin Phos/Metformin Hcl", "JANUMET", "EA", 9.0, True, None),
    ("Otezla", "Apremilast", "OTEZLA", "EA", 80.0, True, None),
]
YEARS = [2020, 2021, 2022, 2023, 2024]
GROWTH = {"Semaglutide": 1.55, "Tirzepatide": 3.0, "Apixaban": 1.12, "Empagliflozin": 1.2, "Dulaglutide": 1.05}


def spending_rows():
    rows = []
    for brand, generic, _, _, price, is_brand, _ in DRUGS:
        if generic == "Tirzepatide":
            base_units = 2e5
        else:
            base_units = random.uniform(2e6, 4e8) if not is_brand else random.uniform(5e5, 5e7)
        g = GROWTH.get(generic, random.uniform(0.95, 1.08))
        r = {"Brnd_Name": brand, "Gnrc_Name": generic, "Tot_Mftr": "1", "Mftr_Name": "Overall"}
        for i, y in enumerate(YEARS):
            if generic == "Tirzepatide" and y < 2022:
                continue
            units = base_units * g ** i
            unit_price = price * 1.05 ** i * (1.0 if is_brand else random.uniform(0.9, 1.05))
            spend = units * unit_price
            claims = units / random.uniform(28, 90)
            benes = claims / random.uniform(3, 9)
            r |= {f"Tot_Spndng_{y}": f"{spend:.2f}", f"Tot_Dsg_Unts_{y}": f"{units:.0f}", f"Tot_Clms_{y}": f"{claims:.0f}",
                  f"Tot_Benes_{y}": f"{benes:.0f}", f"Avg_Spnd_Per_Dsg_Unt_Wghtd_{y}": f"{unit_price:.4f}",
                  f"Avg_Spnd_Per_Clm_{y}": f"{spend / claims:.2f}", f"Avg_Spnd_Per_Bene_{y}": f"{spend / benes:.2f}",
                  f"Outlier_Flag_{y}": "0"}
        r["Chg_Avg_Spnd_Per_Dsg_Unt_23_24"] = "0.05"
        r["CAGR_Avg_Spnd_Per_Dsg_Unt_20_24"] = "0.05"
        rows.append(r)
        mf = dict(r, Mftr_Name="Sample Pharma Co")   # one manufacturer-level duplicate per drug
        rows.append(mf)
    return rows


def geo_rows():
    rows = []
    for geo, lvl, scale in [("New Jersey", "State", 0.03), ("New York", "State", 0.06), ("National", "National", 1.0)]:
        for brand, generic, *_ in DRUGS:
            cost = random.uniform(5e7, 9e9) * scale
            claims = cost / random.uniform(20, 600)
            rows.append({"Prscrbr_Geo_Lvl": lvl, "Prscrbr_Geo_Cd": "", "Prscrbr_Geo_Desc": geo, "Brnd_Name": brand,
                         "Gnrc_Name": generic, "Tot_Prscrbrs": str(int(claims / 40)), "Tot_Clms": f"{claims:.0f}",
                         "Tot_30day_Fills": f"{claims * 1.4:.0f}", "Tot_Drug_Cst": f"{cost:.2f}",
                         "Tot_Benes": f"{claims / 5:.0f}"})
    return rows


NADAC_COLS = ["NDC Description", "NDC", "NADAC Per Unit", "Effective Date", "Pricing Unit", "Pharmacy Type Indicator",
              "OTC", "Explanation Code", "Classification for Rate Setting", "Corresponding Generic Drug NADAC Per Unit",
              "Corresponding Generic Drug Effective Date", "As of Date"]


def nadac_files(root: Path, today: date) -> dict:
    strengths = {"EA": ["10 MG TABLET", "20 MG TABLET"], "ML": ["2 MG/1.5 ML PEN"], "GM": ["90 MCG INHALER"]}
    generic_of = {d[0]: d[6] for d in DRUGS}
    base = {d[2]: d[4] for d in DRUGS}
    spikes = {"AMOXICILLIN": (date(today.year - 1, 9, 1), 2.4), "CISPLATIN": (date(today.year - 2, 11, 1), 3.0),
              "METHOTREXATE": (date(today.year, 3, 1), 1.8)}
    out = {}
    start = today - timedelta(days=365 * 2 + 150)
    for y in range(start.year, today.year + 1):
        path = root / f"nadac_{y}.csv"
        with open(path, "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(NADAC_COLS)
            d = date(y, 1, 1)
            while d.weekday() != 2:
                d += timedelta(days=1)
            while d.year == y and d <= today:
                if d >= start:
                    for brand, generic, stem, unit, price, is_brand, twin in DRUGS:
                        t = (d - start).days / 365
                        p = price * (1.03 ** t if is_brand else 0.97 ** t)
                        if stem in spikes and d >= spikes[stem][0]:
                            p *= spikes[stem][1]
                        gen_price = ""
                        if twin:
                            twin_stem = next(x[2] for x in DRUGS if x[0] == twin)
                            gen_price = f"{base[twin_stem] * 0.97 ** t:.5f}"
                        for k, s in enumerate(strengths[unit]):
                            for n in range(2):
                                ndc = f"{zlib.crc32(f'{stem}{s}{n}'.encode()) % 10**11:011d}"
                                w.writerow([f"{stem} {s}", ndc, f"{p * (1 + 0.3 * k) * random.uniform(0.99, 1.01):.5f}",
                                            d.strftime("%m/%d/%Y"), unit, "C/I", "N", "1",
                                            "B" if is_brand else "G", gen_price, d.strftime("%m/%d/%Y") if gen_price else "",
                                            d.strftime("%m/%d/%Y")])
                d += timedelta(days=7)
        out[y] = str(path)
    return out


def shortages():
    recs = []
    for name, status, posted, form in [("Amoxicillin Capsule", "Current", "10/03/2025", "Capsule"),
                                       ("Cisplatin Injection", "Resolved", "02/10/2025", "Injection"),
                                       ("Methotrexate Injection", "Current", "03/15/2026", "Injection"),
                                       ("Albuterol Sulfate Solution", "Current", "05/01/2026", "Solution"),
                                       ("Dextroamphetamine Saccharate, Amphetamine Aspartate Tablet", "Current", "10/12/2022", "Tablet"),
                                       ("Lisinopril Tablet", "To Be Discontinued", "07/01/2026", "Tablet")]:
        for k in range(2):
            recs.append({"generic_name": name, "proprietary_name": "", "company_name": f"Sample Labs {k}", "status": status,
                         "availability": "Limited Availability" if status == "Current" else "Available",
                         "dosage_form": form, "presentation": f"{name}, sample presentation {k}", "therapeutic_category": ["Sample"],
                         "shortage_reason": "Demand increase for the drug", "package_ndc": f"0000-000{k}-01",
                         "initial_posting_date": posted, "update_date": posted,
                         "openfda": {"generic_name": [name.split(" ")[0].upper()]} if k == 0 else {}})
    return {"meta": {"results": {"total": len(recs)}}, "results": recs}


def negotiated_csv(path: Path) -> None:
    """CMS's negotiated-price file layout: the announced prices from the seed, a January
    inflation step for each drug, one drug leaving the program and one with no price set."""
    import csv
    seed = list(csv.DictReader((Path(__file__).resolve().parents[1] / "warehouse/seeds/negotiated_drugs.csv").open()))
    head = ["IPAY", "Selected Drug Name", "Active Ingredient Name or Active Moiety Name", "NDC-9", "NDC-11", "XREF NDC-11",
            "HCPCS Code", "MFP Effective Date", "MFP End Date", "Single MFP per 30 DES", "NDC-9 MFP per Unit Price",
            "HCPCS Code Dosage", "HCPCS Code Dosage Price", "HCPCS MFP Effective Date", "HCPCS MFP End Date",
            "As of Date", "Type of Update", "Remarks"]
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(head)
        for i, r in enumerate(seed):
            y, p = int(r["price_year"]), float(r["negotiated_price_30day"])
            name, ing, ndc = r["drug_name"].upper(), r["generic_key"].replace("/", "; "), f"{i:05d}-0001-01"
            hcpcs = "J0000" if r["cost_scope"] == "Part B and D" and i % 4 == 0 else ""
            leaves = name.startswith("XARELTO")
            w.writerow([y, name, ing, ndc[:10], ndc, "", hcpcs, f"1/1/{y}", f"12/31/{y}", f"${p:,.2f}", "", "", "", "", "",
                        "11/23/2026", "Deselect" if leaves else "End Date", "sample"])
            if not leaves:
                w.writerow([y, name, ing, ndc[:10], ndc, "", hcpcs, f"1/1/{y + 1}", "", f"${p * 1.027:,.2f}", "", "", "", "", "",
                            "11/23/2026", "Inflation", "sample"])
        w.writerow([2028, "XOLAIR", "OMALIZUMAB", "", "", "", "J2357", "", "", "", "", "", "", "", "",
                    "11/23/2026", "Deselection Determination", "sample"])


if __name__ == "__main__":
    root = Path(sys.argv[1]).resolve()
    if "--env" in sys.argv:
        urls = ",".join(f"{p.stem.split('_')[1]}={p}" for p in sorted(root.glob("nadac_*.csv")))
        print(f"export CMS_API={root}/cms DATAGOV_SEARCH={root}/datagov.json NADAC_URLS={urls} "
              f"OPENFDA_SHORTAGES={root}/shortages.json CMS_MFP_FILE={root}/negotiated.csv CMS_CATALOG={root}/data.json SAMPLE_DATA=1")
        sys.exit()
    today = date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else date.today()
    (root / "cms" / SPEND_ID).mkdir(parents=True, exist_ok=True)
    (root / "cms" / SPEND_ID / "data").write_text(json.dumps(spending_rows()))
    (root / "cms" / GEO_ID).mkdir(parents=True, exist_ok=True)
    (root / "cms" / GEO_ID / "data").write_text(json.dumps(geo_rows()))
    (root / "datagov.json").write_text(json.dumps({"result": {"results": [{"title": "Medicare Part D Prescribers - by Geography and Drug",
        "resources": [{"name": "Medicare Part D Prescribers - by Geography and Drug : 2023-12-31",
                       "url": f"https://data.cms.gov/data-api/v1/dataset/{GEO_ID}/data"}]}]}}))
    (root / "data.json").write_text(json.dumps({"dataset": [{"title": "Medicare Part D Prescribers - by Geography and Drug",
        "distribution": [{"title": "Medicare Part D Prescribers - by Geography and Drug : 2023-12-31",
                          "accessURL": f"https://data.cms.gov/data-api/v1/dataset/{GEO_ID}/data"}]}]}))
    nadac_files(root, today)
    (root / "shortages.json").write_text(json.dumps(shortages()))
    negotiated_csv(root / "negotiated.csv")
    print(f"sample data written to {root}")
