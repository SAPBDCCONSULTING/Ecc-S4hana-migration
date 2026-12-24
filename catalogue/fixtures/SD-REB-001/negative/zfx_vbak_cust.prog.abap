REPORT zfx_vbak_cust.
DATA lt_vbak TYPE STANDARD TABLE OF vbak.
SELECT * FROM vbak INTO TABLE lt_vbak WHERE kunnr = '0000001000'.
