-- CMS publishes an "Overall" row per drug (all manufacturers combined) plus one row per
-- manufacturer. Only the Overall rows are kept so nothing is double counted.
select
    brand_name,
    generic_name,
    {{ ingredient_key('generic_name') }}                as generic_key,
    {{ ingredient_key('brand_name') }}                  as brand_key,
    {{ ingredient_key('brand_name') }} <> {{ ingredient_key('generic_name') }} as is_brand,
    year,
    total_spending,
    total_units,
    total_claims,
    total_beneficiaries,
    spend_per_unit,
    coalesce(outlier_flag, 0) = 1                       as is_outlier
from (
    select * replace (trim(rtrim(brand_name, '*')) as brand_name, trim(rtrim(generic_name, '*')) as generic_name)
    from {{ source('raw', 'partd_spending') }}
)
where manufacturer = 'Overall'
  and total_spending > 0
