REPORT zfx_upto1.
DATA ls_vbak TYPE vbak.
SELECT * FROM vbak INTO ls_vbak UP TO 1 ROWS WHERE kunnr = '0000100001'.
ENDSELECT.
