REPORT zmm_last_price.
PARAMETERS p_matnr TYPE matnr OBLIGATORY.
DATA lv_netpr TYPE netpr.

START-OF-SELECTION.
  SELECT netpr FROM ekpo INTO lv_netpr UP TO 1 ROWS
    WHERE matnr = p_matnr.
  ENDSELECT.
  WRITE: / p_matnr, lv_netpr.
