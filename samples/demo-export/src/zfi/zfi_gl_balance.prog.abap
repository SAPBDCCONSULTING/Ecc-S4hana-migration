REPORT zfi_gl_balance.
PARAMETERS: p_bukrs TYPE bukrs OBLIGATORY,
            p_gjahr TYPE gjahr OBLIGATORY.
DATA: lt_totals TYPE STANDARD TABLE OF glt0,
      ls_total  TYPE glt0.

START-OF-SELECTION.
  SELECT * FROM glt0 INTO TABLE lt_totals
    WHERE bukrs = p_bukrs
      AND ryear = p_gjahr.
  READ TABLE lt_totals INTO ls_total WITH KEY racct = '0000400000' BINARY SEARCH.
