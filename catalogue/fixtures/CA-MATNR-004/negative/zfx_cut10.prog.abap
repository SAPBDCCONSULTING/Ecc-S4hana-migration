REPORT zfx_cut10.
DATA: lv_matnr TYPE matnr,
      lv_prefix TYPE c LENGTH 10.
lv_prefix = lv_matnr+0(10).
