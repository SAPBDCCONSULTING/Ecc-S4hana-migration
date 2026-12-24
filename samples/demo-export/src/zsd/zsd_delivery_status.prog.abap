REPORT zsd_delivery_status.
PARAMETERS p_vbeln TYPE vbeln_va OBLIGATORY.
DATA lt_status TYPE STANDARD TABLE OF vbup.

START-OF-SELECTION.
  SELECT * FROM vbup INTO TABLE lt_status WHERE vbeln = p_vbeln.
