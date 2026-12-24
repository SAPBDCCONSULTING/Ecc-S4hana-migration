REPORT zfx_bsid_read.
DATA lt_open TYPE STANDARD TABLE OF bsid.
SELECT * FROM bsid INTO TABLE lt_open WHERE bukrs = '1000' AND kunnr = '0000100001'.
