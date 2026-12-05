-- Why did spending on each medicine change between the first and last year?
-- Split exactly into a price effect and a volume effect (midpoint decomposition):
--   price effect  = (p1 - p0) * (q0 + q1) / 2      volume effect = (q1 - q0) * (p0 + p1) / 2
-- where p = spending per unit and q = units. The two always add up to the total change.
with bounds as (select min(year) as y0, max(year) as y1 from {{ ref('fct_partd_drug_year') }}),
pairs as (
    select f.generic_key,
           max(f.spending) filter (where f.year = b.y0) as s0, max(f.spending) filter (where f.year = b.y1) as s1,
           max(f.units)    filter (where f.year = b.y0) as q0, max(f.units)    filter (where f.year = b.y1) as q1,
           any_value(b.y0) as y0, any_value(b.y1) as y1
    from {{ ref('fct_partd_drug_year') }} f cross join bounds b
    group by 1
)
select
    generic_key, y0, y1, s0, s1,
    coalesce(s1, 0) - coalesce(s0, 0)                                 as spending_change,
    case when s0 is null then 'new since ' || y0
         when s1 is null then 'gone by ' || y1
         else 'both years' end                                         as presence,
    case when s0 > 0 and s1 > 0 and q0 > 0 and q1 > 0
         then (s1 / q1 - s0 / q0) * (q0 + q1) / 2 end                  as price_effect,
    case when s0 > 0 and s1 > 0 and q0 > 0 and q1 > 0
         then (q1 - q0) * (s0 / q0 + s1 / q1) / 2 end                  as volume_effect,
    case when s0 > 0 and q0 > 0 and s1 > 0 and q1 > 0 then 100 * ((s1 / q1) / (s0 / q0) - 1) end as unit_price_change_pct,
    case when q0 > 0 and q1 > 0 then 100 * (q1 / q0 - 1) end           as volume_change_pct
from pairs
