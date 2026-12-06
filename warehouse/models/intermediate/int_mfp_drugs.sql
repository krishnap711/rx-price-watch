-- One row per negotiated drug and negotiation cycle (IPAY): its price when it starts, today's
-- price, the next scheduled price (prices are adjusted for inflation every January) and,
-- if every package has an end date, when the negotiated price stops.
with priced as (select * from {{ ref('stg_mfp') }} where mfp_30day is not null and not is_withdrawn),
today as (select current_date as d),
drug as (
    select
        m.ipay, m.drug_name, m.first_brand,
        any_value(m.ingredient)                                             as ingredient,
        bool_or(m.hcpcs is not null)                                        as is_part_b,
        bool_or(m.update_type ilike 'renegotiation%')                       as is_renegotiation,
        bool_or(m.update_type ilike 'deselect%')                            as was_deselected,
        max(m.as_of_date)                                                   as cms_as_of
    from {{ ref('stg_mfp') }} m
    group by all
),
prices as (
    select
        p.ipay, p.drug_name,
        min(p.effective_date)                                               as starts_on,
        arg_min(p.mfp_30day, p.effective_date)                              as first_price,
        max(p.mfp_30day) filter (where p.effective_date <= t.d and (p.end_date is null or p.end_date >= t.d)) as price_now,
        arg_min(p.mfp_30day, p.effective_date) filter (where p.effective_date > t.d) as next_price,
        min(p.effective_date) filter (where p.effective_date > t.d)         as next_price_from,
        arg_max(p.mfp_30day, p.effective_date)                              as latest_price,
        max(p.effective_date)                                               as latest_price_from,
        case when bool_and(p.end_date is not null) then max(p.end_date) end as ends_on
    from priced p cross join today t
    group by all
)
select
    d.*,
    p.starts_on, p.first_price, p.price_now, p.next_price, p.next_price_from, p.latest_price, p.latest_price_from, p.ends_on,
    case
        when p.first_price is null                then 'not negotiated'   -- left before a price was set
        when p.ends_on < (select d from today)    then 'ended'
        when p.starts_on > (select d from today)  then 'upcoming'
        else 'in effect'
    end                                                                     as status,
    -- why the price stops: the drug left the program (usually a generic or biosimilar arrived)
    -- or it was renegotiated in a later cycle
    case
        when p.ends_on is null                    then null
        when d.was_deselected                     then 'left the program'
        when exists (select 1 from drug later
                     where later.first_brand = d.first_brand and later.ipay > d.ipay) then 'renegotiated'
    end                                                                     as end_reason
from drug d
left join prices p using (ipay, drug_name)
