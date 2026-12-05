-- Each product's latest price against 4, 13 and 52 weeks earlier.
with w as (
    select w.*, p.generic_key
    from {{ ref('stg_nadac_weekly') }} w
    join {{ ref('int_nadac_products') }} p using (description, product_key, pricing_unit)
),
latest as (select max(as_of_date) as d from w),
cur as (select w.* from w join latest on w.as_of_date = latest.d),
past as (
    select c.description, c.pricing_unit, k.weeks,
           arg_max(w.nadac_per_unit, w.as_of_date) as old_price
    from cur c
    cross join (values (4), (13), (52)) k(weeks)
    join w on w.description = c.description and w.pricing_unit = c.pricing_unit
          and w.as_of_date <= c.as_of_date - to_days(7 * k.weeks)
          and w.as_of_date > c.as_of_date - to_days(7 * k.weeks + 28)
    group by all
),
olds as (
    select c.description, c.pricing_unit,
           max(p.old_price) filter (where p.weeks = 4)  as price_4w,
           max(p.old_price) filter (where p.weeks = 13) as price_13w,
           max(p.old_price) filter (where p.weeks = 52) as price_52w
    from cur c
    left join past p on p.description = c.description and p.pricing_unit = c.pricing_unit
    group by 1, 2
)
select
    c.description, c.generic_key, c.classification, c.pricing_unit, c.is_otc,
    c.as_of_date, c.nadac_per_unit as price,
    o.price_4w, o.price_13w, o.price_52w,
    100 * (c.nadac_per_unit / o.price_4w - 1)  as pct_4w,
    100 * (c.nadac_per_unit / o.price_13w - 1) as pct_13w,
    100 * (c.nadac_per_unit / o.price_52w - 1) as pct_52w,
    coalesce(100 * (c.nadac_per_unit / o.price_13w - 1) >= {{ var('spike_pct') }}
             and c.nadac_per_unit >= {{ var('min_unit_price') }}, false) as is_spike
from cur c
join olds o using (description, pricing_unit)
