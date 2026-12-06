select
    -- one NADAC product = name + unit + OTC flag + rate class (the same name can be listed
    -- as both prescription and OTC, or as both brand and generic, at different prices)
    md5(concat_ws('|', description, pricing_unit, otc, classification)) as product_id,
    as_of_date,
    description,
    {{ ingredient_key('description', cut_at_strength=true) }} as product_key,
    pricing_unit,
    -- NADAC rate class: G = generic, B = brand. B-ANDA (brand name sold under a generic
    -- approval) and B-BIO (brand biologic) are priced as brands, so they roll up to B.
    case when upper(classification) like 'B%' then 'B'
         when upper(classification) like 'G%' then 'G' end as classification,
    classification                      as classification_detail,
    otc = 'Y'                           as is_otc,
    nadac_per_unit,
    generic_nadac_per_unit,             -- for a brand product: the price of its generic equivalent
    ndcs
from {{ source('raw', 'nadac_weekly') }}
where nadac_per_unit > 0
