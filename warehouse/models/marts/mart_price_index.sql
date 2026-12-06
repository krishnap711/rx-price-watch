-- Monthly pharmacy price index for generic and for brand products (base = 100 in the first month).
-- Chained Jevons index: each month, the geometric mean of price changes of products priced in
-- both that month and the month before. Changes beyond 5x either way are treated as data errors.
with rel as (
    select classification, month,
           price / lag(price) over (partition by product_id order by month) as r,
           datediff('month', lag(month) over (partition by product_id order by month), month) as gap
    from {{ ref('int_nadac_monthly') }}
    where classification in ('B', 'G')
),
m as (
    select classification, month, exp(avg(ln(r))) as monthly_change, count(*) as products
    from rel where gap = 1 and r between 0.2 and 5
    group by 1, 2
),
chained as (
    select classification, month, products, monthly_change,
           100 * exp(sum(ln(monthly_change)) over (partition by classification order by month)) as index_value
    from m
)
-- the month before the first comparison is the base (= 100)
select classification, (min(month) - interval 1 month)::date as month, null::bigint as products,
       null::double as monthly_change, 100.0 as index_value
from chained group by 1
union all
select * from chained
order by 1, 2
