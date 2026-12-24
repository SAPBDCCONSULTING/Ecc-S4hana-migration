CLASS zcl_mm_material_api DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    METHODS get_extension
      IMPORTING iv_matnr      TYPE matnr
      RETURNING VALUE(rs_ext) TYPE zmm_mat_ext.
ENDCLASS.

CLASS zcl_mm_material_api IMPLEMENTATION.
  METHOD get_extension.
    DATA lv_matnr TYPE matnr.
    CALL FUNCTION 'Z_MM_CONVERT_MATNR'
      EXPORTING
        iv_matnr = iv_matnr
      IMPORTING
        ev_matnr = lv_matnr.
    SELECT SINGLE * FROM zmm_mat_ext INTO rs_ext WHERE matnr = lv_matnr.
  ENDMETHOD.
ENDCLASS.
