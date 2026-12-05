select
    coalesce(nullif(openfda_generic_name, ''), generic_name)                   as name_for_matching,
    {{ ingredient_key("coalesce(nullif(openfda_generic_name, ''), generic_name)") }} as generic_key,
    generic_name,
    company_name,
    status,
    availability,
    dosage_form,
    presentation,
    therapeutic_category,
    shortage_reason,
    initial_posting_date,
    update_date,
    discontinued_date
from {{ source('raw', 'shortages') }}
where generic_name is not null
