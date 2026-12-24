REPORT zsd_price_check.
PARAMETERS p_vbeln TYPE vbeln_va OBLIGATORY.
DATA: lv_knumv TYPE knumv,
      lv_kbetr TYPE kbetr,
      ls_audit TYPE zsd_price_audit.

START-OF-SELECTION.
  SELECT SINGLE knumv FROM vbak INTO lv_knumv WHERE vbeln = p_vbeln.
  SELECT SINGLE kbetr FROM konv INTO lv_kbetr
    WHERE knumv = lv_knumv
      AND kposn = '000010'
      AND kschl = 'PR00'.
  SELECT SINGLE * FROM zsd_price_audit INTO ls_audit WHERE vbeln = p_vbeln.
