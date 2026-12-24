REPORT zsd_old_rebate.
DATA lt_konv TYPE STANDARD TABLE OF konv.

START-OF-SELECTION.
  SELECT * FROM konv INTO TABLE lt_konv WHERE kschl = 'ZR01'.
