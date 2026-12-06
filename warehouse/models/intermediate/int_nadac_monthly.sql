-- Monthly price per product: the last weekly price in each month.
select
    w.product_id,
    w.description,
    p.generic_key,
    p.classification,
    p.is_otc,
    w.pricing_unit,
    date_trunc('month', w.as_of_date)::date as month,
    arg_max(w.nadac_per_unit, w.as_of_date) as price,
    arg_max(w.generic_nadac_per_unit, w.as_of_date) as generic_price
from {{ ref('stg_nadac_weekly') }} w
join {{ ref('int_nadac_products') }} p using (product_id)
group by all
