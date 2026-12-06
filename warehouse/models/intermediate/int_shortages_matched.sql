-- Each shortage row resolved to a medicine: first by FDA's listing name, then by the
-- openFDA name, each tried as an exact name, a shortened name and a brand name.
with known_short as (
    select short_key, min(generic_key) as generic_key from {{ ref('int_known_keys') }} group by 1
),
tries as (
    select sh.*,
        coalesce(k1.generic_key, s1.generic_key, b1.generic_key,
                 k2.generic_key, s2.generic_key, b2.generic_key) as found_key
    from {{ ref('stg_shortages') }} sh
    left join {{ ref('int_known_keys') }} k1 on k1.generic_key = sh.generic_key
    left join known_short s1 on s1.short_key = {{ short_key('sh.generic_key') }}
    left join {{ ref('int_brand_map') }} b1 on b1.brand_key = sh.generic_key
    left join {{ ref('int_known_keys') }} k2 on k2.generic_key = sh.openfda_key
    left join known_short s2 on s2.short_key = {{ short_key('sh.openfda_key') }}
    left join {{ ref('int_brand_map') }} b2 on b2.brand_key = sh.openfda_key
)
select * exclude (found_key),
       coalesce(found_key, generic_key) as matched_key,
       found_key is not null            as is_matched
from tries
