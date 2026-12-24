REPORT zfx_mseg_read.
DATA lt_items TYPE STANDARD TABLE OF mseg.
SELECT * FROM mseg INTO TABLE lt_items WHERE mblnr = '4900000001'.
