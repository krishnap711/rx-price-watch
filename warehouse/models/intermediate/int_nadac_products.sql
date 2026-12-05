-- One row per NADAC drug product, resolved to a medicine (generic_key) and how it was matched.
with products as (
    select description, product_key, pricing_unit,
           arg_max(classification, as_of_date) as classification,
           bool_or(is_otc)                       as is_otc,
           max(as_of_date)                       as last_seen
    from {{ ref('stg_nadac_weekly') }}
    group by all
)
select
    p.*,
    coalesce(b.generic_key, k.generic_key, s.generic_key, p.product_key) as generic_key,
    case when b.generic_key is not null then 'brand name'
         when k.generic_key is not null then 'medicine name'
         when s.generic_key is not null then 'shortened name'
         else 'unmatched' end                                            as match_method
from products p
left join {{ ref('int_brand_map') }} b on b.brand_key = p.product_key
left join {{ ref('int_known_keys') }} k on k.generic_key = p.product_key
left join (select short_key, min(generic_key) as generic_key from {{ ref('int_known_keys') }} group by 1) s
       on s.short_key = {{ short_key('p.product_key') }}
