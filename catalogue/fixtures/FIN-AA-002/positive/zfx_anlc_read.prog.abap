REPORT zfx_anlc_read.
DATA lt_anlc TYPE STANDARD TABLE OF anlc.
SELECT * FROM anlc INTO TABLE lt_anlc WHERE bukrs = '1000'.
