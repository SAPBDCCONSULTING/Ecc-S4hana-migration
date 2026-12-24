REPORT zfx_vbrevk.
DATA lt_rev TYPE STANDARD TABLE OF vbrevk.
SELECT * FROM vbrevk INTO TABLE lt_rev WHERE vbeln = '0000001000'.
