REPORT zmm_stock_report.
TYPES: BEGIN OF ty_row,
         matnr TYPE matnr,
         werks TYPE werks_d,
         menge TYPE menge_d,
       END OF ty_row.
DATA: lt_rows TYPE STANDARD TABLE OF ty_row,
      lt_ext  TYPE STANDARD TABLE OF zmm_mat_ext,
      lo_api  TYPE REF TO zcl_mm_material_api.
SELECT-OPTIONS s_werks FOR lt_rows-werks NO INTERVALS.

START-OF-SELECTION.
  SELECT matnr werks menge FROM mseg INTO TABLE lt_rows
    WHERE werks IN s_werks
    %_HINTS ORACLE 'INDEX("MSEG" "MSEG~M")'.
  SELECT * FROM zmm_mat_ext INTO TABLE lt_ext FOR ALL ENTRIES IN lt_rows
    WHERE matnr = lt_rows-matnr.
  CREATE OBJECT lo_api.
