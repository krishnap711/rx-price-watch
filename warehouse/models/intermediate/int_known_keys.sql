-- Every medicine name Medicare knows (plus the negotiated-price list), with its loose key.
select distinct generic_key, {{ short_key('generic_key') }} as short_key
from (
    select generic_key from {{ ref('stg_partd_spending') }}
    union select generic_key from {{ ref('stg_partd_state') }}
    union select generic_key from {{ ref('negotiated_drugs') }}
)
