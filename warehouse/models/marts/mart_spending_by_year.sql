-- Total Medicare Part D spending per year, and the GLP-1 drugs (Ozempic, Mounjaro, ...) within it.
select
    year,
    sum(spending)                                                              as spending,
    sum(claims)                                                                as claims,
    sum(spending) filter (where generic_key in {{ var('glp1_keys') }})         as glp1_spending,
    sum(claims)   filter (where generic_key in {{ var('glp1_keys') }})         as glp1_claims,
    sum(brand_spending)                                                        as brand_spending,
    sum(generic_spending)                                                      as generic_spending,
    sum(brand_units)                                                           as brand_units,
    sum(generic_units)                                                         as generic_units,
    sum(brand_claims)                                                          as brand_claims,
    sum(generic_claims)                                                        as generic_claims
from {{ ref('fct_partd_drug_year') }}
group by 1
order by 1
