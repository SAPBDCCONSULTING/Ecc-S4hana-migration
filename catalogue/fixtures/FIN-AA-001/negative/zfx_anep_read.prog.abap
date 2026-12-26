REPORT zfx_anep_read.
DATA lt_anep TYPE STANDARD TABLE OF anep.
SELECT * FROM anep INTO TABLE lt_anep WHERE bukrs = '1000'.
