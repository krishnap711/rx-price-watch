-- CMS negotiated-price rows. A row whose end date falls before its start date was withdrawn
-- before it took effect (the drug left the program first): it is kept, flagged, and never priced.
select
    coalesce(end_date < effective_date, false)  as is_withdrawn,
    ipay,
    drug_name,
    upper(trim(split_part(drug_name, ';', 1)))  as first_brand,
    ingredient,
    ndc11,
    hcpcs,
    mfp_30day,
    effective_date,
    end_date,
    as_of_date,
    update_type,
    remarks
from {{ source('raw', 'mfp') }}
