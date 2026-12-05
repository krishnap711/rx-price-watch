-- Brand name -> medicine. NADAC lists brand products under the brand ("ELIQUIS 5 MG TABLET"),
-- so this is how a brand product finds its ingredient (apixaban).
select brand_key, arg_max(generic_key, spend) as generic_key, arg_max(brand_name, spend) as brand_name
from (
    select brand_key, generic_key, brand_name, sum(total_spending) as spend
    from {{ ref('stg_partd_spending') }} where is_brand group by all
    union all
    select {{ ingredient_key('brand_name') }}, generic_key, brand_name, sum(drug_cost)
    from {{ ref('stg_partd_state') }} where is_brand group by all
)
group by brand_key
