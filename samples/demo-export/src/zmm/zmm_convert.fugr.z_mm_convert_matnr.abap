FUNCTION z_mm_convert_matnr.
*"----------------------------------------------------------------------
*"  IMPORTING
*"     VALUE(IV_MATNR) TYPE  MATNR
*"  EXPORTING
*"     VALUE(EV_MATNR) TYPE  MATNR
*"----------------------------------------------------------------------
  DATA lv_matnr TYPE c LENGTH 18.
  lv_matnr = iv_matnr+0(18).
  CALL FUNCTION 'CONVERSION_EXIT_MATN1_INPUT'
    EXPORTING
      input  = lv_matnr
    IMPORTING
      output = ev_matnr.
ENDFUNCTION.
