{#- One matching key per medicine across Medicare, NADAC and FDA, built from its name:
    upper-case, drop strength/form/salt words, split combination drugs and sort the parts.
      "Amlodipine Besylate/Benazepril Hcl"        -> AMLODIPINE/BENAZEPRIL
      "AMLODIPINE-BENAZEPRIL 10-20 MG CAPSULE"    -> AMLODIPINE/BENAZEPRIL   (cut_at_strength=true)
      "Albuterol Sulfate Solution"                -> ALBUTEROL
    The first word of each part is always kept, so salts that are the medicine itself
    survive ("Potassium Chloride" -> POTASSIUM CHLORIDE). -#}
{% macro ingredient_key(col, cut_at_strength=false) -%}
{%- set noise -%}
(HCL|HYDROCHLORIDE|PHOS|SOD|DIHYDROCHLORIDE|HBR|HYDROBROMIDE|SODIUM|DISODIUM|POTASSIUM|CALCIUM|MAGNESIUM|BESYLATE|ESYLATE|MALEATE|MESYLATE|TARTRATE|BITARTRATE|SUCCINATE|CITRATE|SULFATE|ACETATE|FUMARATE|PHOSPHATE|BROMIDE|HYCLATE|MONOHYDRATE|DIHYDRATE|TRIHYDRATE|HEMIHYDRATE|ANHYDROUS|PROPANEDIOL|TROMETHAMINE|DIPROPIONATE|PROPIONATE|FUROATE|XINAFOATE|SACC|SACCHARATE|ASPARTATE|MICRONIZED|ER|XR|SR|DR|CR|XL|LA|ODT|EC|HFA|IR|TABLET|TABLETS|TAB|CAPSULE|CAPSULES|CAP|INJECTION|INJECTABLE|INJ|SOLUTION|SOLN|SUSPENSION|SUSP|ORAL|POWDER|CREAM|OINTMENT|GEL|PATCH|SPRAY|INHALER|AEROSOL|VIAL|KIT|DROPS|OPHTHALMIC|TOPICAL|EXTENDED|RELEASE|DELAYED|CHEWABLE|FILM|COATED|USP|FOR|PEN|PREFILLED|SYRINGE|DISINTEGRATING|SUPPOSITORY|LIQUID|INHALATION|TINCTURE|IRRIGANT|IRRIGATION|KIT|PF)
{%- endset -%}
{#- a part made only of dosage-form words ("for Solution", "Extended Release") is not an ingredient -#}
{%- set form_only -%}
^((TABLETS?|CAPSULES?|INJECTION|SOLUTION|SUSPENSION|POWDER|FOR|EXTENDED|DELAYED|RELEASE|FILM|COATED|CHEWABLE|ORAL|TOPICAL|OPHTHALMIC|LIQUID|INHALATION|SUPPOSITORY|KIT|USP|PF)\s*)+$
{%- endset -%}
{%- set base -%}
regexp_replace(regexp_replace(regexp_replace(upper(trim(cast({{ col }} as varchar))), '\(.*?\)|\[.*?\]', ' ', 'g'), '(\S)\s+IN\s+(DEXTROSE|WATER|SODIUM CHLORIDE|NACL|NS|D5W|0\.9)\S*.*$', '\1'){% if cut_at_strength %}, '\s+[0-9.]+.*$', ''{% else %}, '$^', ''{% endif %})
{%- endset -%}
coalesce(
  nullif(array_to_string(list_sort(list_distinct(list_filter(
    list_transform(string_split_regex({{ base }}, '\s*(/|,|\s-\s|-|\bAND\b|\bWITH\b)\s*'),
      p -> trim(regexp_replace(
             split_part(trim(p), ' ', 1) || ' ' ||
             regexp_replace(substr(trim(p), length(split_part(trim(p), ' ', 1)) + 1), '\b{{ noise }}\b', ' ', 'g'),
             '\s+', ' ', 'g'))),
    p -> length(p) > 1 and not regexp_matches(p, '{{ form_only }}')))), '/'), ''),
  trim(regexp_replace({{ base }}, '\s+', ' ', 'g'))
)
{%- endmacro %}


{#- Looser key for names Medicare truncates at 30 characters: first 8 letters of each part.
    "FLUTICASONE/UMECLIDIN/VILANTER" and "FLUTICASONE/UMECLIDINIUM/VILANTEROL" both -> FLUTICAS/UMECLIDI/VILANTER -#}
{% macro short_key(key) -%}
array_to_string(list_transform(string_split({{ key }}, '/'), p -> left(p, 8)), '/')
{%- endmacro %}

{#- "ATORVASTATIN CALCIUM" -> "Atorvastatin Calcium" -#}
{% macro title_case(col) -%}
array_to_string(list_transform(string_split(lower({{ col }}), ' '), w -> upper(left(w, 1)) || substr(w, 2)), ' ')
{%- endmacro %}
