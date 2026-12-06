"""Turn the warehouse into the JSON files the website reads. Every sentence that states a
number is written here from the data itself, so it stays true as the data refreshes."""
from __future__ import annotations

import json
import math
import os
import string
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "drugs").mkdir(exist_ok=True)
con = duckdb.connect(os.environ.get("DUCKDB_PATH", str(ROOT / "warehouse" / "rx.duckdb")), read_only=True)
q = lambda sql: con.execute(sql).df()  # noqa: E731
SPIKE_PCT = 50


def clean(o):
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating, float)):
        return None if (o is None or math.isnan(o) or math.isinf(o)) else round(float(o), 6)
    if isinstance(o, (pd.Timestamp,)):
        return o.date().isoformat() if not pd.isna(o) else None
    if o is pd.NA or o is pd.NaT:
        return None
    if hasattr(o, "isoformat"):
        return o.isoformat()
    if isinstance(o, np.bool_):
        return bool(o)
    return o


def save(name: str, obj) -> None:
    path = OUT / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clean(obj), separators=(",", ":")))


def records(df: pd.DataFrame) -> list[dict]:
    return [clean(r) for r in df.to_dict("records")]


def money(x: float) -> str:
    a = abs(x)
    if a >= 1e9:
        return f"${x / 1e9:,.1f} billion"
    if a >= 1e6:
        return f"${x / 1e6:,.0f} million"
    return f"${x:,.0f}"


# ------------------------------------------------------------------ overview
def overview() -> dict:
    o = q("""
        select (select max(as_of_date) from staging.stg_nadac_weekly)                as nadac_as_of,
               (select min(as_of_date) from staging.stg_nadac_weekly)                as nadac_from,
               (select count(*) from intermediate.int_nadac_products
                 where last_seen = (select max(as_of_date) from staging.stg_nadac_weekly)) as nadac_products_now,
               (select count(*) from marts.dim_drug where in_directory)              as medicines,
               (select min(year) from marts.fct_partd_drug_year)                      as medicare_from,
               (select max(year) from marts.fct_partd_drug_year)                      as medicare_to,
               (select count(*) from marts.mart_shortages where status = 'Current')   as shortages_now,
               (select count(*) from marts.mart_negotiated where first_price is not null) as negotiated_drugs,
               (select max(year) from marts.mart_state_drugs)                         as state_year,
               (select max(last_updated) from marts.mart_shortages)                   as shortages_updated
    """).iloc[0].to_dict()
    y = q("select * from marts.mart_spending_by_year order by year")
    last = y.iloc[-1]
    o |= {"medicare_spending_latest": last.spending, "medicare_claims_latest": last.claims,
          "is_sample_data": os.environ.get("SAMPLE_DATA") == "1",
          "built_at": pd.Timestamp.now(tz="America/New_York").isoformat(timespec="minutes")}
    save("overview", o)
    return o


# ------------------------------------------------------------------ spending
def spending() -> dict:
    y = q("select * from marts.mart_spending_by_year order by year")
    d = q("select s.*, dd.display_name, dd.brand_names from marts.mart_spending_drivers s join marts.dim_drug dd using (generic_key)")
    both = d[d.presence == "both years"]
    new = d[d.presence.str.startswith("new")]
    gone = d[d.presence.str.startswith("gone")]
    total_change = d.spending_change.sum()
    first, last = y.iloc[0], y.iloc[-1]
    res = {
        "by_year": records(y),
        "y0": int(first.year), "y1": int(last.year),
        "total_change": total_change,
        "price_effect": both.price_effect.sum(), "volume_effect": both.volume_effect.sum(),
        "new_drugs_effect": new.spending_change.sum(), "gone_drugs_effect": gone.spending_change.sum(),
        "new_drugs": len(new),
        "glp1_share_first": 100 * (first.glp1_spending or 0) / first.spending,
        "glp1_share_last": 100 * (last.glp1_spending or 0) / last.spending,
        "glp1_share_of_growth": 100 * ((last.glp1_spending or 0) - (first.glp1_spending or 0)) / max(total_change, 1),
        "generic_claims_share": 100 * last.generic_claims / (last.generic_claims + last.brand_claims),
        "generic_spending_share": 100 * last.generic_spending / (last.generic_spending + last.brand_spending),
        "top_drivers": records(d.sort_values("spending_change", ascending=False).head(15)[
            ["generic_key", "display_name", "brand_names", "s0", "s1", "spending_change", "price_effect", "volume_effect",
             "unit_price_change_pct", "volume_change_pct", "presence"]]),
    }
    top = d.sort_values("spending_change", ascending=False)
    res["top10_share_of_growth"] = 100 * top.head(10).spending_change.sum() / max(total_change, 1)
    save("spending", res)
    return res


# ------------------------------------------------------------------ brand vs generic
def generics() -> dict:
    gap = q("""select g.*, d.display_name from marts.mart_brand_generic_gap g join marts.dim_drug d using (generic_key)
               where g.price_ratio is not null order by g.price_ratio desc""")
    sav = q("""select s.*, d.display_name, d.brand_names from marts.mart_generic_savings s join marts.dim_drug d using (generic_key)
               order by savings_if_generic desc""")
    res = {
        "gap_products": len(gap),
        "gap_median_ratio": float(gap.price_ratio.median()) if len(gap) else None,
        "gap_top": records(gap.head(25)[["description", "display_name", "generic_key", "pricing_unit", "brand_price", "generic_price", "price_ratio"]]),
        "savings_year": int(sav.year.iloc[0]) if len(sav) else None,
        "savings_total": float(sav.savings_if_generic.sum()),
        "brand_spending_with_generic": float(sav.brand_spending.sum()),
        "savings_top": records(sav.head(15)[["generic_key", "display_name", "brand_names", "brand_spending", "savings_if_generic",
                                             "brand_price_per_unit", "generic_price_per_unit"]]),
    }
    save("generics", res)
    return res


# ------------------------------------------------------------------ pharmacy prices
def prices() -> dict:
    idx = q("select classification, month, index_value, products from marts.mart_price_index order by month")
    mv = q("""select m.*, d.display_name from marts.mart_price_moves m left join marts.dim_drug d using (generic_key)""")
    ok = mv[(mv.price >= 0.05) & mv.pct_52w.notna()]
    res = {
        "index": records(idx),
        "index_change": {k: float(g.index_value.iloc[-1] - 100) for k, g in idx.groupby("classification")},
        # the last 12 months, which recent survey changes affect far less than the full span
        "index_change_12m": {k: float(100 * (g.index_value.iloc[-1] / g.index_value.iloc[-13] - 1))
                             for k, g in idx.groupby("classification") if len(g) > 12},
        "index_from": idx.month.min(), "index_to": idx.month.max(),
        "as_of": mv.as_of_date.max(),
        "products_priced": len(mv),
        "share_up_52w": 100 * float((ok.pct_52w > 1).mean()) if len(ok) else None,
        "share_down_52w": 100 * float((ok.pct_52w < -1).mean()) if len(ok) else None,
        "median_change_52w": float(ok.pct_52w.median()) if len(ok) else None,
        "spike_pct": SPIKE_PCT,
        "spikes": records(mv[mv.is_spike].sort_values("pct_13w", ascending=False).head(30)[
            ["description", "display_name", "generic_key", "classification", "is_otc", "pricing_unit", "price", "price_13w", "pct_13w", "pct_52w"]]),
        "spike_count": int(mv.is_spike.sum()),
        "biggest_up_52w": records(ok.sort_values("pct_52w", ascending=False).head(15)[
            ["description", "display_name", "generic_key", "classification", "is_otc", "pricing_unit", "price", "price_52w", "pct_52w"]]),
        "biggest_down_52w": records(ok.sort_values("pct_52w").head(15)[
            ["description", "display_name", "generic_key", "classification", "is_otc", "pricing_unit", "price", "price_52w", "pct_52w"]]),
    }
    save("prices", res)
    return res


# ------------------------------------------------------------------ shortages + event study
def shortages() -> dict:
    sh = q("select * from marts.mart_shortages order by first_posted")
    asof = q("select max(as_of_date) d from staging.stg_nadac_weekly").d.iloc[0]
    sh["weeks_in_shortage"] = ((pd.Timestamp(asof) - pd.to_datetime(sh.first_posted)).dt.days / 7).round()
    # Event study: do generic prices move around the week a shortage is first posted?
    # For each shortage medicine: median price change of its generic products from 13 weeks
    # before posting to 13 weeks after, minus the same change for all other generic products
    # over the same dates (so general price drift is removed).
    w = q("""select w.as_of_date, w.product_id, w.nadac_per_unit as p, p.generic_key
             from staging.stg_nadac_weekly w join intermediate.int_nadac_products p using (product_id)
             where w.classification = 'G'""")
    w["as_of_date"] = pd.to_datetime(w.as_of_date)
    piv = w.pivot_table(index="as_of_date", columns="product_id", values="p", aggfunc="median").sort_index()
    key_of = w.drop_duplicates("product_id").set_index("product_id").generic_key
    allsh = q("""select matched_key as generic_key, min(initial_posting_date) as posted
                 from intermediate.int_shortages_matched group by 1""")
    events = []
    dates = piv.index
    for _, r in allsh.iterrows():
        if pd.isna(r.posted):
            continue
        t = pd.Timestamp(r.posted)
        before, after = t - pd.to_timedelta(91, unit="D"), t + pd.to_timedelta(91, unit="D")
        if before < dates.min() or after > dates.max():
            continue
        i0, i1 = dates.searchsorted(before), dates.searchsorted(after)
        if i1 >= len(dates):
            continue
        ch = np.log(piv.iloc[i1] / piv.iloc[i0]).replace([np.inf, -np.inf], np.nan).dropna()
        mine = ch[ch.index.map(key_of) == r.generic_key]
        rest = ch[ch.index.map(key_of) != r.generic_key]
        if len(mine) and len(rest):
            events.append({"generic_key": r.generic_key, "posted": t.date(),
                           "excess_pct": 100 * (math.exp(mine.median() - rest.median()) - 1)})
    ev = pd.DataFrame(events)
    study = {"events": len(ev)}
    if len(ev) >= 5:
        rng = np.random.default_rng(0)
        vals = ev.excess_pct.to_numpy()
        boots = [np.median(rng.choice(vals, len(vals))) for _ in range(2000)]
        study |= {"median_excess_pct": float(np.median(vals)), "ci": [float(np.percentile(boots, 2.5)), float(np.percentile(boots, 97.5))],
                  "share_rose_more": 100 * float((vals > 0).mean())}
    res = {"current": records(sh[sh.status == "Current"]), "to_be_discontinued": records(sh[sh.status != "Current"]),
           "count_current": int((sh.status == "Current").sum()), "count_discontinue": int((sh.status != "Current").sum()),
           "median_weeks_current": float(sh[sh.status == "Current"].weeks_in_shortage.median()) if (sh.status == "Current").any() else None,
           "event_study": study, "event_window_weeks": 13,
           "events": records(ev.merge(q("select generic_key, display_name from marts.dim_drug"), on="generic_key", how="left")) if len(ev) else []}
    save("shortages", res)
    return res


# ------------------------------------------------------------------ negotiated prices
def negotiated() -> dict:
    n = q("""select * exclude (drug_name, first_brand, ingredient, source_url, company)
             from marts.mart_negotiated order by price_year, gross_cost desc nulls last, display_name""")
    res = {"drugs": records(n), "by_year": {}, "cms_as_of": n.cms_as_of.max() if len(n) else None,
           "built_on": pd.Timestamp.now().date().isoformat()}
    for y, g in n.groupby("price_year"):
        p = g[g.first_price.notna()]
        known = p[p.gross_cost.notna()]
        res["by_year"][str(int(y))] = {
            "drugs": len(p), "part_b": int(p.is_part_b.sum()),
            "not_negotiated": int((g.status == "not negotiated").sum()),
            "left_program": int((p.end_reason == "left the program").sum()),
            "renegotiated": int((p.end_reason == "renegotiated").sum()),
            "starts_on": p.starts_on.min() if len(p) else None,
            # Medicare's cost as CMS's fact sheet gives it, only when it covers every drug that year
            "gross_cost": float(known.gross_cost.sum()) if len(known) == len(p) and len(p) else None,
            "cost_year": int(known.cost_year.iloc[0]) if len(known) else None,
            "cost_scope": known.cost_scope.iloc[0] if len(known) else None,
            "median_discount": float(p.discount_pct.median()) if p.discount_pct.notna().any() else None,
        }
    save("negotiated", res)
    return res


# ------------------------------------------------------------------ states
def states() -> dict:
    s = q("""select s.*, d.display_name, d.brand_names from marts.mart_state_drugs s left join marts.dim_drug d using (generic_key)""")
    res = {"year": int(s.year.max()) if len(s) else None, "geos": {}}
    glp = {"SEMAGLUTIDE", "TIRZEPATIDE", "DULAGLUTIDE", "LIRAGLUTIDE", "EXENATIDE", "LIXISENATIDE"}
    is_glp = lambda k: bool(glp & set(str(k).split("/")))  # noqa: E731  alone or in an insulin combination
    for geo, g in s.groupby("geo"):
        tot = g.drug_cost.sum()
        res["geos"][geo] = {
            "total_cost": tot, "beneficiary_claims": float(g.claims.sum()),
            "glp1_share": 100 * g[g.generic_key.map(is_glp)].drug_cost.sum() / tot if tot else None,
            "top": records(g.sort_values("drug_cost", ascending=False).head(15)[
                ["generic_key", "display_name", "brand_names", "drug_cost", "claims", "beneficiaries", "cost_per_beneficiary", "share_of_geo_spending"]]),
        }
    save("states", res)
    return res


# ------------------------------------------------------------------ drug lookup files
def sig(x: float, digits: int = 4) -> float:
    return float(f"{x:.{digits}g}") if x else 0.0


def compact(series) -> dict | None:
    """Monthly prices as a start month plus values (4 significant digits) to keep files small."""
    if series is None or series.empty:
        return None
    months = pd.to_datetime(series.month)
    full = pd.Series(series.price.to_numpy(), index=months).resample("MS").last().ffill()
    return {"m0": full.index[0].strftime("%Y-%m"), "v": [sig(v) for v in full.to_numpy()]}


def lookup() -> None:
    d = q("select * from marts.dim_drug where in_directory")
    yrs = q("select generic_key, year, spending, claims, beneficiaries from marts.fct_partd_drug_year order by year")
    mv = q("select * from marts.mart_price_moves")
    mon = q("select product_id, month, price from intermediate.int_nadac_monthly order by month")
    gap = q("select product_id, generic_price, price_ratio from marts.mart_brand_generic_gap")
    sh = q("select * from marts.mart_shortages")
    ng = q("select * from marts.mart_negotiated")
    st = q("select geo, generic_key, drug_cost, beneficiaries, cost_per_beneficiary, rank_in_geo from marts.mart_state_drugs")
    yrs_by = {k: g for k, g in yrs.groupby("generic_key")}
    mon_by = {k: g for k, g in mon.groupby("product_id")}
    gap_by = gap.set_index("product_id").to_dict("index")
    mv_by = {k: g for k, g in mv.groupby("generic_key")}
    st_by = {k: g for k, g in st.groupby("generic_key")}
    sh_by = sh.set_index("generic_key").to_dict("index")
    ng_by = {k: records(g.sort_values("price_year")) for k, g in ng[ng.medicare_key.notna()].groupby("medicare_key")}

    def shard(name: str) -> str:
        c = name[:1].lower()
        return c if c in string.ascii_lowercase else "0"

    index, shards = [], {}
    for r in d.itertuples():
        k = r.generic_key
        prods = []
        for p in (mv_by.get(k, pd.DataFrame()).itertuples() if k in mv_by else []):
            series = mon_by.get(p.product_id)
            g = gap_by.get(p.product_id, {})
            prods.append({"d": p.description, "u": p.pricing_unit, "c": p.classification, "otc": bool(p.is_otc),
                          "p": p.price, "p52": p.pct_52w, "p13": p.pct_13w, "spike": bool(p.is_spike),
                          "gp": g.get("generic_price"), "gr": g.get("price_ratio"),
                          "s": compact(series)})
        prods.sort(key=lambda x: (x["c"] != "G", x["d"]))
        y = yrs_by.get(k)
        item = {
            "k": k, "n": r.display_name, "b": r.brand_names,
            "medicare": records(y[["year", "spending", "claims", "beneficiaries"]]) if y is not None else [],
            "products": prods[:40], "more_products": max(0, len(prods) - 40),
            "shortage": clean(sh_by.get(k)), "negotiated": ng_by.get(k, []),
            "states": records(st_by[k]) if k in st_by else [],
        }
        sk = shard(r.display_name)
        shards.setdefault(sk, {})[k] = item
        index.append({"k": k, "n": r.display_name, "b": r.brand_names, "f": sk,
                      "sp": r.medicare_spending, "np": int(r.nadac_products_current), "sh": r.shortage_status, "ng": r.negotiated_from_year,
                      "g": bool(r.has_generic_product)})
    for sk, items in shards.items():
        save(f"drugs/{sk}", items)
    index.sort(key=lambda x: -(x["sp"] or 0))
    save("drugs/index", index)


# ------------------------------------------------------------------ hero animation
def hero_lines(n: int = 450) -> None:
    """Price paths of a random sample of products with a full history, each divided by its
    first price, for the animated background of the page header."""
    m = q("select product_id, month, price from intermediate.int_nadac_monthly order by month")
    if m.empty:
        save("hero_lines", {"months": [], "lines": []}); return
    months = sorted(m.month.unique())
    piv = m.pivot_table(index="product_id", columns="month", values="price")
    full = piv.dropna(thresh=int(len(months) * 0.9))
    full = full.T.ffill().bfill().T
    pick = full.sample(min(n, len(full)), random_state=1) if len(full) else full
    rel = pick.div(pick.iloc[:, 0], axis=0).clip(0.2, 5)
    save("hero_lines", {"months": [pd.Timestamp(x).strftime("%Y-%m") for x in rel.columns],
                        "lines": [[round(float(v), 3) for v in row] for row in rel.to_numpy()],
                        "share_up": 100 * float((rel.iloc[:, -1] > 1.01).mean()) if len(rel) else None})


# ------------------------------------------------------------------ quality
def quality() -> None:
    save("quality", records(q("select * from marts.mart_data_quality order by source, n desc")))


# ------------------------------------------------------------------ findings (all text derived from data)
def findings(o, sp, ge, pr, sh, ng, st) -> None:
    f = []
    f.append(f"Medicare Part D spent {money(sp['by_year'][-1]['spending'])} on prescription drugs in {sp['y1']}, "
             f"{'up' if sp['total_change'] >= 0 else 'down'} {money(abs(sp['total_change']))} since {sp['y0']}.")
    pe, ve, ne = sp["price_effect"], sp["volume_effect"], sp["new_drugs_effect"]
    parts = sorted([("more prescriptions of existing drugs" if ve >= 0 else "fewer prescriptions of existing drugs", ve), ("higher prices per unit" if pe >= 0 else "lower prices per unit", pe),
                    ("drugs that were new to the list", ne)], key=lambda t: -abs(t[1]))
    f.append(f"Biggest driver of that change: {parts[0][0]} ({money(abs(parts[0][1]))}), then {parts[1][0]} ({money(abs(parts[1][1]))}).")
    if sp["glp1_share_last"] > 0:
        f.append(f"GLP-1 drugs (Ozempic, Mounjaro and similar) went from {sp['glp1_share_first']:.1f}% to {sp['glp1_share_last']:.1f}% "
                 f"of Part D spending between {sp['y0']} and {sp['y1']}.")
    gc, gs = sp["generic_claims_share"], sp["generic_spending_share"]
    f.append(f"Generics filled {gc:.0f}% of prescriptions in {sp['y1']} and took "
             f"{'only ' if gs < gc else ''}{gs:.0f}% of the spending.")
    if ge["gap_products"]:
        f.append(f"For the {ge['gap_products']:,} brand products with a generic equivalent, pharmacies pay a median "
                 f"{ge['gap_median_ratio']:.1f}× the generic's price for the brand.")
    if pr["median_change_52w"] is not None:
        f.append(f"Over the past year, {pr['share_up_52w']:.0f}% of pharmacy drug products got more expensive and "
                 f"{pr['share_down_52w']:.0f}% got cheaper (median change {pr['median_change_52w']:+.1f}%).")
    if pr["spike_count"]:
        f.append(f"{pr['spike_count']} {'product' if pr['spike_count'] == 1 else 'products'} jumped {pr['spike_pct']}% or more in pharmacy cost in the last 13 weeks.")
    else:
        f.append(f"No product jumped {pr['spike_pct']}% or more in pharmacy cost in the last 13 weeks.")
    n = sh["count_current"]
    f.append(f"{n} {'medicine is' if n == 1 else 'medicines are'} in an FDA-listed shortage right now.")
    es = sh["event_study"]
    if es.get("median_excess_pct") is not None:
        lo, hi = es["ci"]
        sig = lo > 0 or hi < 0
        f.append(f"Across {es['events']} shortages, generic prices moved a median {es['median_excess_pct']:+.1f}% versus other generics "
                 f"in the {sh['event_window_weeks']} weeks either side of the shortage being posted "
                 f"(95% interval {lo:+.1f}% to {hi:+.1f}%{'' if sig else ', so no clear effect'}).")
    for i, (y, b) in enumerate(ng["by_year"].items()):
        if not b["drugs"]:
            continue
        line = (f"From {y}, Medicare has negotiated prices for {b['drugs']} {'more ' if i else ''}"
                f"{'drug' if b['drugs'] == 1 else 'drugs'}")
        if b["gross_cost"]:
            line += f" that cost Medicare {money(b['gross_cost'])} in {b['cost_year']}"
        if b["median_discount"] is not None:
            line += f", at a median {b['median_discount']:.0f}% below list price"
        line += "."
        if b["left_program"]:
            line += (f" {b['left_program']} of them {'leaves' if b['left_program'] == 1 else 'leave'} the program early, "
                     "usually because a generic or biosimilar arrives.")
        f.append(line)
    save("findings", {"findings": f})
    print("\n".join("• " + x for x in f))


if __name__ == "__main__":
    o = overview()
    sp = spending()
    ge = generics()
    pr = prices()
    sh = shortages()
    ng = negotiated()
    st = states()
    lookup()
    hero_lines()
    quality()
    findings(o, sp, ge, pr, sh, ng, st)
