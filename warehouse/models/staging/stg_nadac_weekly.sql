select
    as_of_date,
    description,
    {{ ingredient_key('description', cut_at_strength=true) }} as product_key,
    pricing_unit,
    classification,                     -- B = brand, G = generic (as NADAC sets rates)
    otc = 'Y'                           as is_otc,
    nadac_per_unit,
    generic_nadac_per_unit,             -- for a brand product: the price of its generic equivalent
    ndcs
from {{ source('raw', 'nadac_weekly') }}
where nadac_per_unit > 0
