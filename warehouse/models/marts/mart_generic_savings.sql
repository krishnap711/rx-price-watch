-- Medicare money spent on brand versions of medicines that also sell as a generic, and what
-- the same units would have cost at the generic's average price (newest year). A rough
-- estimate: it assumes brand and generic units are comparable (same strengths and forms).
with y as (select max(year) as y from {{ ref('stg_partd_spending') }}),
d as (
    select s.generic_key,
           sum(total_spending) filter (where is_brand)     as brand_spending,
           sum(total_units)    filter (where is_brand)     as brand_units,
           sum(total_spending) filter (where not is_brand) as generic_spending,
           sum(total_units)    filter (where not is_brand) as generic_units,
           any_value(y.y)                                   as year
    from {{ ref('stg_partd_spending') }} s join y on s.year = y.y
    group by 1
)
select *,
       brand_spending / brand_units                       as brand_price_per_unit,
       generic_spending / generic_units                   as generic_price_per_unit,
       greatest(brand_spending - brand_units * generic_spending / generic_units, 0) as savings_if_generic
from d
where brand_units > 0 and generic_units > 0 and generic_spending > 0
