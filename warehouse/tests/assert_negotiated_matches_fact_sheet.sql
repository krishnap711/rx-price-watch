-- The price in CMS's data file when a drug's negotiated price starts must equal the price CMS
-- announced in its fact sheet (the seed). A mismatch means the file or the seed changed.
select price_year, drug_name, first_price, announced_price
from {{ ref('mart_negotiated') }}
where announced_price is not null and first_price is not null
  and abs(first_price - announced_price) > 0.01
