select
    case when geo_level = 'National' then 'United States' else geo end as geo,
    year,
    brand_name,
    generic_name,
    {{ ingredient_key('generic_name') }}                as generic_key,
    {{ ingredient_key('brand_name') }} <> {{ ingredient_key('generic_name') }} as is_brand,
    prescribers,
    claims,
    fills_30day,
    drug_cost,
    beneficiaries
from {{ source('raw', 'partd_state') }}
where drug_cost > 0
