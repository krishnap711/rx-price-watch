select
    -- FDA's listing name ("Travoprost Ophthalmic Solution") is the clean one; the openFDA
    -- name often carries strengths and schedule codes, so it is only a second try.
    {{ ingredient_key('generic_name') }}                                       as generic_key,
    {{ ingredient_key("nullif(openfda_generic_name, '')") }}                   as openfda_key,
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
