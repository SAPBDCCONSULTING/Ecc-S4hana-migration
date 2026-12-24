REPORT zfx_ltak.
DATA lt_ltak TYPE STANDARD TABLE OF ltak.
SELECT * FROM ltak INTO TABLE lt_ltak WHERE lgnum = '100'.
