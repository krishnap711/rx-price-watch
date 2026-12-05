{% test unique_combination(model, columns) %}
select {{ columns | join(', ') }}, count(*) as n
from {{ model }}
group by {{ columns | join(', ') }}
having count(*) > 1
{% endtest %}

{% test min_value(model, column_name, threshold) %}
select * from {{ model }} where {{ column_name }} < {{ threshold }}
{% endtest %}

{% test dbt_utils_free_positive_or_null(model, column_name) %}
select * from {{ model }} where {{ column_name }} is not null and {{ column_name }} <= 0
{% endtest %}

{# Fails when fewer than `min_pct` percent of rows satisfy `condition` (used for match rates). #}
{% test share_at_least(model, condition, min_pct) %}
select round(100.0 * avg(case when {{ condition }} then 1 else 0 end), 1) as pct
from {{ model }}
having 100.0 * avg(case when {{ condition }} then 1 else 0 end) < {{ min_pct }}
{% endtest %}

{% test not_empty(model) %}
select 1 from (select count(*) as n from {{ model }}) where n = 0
{% endtest %}
