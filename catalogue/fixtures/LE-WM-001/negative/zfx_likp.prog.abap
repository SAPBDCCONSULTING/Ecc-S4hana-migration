REPORT zfx_likp.
DATA lt_likp TYPE STANDARD TABLE OF likp.
SELECT * FROM likp INTO TABLE lt_likp WHERE vstel = '1000'.
