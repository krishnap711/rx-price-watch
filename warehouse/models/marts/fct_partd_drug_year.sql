-- Medicare Part D per medicine per year (brand and generic versions added together).
select
    generic_key,
    year,
    sum(total_spending)                                         as spending,
    sum(total_units)                                            as units,
    sum(total_claims)                                           as claims,
    sum(total_beneficiaries)                                    as beneficiaries,   -- may double count people using 2 versions
    sum(total_spending) filter (where is_brand)                 as brand_spending,
    sum(total_spending) filter (where not is_brand)             as generic_spending,
    sum(total_units) filter (where is_brand)                    as brand_units,
    sum(total_units) filter (where not is_brand)                as generic_units,
    sum(total_claims) filter (where is_brand)                   as brand_claims,
    sum(total_claims) filter (where not is_brand)               as generic_claims,
    count(*) filter (where is_brand)                            as brand_versions,
    bool_or(is_outlier)                                         as has_outlier_flag
from {{ ref('stg_partd_spending') }}
group by 1, 2
