-- One row per medicine: names, which sources know it, and its current status.
with keys as (
    select generic_key from {{ ref('stg_partd_spending') }}
    union select generic_key from {{ ref('int_nadac_products') }}
    union select matched_key from {{ ref('int_shortages_matched') }}
    union select generic_key from {{ ref('negotiated_drugs') }}
),
cms_name as (
    select generic_key, arg_max(generic_name, total_spending) as name
    from {{ ref('stg_partd_spending') }} group by 1
),
brands as (
    select generic_key, string_agg(distinct brand_name, '; ' order by brand_name) as brand_names
    from {{ ref('stg_partd_spending') }} where is_brand group by 1
),
latest as (
    select * from {{ ref('fct_partd_drug_year') }}
    where year = (select max(year) from {{ ref('fct_partd_drug_year') }})
),
nadac as (
    select generic_key, count(*) as nadac_products,
           bool_or(classification = 'G') as has_generic_product,
           bool_or(classification = 'B') as has_brand_product,
           max(last_seen) as nadac_last_seen
    from {{ ref('int_nadac_products') }} group by 1
),
short as (
    select matched_key as generic_key,
           case when bool_or(status = 'Current') then 'Current'
                when bool_or(status ilike 'To Be Discontinued%') then 'To be discontinued'
                when bool_or(status = 'Resolved') then 'Resolved' end as shortage_status,
           min(initial_posting_date) filter (where status = 'Current') as shortage_since
    from {{ ref('int_shortages_matched') }} group by 1
)
select
    k.generic_key,
    coalesce(c.name, {{ title_case("replace(k.generic_key, '/', ' / ')") }})  as display_name,
    b.brand_names,
    l.year                                                        as medicare_year,
    l.spending                                                    as medicare_spending,
    l.claims                                                      as medicare_claims,
    l.beneficiaries                                               as medicare_beneficiaries,
    coalesce(n.nadac_products, 0)                                 as nadac_products,
    coalesce(n.has_generic_product, false)                        as has_generic_product,
    coalesce(n.has_brand_product, false)                          as has_brand_product,
    s.shortage_status,
    s.shortage_since,
    ng.price_year                                                 as negotiated_from_year
from keys k
left join cms_name c using (generic_key)
left join brands b using (generic_key)
left join latest l using (generic_key)
left join nadac n using (generic_key)
left join short s using (generic_key)
left join {{ ref('negotiated_drugs') }} ng using (generic_key)
where k.generic_key is not null and k.generic_key <> ''
