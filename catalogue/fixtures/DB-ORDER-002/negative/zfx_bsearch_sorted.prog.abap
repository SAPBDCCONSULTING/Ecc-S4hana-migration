REPORT zfx_bsearch_sorted.
DATA: lt_kna1 TYPE STANDARD TABLE OF kna1,
      ls_kna1 TYPE kna1.
SELECT * FROM kna1 INTO TABLE lt_kna1 WHERE land1 = 'DE'.
SORT lt_kna1 BY kunnr.
READ TABLE lt_kna1 INTO ls_kna1 WITH KEY kunnr = '0000100001' BINARY SEARCH.
