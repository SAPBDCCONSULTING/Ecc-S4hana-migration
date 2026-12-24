REPORT zfx_knkk.
DATA ls_knkk TYPE knkk.
SELECT SINGLE * FROM knkk INTO ls_knkk WHERE kunnr = '0000100001' AND kkber = '1000'.
