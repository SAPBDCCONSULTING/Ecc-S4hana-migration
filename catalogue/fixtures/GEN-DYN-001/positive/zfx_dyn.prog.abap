REPORT zfx_dyn.
DATA: lv_tab TYPE tabname VALUE 'VBUK',
      lv_cnt TYPE i.
SELECT COUNT(*) FROM (lv_tab) INTO lv_cnt.
