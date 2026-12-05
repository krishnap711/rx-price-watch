-- Price effect + volume effect must equal the spending change for every medicine.
select generic_key, spending_change, price_effect + volume_effect as parts
from {{ ref('mart_spending_drivers') }}
where presence = 'both years'
  and abs(spending_change - (price_effect + volume_effect)) > 1 + 1e-6 * abs(spending_change)
