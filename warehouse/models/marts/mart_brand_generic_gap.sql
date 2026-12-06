-- Same medicine, two prices: brand products next to the NADAC price of their generic
-- equivalent, in the latest weekly file.
with latest as (select max(as_of_date) as d from {{ ref('stg_nadac_weekly') }})
select
    w.product_id,
    w.description,
    w.is_otc,
    p.generic_key,
    w.pricing_unit,
    w.nadac_per_unit                          as brand_price,
    w.generic_nadac_per_unit                  as generic_price,
    w.nadac_per_unit / w.generic_nadac_per_unit as price_ratio,
    w.as_of_date
from {{ ref('stg_nadac_weekly') }} w
join latest on w.as_of_date = latest.d
join {{ ref('int_nadac_products') }} p using (product_id)
where w.classification = 'B' and w.generic_nadac_per_unit > 0
