REPORT zfx_anla_read.
DATA lt_anla TYPE STANDARD TABLE OF anla.
SELECT * FROM anla INTO TABLE lt_anla WHERE bukrs = '1000'.
