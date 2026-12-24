REPORT zfx_knb1.
DATA ls_knb1 TYPE knb1.
SELECT SINGLE * FROM knb1 INTO ls_knb1 WHERE kunnr = '0000100001' AND bukrs = '1000'.
