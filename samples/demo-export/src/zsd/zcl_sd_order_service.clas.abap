CLASS zcl_sd_order_service DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    METHODS is_open
      IMPORTING iv_vbeln       TYPE vbeln_va
      RETURNING VALUE(rv_open) TYPE abap_bool.
    METHODS log_change
      IMPORTING iv_vbeln TYPE vbeln_va.
    METHODS price
      IMPORTING iv_knumv        TYPE knumv
      RETURNING VALUE(rv_kbetr) TYPE kbetr.
ENDCLASS.

CLASS zcl_sd_order_service IMPLEMENTATION.
  METHOD is_open.
    DATA lv_gbstk TYPE gbstk.
    SELECT SINGLE gbstk FROM vbuk INTO lv_gbstk WHERE vbeln = iv_vbeln.
    rv_open = xsdbool( lv_gbstk <> 'C' ).
  ENDMETHOD.

  METHOD log_change.
    DATA ls_log TYPE zsd_order_log.
    ls_log-vbeln = iv_vbeln.
    ls_log-changed_by = sy-uname.
    ls_log-changed_on = sy-datum.
    INSERT zsd_order_log FROM ls_log.
  ENDMETHOD.

  METHOD price.
    CALL FUNCTION 'Z_SD_GET_PRICE'
      EXPORTING
        iv_knumv = iv_knumv
        iv_posnr = '000010'
      IMPORTING
        ev_kbetr = rv_kbetr.
  ENDMETHOD.
ENDCLASS.
