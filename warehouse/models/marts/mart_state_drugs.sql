-- NJ, NY and the whole US: what Medicare Part D spends per medicine in the newest state file.
with t as (
    select geo, year, generic_key,
           arg_max(generic_name, drug_cost) as generic_name,
           sum(drug_cost) as drug_cost, sum(claims) as claims, sum(beneficiaries) as beneficiaries
    from {{ ref('stg_partd_state') }}
    group by all
)
select *,
       drug_cost / nullif(beneficiaries, 0)                                    as cost_per_beneficiary,
       100 * drug_cost / sum(drug_cost) over (partition by geo)                as share_of_geo_spending,
       row_number() over (partition by geo order by drug_cost desc)            as rank_in_geo
from t
