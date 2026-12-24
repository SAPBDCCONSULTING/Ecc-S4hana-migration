REPORT zfx_matdoc_read.
DATA lt_items TYPE STANDARD TABLE OF matdoc.
SELECT * FROM matdoc INTO TABLE lt_items WHERE mblnr = '4900000001'.
