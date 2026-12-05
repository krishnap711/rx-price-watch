-- Medicines in shortage now (or about to be discontinued), one row per medicine.
select
    s.matched_key                                              as generic_key,
    d.display_name,
    case when bool_or(s.status = 'Current') then 'Current' else 'To be discontinued' end as status,
    min(s.initial_posting_date)                                as first_posted,
    max(s.update_date)                                         as last_updated,
    count(*)                                                   as records,
    count(distinct s.company_name)                             as companies,
    string_agg(distinct s.dosage_form, ', ')                   as dosage_forms,
    string_agg(distinct s.shortage_reason, '; ')               as reasons,
    string_agg(distinct s.therapeutic_category, '; ')          as categories,
    bool_or(s.is_matched)                                      as matched_to_medicare
from {{ ref('int_shortages_matched') }} s
left join {{ ref('dim_drug') }} d on d.generic_key = s.matched_key
where s.status = 'Current' or s.status ilike 'To Be Discontinued%'
group by 1, 2
