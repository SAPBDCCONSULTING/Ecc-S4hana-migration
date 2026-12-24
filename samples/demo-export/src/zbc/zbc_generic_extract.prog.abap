REPORT zbc_generic_extract.
PARAMETERS p_key TYPE c LENGTH 30 OBLIGATORY.
DATA: lv_table TYPE tabname,
      lv_count TYPE i,
      lv_dbcnt TYPE i.

START-OF-SELECTION.
  SELECT SINGLE cfg_value FROM zbc_config INTO lv_table WHERE cfg_key = p_key.
  SELECT COUNT(*) FROM (lv_table) INTO lv_count.
  EXEC SQL.
    SELECT COUNT(*) INTO :lv_dbcnt FROM MARA
  ENDEXEC.
