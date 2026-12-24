REPORT zmm_gr_adjust.
PARAMETERS: p_mblnr TYPE mblnr OBLIGATORY,
            p_mjahr TYPE mjahr OBLIGATORY,
            p_zeile TYPE mblpo OBLIGATORY,
            p_text  TYPE sgtxt.

START-OF-SELECTION.
  UPDATE mseg SET sgtxt = p_text
    WHERE mblnr = p_mblnr
      AND mjahr = p_mjahr
      AND zeile = p_zeile.
  IF sy-subrc = 0.
    COMMIT WORK.
    MESSAGE 'Text updated' TYPE 'S'.
  ENDIF.
