REPORT zfx_glt0_read.
DATA lt_tot TYPE STANDARD TABLE OF glt0.
SELECT * FROM glt0 INTO TABLE lt_tot WHERE bukrs = '1000' AND ryear = '2024'.
