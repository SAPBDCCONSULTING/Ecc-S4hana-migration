REPORT zfx_kna1_read.
DATA ls_kna1 TYPE kna1.
SELECT SINGLE * FROM kna1 INTO ls_kna1 WHERE kunnr = '0000001000'.
