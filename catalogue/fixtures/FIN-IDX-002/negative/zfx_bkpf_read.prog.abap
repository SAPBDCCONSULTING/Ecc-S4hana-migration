REPORT zfx_bkpf_read.
DATA lt_head TYPE STANDARD TABLE OF bkpf.
SELECT * FROM bkpf INTO TABLE lt_head WHERE bukrs = '1000' AND gjahr = '2024'.
