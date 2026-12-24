REPORT zfi_credit_check.
PARAMETERS p_kunnr TYPE kunnr OBLIGATORY.
DATA: lv_klimk TYPE klimk,
      ls_temp  TYPE zfi_cust_limit.

START-OF-SELECTION.
  SELECT SINGLE klimk FROM knkk INTO lv_klimk
    WHERE kunnr = p_kunnr
      AND kkber = '1000'.
  SELECT SINGLE * FROM zfi_cust_limit INTO ls_temp WHERE kunnr = p_kunnr.
