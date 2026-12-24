REPORT zfi_cost_report.
PARAMETERS: p_kokrs TYPE kokrs OBLIGATORY,
            p_gjahr TYPE gjahr OBLIGATORY.
DATA lt_totals TYPE STANDARD TABLE OF cosp.

START-OF-SELECTION.
  SELECT * FROM cosp INTO TABLE lt_totals
    WHERE lednr = '00'
      AND gjahr = p_gjahr
    ORDER BY PRIMARY KEY.
