-- Monthly pharmacy price index for generic and for brand products (base = 100 in the first month).
-- Chained Jevons index: each month, the geometric mean of price changes of products priced in
-- both that month and the month before. Changes beyond 5x either way are treated as data errors.
with rel as (
    select classification, month,
           price / lag(price) over (partition by description, pricing_unit order by month) as r,
           datediff('month', lag(month) over (partition by description, pricing_unit order by month), month) as gap
    from {{ ref('int_nadac_monthly') }}
    where classification in ('B', 'G')
),
m as (
    select classification, month, exp(avg(ln(r))) as monthly_change, count(*) as products
    from rel where gap = 1 and r between 0.2 and 5
    group by 1, 2
)
select classification, month, products, monthly_change,
       100 * exp(sum(ln(monthly_change)) over (partition by classification order by month)) as index_value
from m
order by 1, 2
