FUNCTION z_sd_get_price.
*"----------------------------------------------------------------------
*"  IMPORTING
*"     VALUE(IV_KNUMV) TYPE  KNUMV
*"     VALUE(IV_POSNR) TYPE  POSNR
*"  EXPORTING
*"     VALUE(EV_KBETR) TYPE  KBETR
*"----------------------------------------------------------------------
  SELECT SINGLE kbetr FROM konv INTO ev_kbetr
    WHERE knumv = iv_knumv
      AND kposn = iv_posnr
      AND kschl = 'PR00'.
ENDFUNCTION.
