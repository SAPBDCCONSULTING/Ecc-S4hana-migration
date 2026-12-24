REPORT zfx_cosp_read.
DATA lt_cosp TYPE STANDARD TABLE OF cosp.
SELECT * FROM cosp INTO TABLE lt_cosp WHERE gjahr = '2024'.
