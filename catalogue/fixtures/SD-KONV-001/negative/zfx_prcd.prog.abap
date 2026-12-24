REPORT zfx_prcd.
DATA lt_cond TYPE STANDARD TABLE OF prcd_elements.
SELECT * FROM prcd_elements INTO TABLE lt_cond WHERE knumv = '0000000001'.
