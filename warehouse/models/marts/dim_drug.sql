-- One row per medicine: names, which sources know it, and its current status.
with keys as (
    select generic_key from {{ ref('stg_partd_spending') }}
    union select generic_key from {{ ref('int_nadac_products') }}
    union select matched_key from {{ ref('int_shortages_matched') }}
    union select medicare_key from {{ ref('mart_negotiated') }} where first_price is not null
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
nadac_latest as (select max(last_seen) as d from {{ ref('int_nadac_products') }}),
nadac as (
    select generic_key, count(*) as nadac_products,
           count(*) filter (where last_seen = (select d from nadac_latest)) as nadac_products_current,
           -- a readable name for medicines only NADAC knows: the product name up to its strength
           arg_max(regexp_replace(description, '\s+[0-9.]+.*$', ''), last_seen) as nadac_name,
           bool_or(classification = 'G') as has_generic_product,
           bool_or(classification = 'B') as has_brand_product,
           max(last_seen) as nadac_last_seen
    from {{ ref('int_nadac_products') }} group by 1
),
medicare_any as (select distinct generic_key from {{ ref('fct_partd_drug_year') }}),
short as (
    select matched_key as generic_key,
           case when bool_or(status = 'Current') then 'Current'
                when bool_or(status ilike 'To Be Discontinued%') then 'To be discontinued'
                when bool_or(status = 'Resolved') then 'Resolved' end as shortage_status,
           min(initial_posting_date) filter (where status = 'Current') as shortage_since
    from {{ ref('int_shortages_matched') }} group by 1
),
named as (
select
    k.generic_key,
    coalesce(c.name, {{ title_case('n.nadac_name') }}, {{ title_case("replace(k.generic_key, '/', ' / ')") }})  as display_name,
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
    ng.price_year                                                 as negotiated_from_year,
    coalesce(n.nadac_products_current, 0)                         as nadac_products_current,
    m.generic_key is not null                                     as in_medicare
from keys k
left join cms_name c using (generic_key)
left join brands b using (generic_key)
left join latest l using (generic_key)
left join nadac n using (generic_key)
left join short s using (generic_key)
left join (select medicare_key as generic_key, min(price_year) as price_year
           from {{ ref('mart_negotiated') }} where first_price is not null group by 1) ng using (generic_key)
left join medicare_any m using (generic_key)
where k.generic_key is not null and k.generic_key <> ''
),
flagged as (
    select *,
        -- Part D also pays for diabetic and injection supplies; they count in spending totals
        -- but are not medicines, so the medicine directory leaves them out
        regexp_matches(upper(display_name),
            '^SYR-|\b(SYRINGES?|SYRING|SYRGE|NEEDLES?|NEEDL|NDL|LANCETS?|TEST STRIPS?|PADS|GAUZE|BANDAGE|SENSOR|SUPPLIES)\b|^INSULIN PUMP CART') as is_supply
    from named
)
select *,
    -- listed in the directory only when there is something to show for it today
    not is_supply
    and (in_medicare or negotiated_from_year is not null
         or coalesce(shortage_status in ('Current', 'To be discontinued'), false)) as in_directory
from flagged
