{#- Medicare lists a generic under its own name, spelled loosely ("Clopidogrel" for
    "Clopidogrel Bisulfate", "Amoxicillin-Clavulanate Potass" for "Amoxicillin/Potassium Clav").
    A product counts as a brand when its name does not start with one of its ingredient words. -#}
{% macro is_brand_name(brand, generic) -%}
not list_contains(string_split_regex(upper({{ generic }}), '[^A-Z0-9]+'),
                  string_split_regex(trim(upper({{ brand }})), '[^A-Z0-9]+')[1])
{%- endmacro %}

{#- GLP-1 medicines, alone or combined with insulin (Xultophy, Soliqua) -#}
{% macro is_glp1(key) -%}
list_has_any(string_split({{ key }}, '/'), {{ var('glp1_parts') }})
{%- endmacro %}
