-- The Medicare negotiated ("maximum fair") prices, next to Medicare's own spending data.
select
    n.*,
    coalesce(k.generic_key, s.generic_key)            as medicare_key,
    f.year                                            as medicare_year,
    f.spending                                        as medicare_spending_latest,
    f.beneficiaries                                   as medicare_beneficiaries_latest
from {{ ref('negotiated_drugs') }} n
-- matched against Medicare's own names only (Medicare truncates long combination names)
left join (select distinct generic_key from {{ ref('stg_partd_spending') }}) k on k.generic_key = n.generic_key
left join (select {{ short_key('generic_key') }} as short_key, min(generic_key) as generic_key
           from (select distinct generic_key from {{ ref('stg_partd_spending') }}) group by 1) s
       on s.short_key = {{ short_key('n.generic_key') }}
left join {{ ref('fct_partd_drug_year') }} f
       on f.generic_key = coalesce(k.generic_key, s.generic_key)
      and f.year = (select max(year) from {{ ref('fct_partd_drug_year') }})
