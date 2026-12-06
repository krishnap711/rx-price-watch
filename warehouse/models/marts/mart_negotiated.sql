-- Medicare negotiated prices from CMS's data file, with the context CMS prints only in its fact
-- sheets (list price, Medicare's gross cost, conditions) from the seed, and Medicare's own
-- spending for the same medicine.
with partd as (select distinct generic_key from {{ ref('stg_partd_spending') }}),
seed as (
    select *, upper(trim(split_part(drug_name, ';', 1))) as first_brand
    from {{ ref('negotiated_drugs') }}
),
matched as (
    select
        m.*,
        s.drug_name                                       as seed_name,
        s.conditions, s.company,
        s.negotiated_price_30day                          as announced_price,
        s.list_price_30day, s.list_price_year, s.gross_cost, s.enrollees, s.cost_year, s.cost_scope, s.source_url,
        -- the medicine in Medicare's data: by brand name first, then by ingredient
        coalesce(b.generic_key, k.generic_key, sk.generic_key, s.generic_key) as medicare_key
    from {{ ref('int_mfp_drugs') }} m
    left join seed s on s.first_brand = m.first_brand and s.price_year = m.ipay
    left join {{ ref('int_brand_map') }} b on b.brand_key = {{ ingredient_key('m.first_brand') }}
    left join partd k on k.generic_key = {{ ingredient_key("replace(m.ingredient, ';', '/')") }}
    left join (select {{ short_key('generic_key') }} as short_key, min(generic_key) as generic_key from partd group by 1) sk
           on sk.short_key = {{ short_key(ingredient_key("replace(m.ingredient, ';', '/')")) }}
)
select
    ipay                                                  as price_year,
    -- the name as CMS's fact sheets print it, else CMS's file name in title case
    coalesce(seed_name, regexp_replace(regexp_replace({{ title_case('lower(drug_name)') }},
             '\bXr\b', 'XR', 'g'), '\bEr\b', 'ER', 'g'))  as display_name,
    matched.* exclude (ipay),
    case when list_price_30day > 0 and first_price > 0
         then round(100 * (1 - first_price / list_price_30day)) end            as discount_pct,
    f.year                                                as medicare_year,
    f.spending                                            as medicare_spending_latest,
    f.beneficiaries                                       as medicare_beneficiaries_latest
from matched
left join {{ ref('fct_partd_drug_year') }} f
       on f.generic_key = matched.medicare_key
      and f.year = (select max(year) from {{ ref('fct_partd_drug_year') }})
