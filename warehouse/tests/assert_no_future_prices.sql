-- A weekly price file cannot be dated in the future.
select * from {{ ref('stg_nadac_weekly') }} where as_of_date > current_date + 1
