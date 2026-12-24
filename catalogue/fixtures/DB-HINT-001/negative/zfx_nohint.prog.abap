REPORT zfx_nohint.
DATA lt_mara TYPE STANDARD TABLE OF mara.
SELECT * FROM mara INTO TABLE lt_mara WHERE mtart = 'FERT'.
