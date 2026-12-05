select
    sh.*,
    coalesce(k.generic_key, s.generic_key, b.generic_key, sh.generic_key) as matched_key,
    k.generic_key is not null or s.generic_key is not null or b.generic_key is not null as is_matched
from {{ ref('stg_shortages') }} sh
left join {{ ref('int_known_keys') }} k on k.generic_key = sh.generic_key
left join (select short_key, min(generic_key) as generic_key from {{ ref('int_known_keys') }} group by 1) s
       on s.short_key = {{ short_key('sh.generic_key') }}
left join {{ ref('int_brand_map') }} b on b.brand_key = sh.generic_key
