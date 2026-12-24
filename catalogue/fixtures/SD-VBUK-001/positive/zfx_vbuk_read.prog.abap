REPORT zfx_vbuk_read.
DATA lt_status TYPE STANDARD TABLE OF vbak.
SELECT * FROM vbuk INTO CORRESPONDING FIELDS OF TABLE lt_status WHERE gbstk <> 'C'.
