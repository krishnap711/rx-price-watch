-- How well the three sources were matched to each other.
select 'NADAC products' as source, match_method as outcome, count(*) as n from {{ ref('int_nadac_products') }} group by all
union all
select 'FDA shortage records', case when is_matched then 'matched to Medicare' else 'shortage only' end, count(*)
from {{ ref('int_shortages_matched') }} group by all
union all
select 'Medicare drug-years', case when is_outlier then 'CMS outlier flag' else 'normal' end, count(*)
from {{ ref('stg_partd_spending') }} group by all
