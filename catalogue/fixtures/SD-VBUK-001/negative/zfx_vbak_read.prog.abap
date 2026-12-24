REPORT zfx_vbak_read.
DATA lt_orders TYPE STANDARD TABLE OF vbak.
SELECT * FROM vbak INTO TABLE lt_orders WHERE gbstk <> 'C'.
