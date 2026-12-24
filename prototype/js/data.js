/* Demo data. Everything here is invented; the SAP change catalogue is illustrative. */
window.M = window.M || {};

M.APP_NAME = 'Migrax AI';

M.TEAM = ['Me', 'Priya N.', 'Marco R.', 'Lena K.', 'Sam T.'];

M.SOURCES = {
  ECD: { id: 'ECD', label: 'ECD: ECC development', release: 'ECC 6.0 EHP8', db: 'Oracle 19c', unicode: true, stack: 'Single stack (ABAP)', usage: true },
  ECQ: { id: 'ECQ', label: 'ECQ: ECC quality (no usage data)', release: 'ECC 6.0 EHP7', db: 'SAP HANA 2.0', unicode: true, stack: 'Single stack (ABAP)', usage: false },
  EC5: { id: 'EC5', label: 'EC5: legacy sandbox (non-Unicode)', release: 'ECC 6.0 EHP5', db: 'IBM Db2', unicode: false, stack: 'Single stack (ABAP)', usage: true },
  OFF: { id: 'OFF', label: 'OFF: unreachable system', offline: true }
};

M.RELEASES = ['SAP S/4HANA 2025', 'SAP S/4HANA 2023'];

/* ---------- SAP changes ---------- */
M.CHANGES = {
  MATNR: { name: 'Material number: 18 to 40 characters', area: 'Cross-application',
    summary: 'The material number can be up to 40 characters. Variables, fields and interfaces fixed at 18 can truncate values.' },
  KONV: { name: 'Pricing conditions: KONV to PRCD_ELEMENTS', area: 'Sales & Distribution',
    summary: 'Pricing results are stored in PRCD_ELEMENTS. Custom reads of KONV must move to the new table or a released access layer.' },
  VBUK: { name: 'Status tables VBUK and VBUP removed', area: 'Sales & Distribution',
    summary: 'Status fields moved into the document header and item tables (VBAK, VBAP, LIKP, LIPS).' },
  MATDOC: { name: 'Material documents stored in MATDOC', area: 'Materials Management',
    summary: 'MKPF and MSEG can still be read through compatibility views. Direct writes to them no longer work as before.' },
  BP: { name: 'Business Partner is mandatory', area: 'Master data',
    summary: 'Customers and vendors are maintained as Business Partners. Classic transactions such as XD01 cannot be automated any more.' },
  CREDIT: { name: 'Credit management moved to SAP Credit Management', area: 'Finance / SD',
    summary: 'The classic credit master (KNKK) is replaced by Business Partner credit segments.' },
  ACDOCA: { name: 'Universal Journal (ACDOCA)', area: 'Finance',
    summary: 'Line items and totals are held in ACDOCA. Old totals tables are served by compatibility views.' },
  HANA: { name: 'SAP HANA database behaviour', area: 'Database',
    summary: 'Rows have no guaranteed order without ORDER BY. Code that relies on implicit sorting can return different results.' }
};

/* ---------- SAP standard tables: ECC vs S/4HANA ---------- */
/* field row: [eccField, eccType, s4Object, s4Type, result]  result: same | changed | moved */
M.STD_TABLES = [
  { name: 'MARA', desc: 'General material data', status: 'Changed', change: 'MATNR', fields: [
    ['MATNR', 'CHAR 18', 'MARA-MATNR', 'CHAR 40', 'changed'],
    ['MTART', 'CHAR 4', 'MARA-MTART', 'CHAR 4', 'same'],
    ['MEINS', 'UNIT 3', 'MARA-MEINS', 'UNIT 3', 'same']] },
  { name: 'KONV', desc: 'Conditions (transaction data)', status: 'Replaced', change: 'KONV', fields: [
    ['KNUMV', 'CHAR 10', 'PRCD_ELEMENTS-KNUMV', 'CHAR 10', 'moved'],
    ['KPOSN', 'NUMC 6', 'PRCD_ELEMENTS-KPOSN', 'NUMC 6', 'moved'],
    ['KSCHL', 'CHAR 4', 'PRCD_ELEMENTS-KSCHL', 'CHAR 4', 'moved'],
    ['KBETR', 'CURR 11,2', 'PRCD_ELEMENTS-KBETR', 'CURR 24,9', 'changed']] },
  { name: 'VBUK', desc: 'Sales document header status', status: 'Removed', change: 'VBUK', fields: [
    ['VBELN', 'CHAR 10', 'VBAK-VBELN', 'CHAR 10', 'moved'],
    ['GBSTK', 'CHAR 1', 'VBAK-GBSTK', 'CHAR 1', 'moved'],
    ['WBSTK', 'CHAR 1', 'LIKP-WBSTK', 'CHAR 1', 'moved']] },
  { name: 'VBUP', desc: 'Sales document item status', status: 'Removed', change: 'VBUK', fields: [
    ['POSNR', 'NUMC 6', 'VBAP-POSNR', 'NUMC 6', 'moved'],
    ['GBSTA', 'CHAR 1', 'VBAP-GBSTA', 'CHAR 1', 'moved']] },
  { name: 'MSEG', desc: 'Material document items', status: 'Compatibility view', change: 'MATDOC', fields: [
    ['MBLNR', 'CHAR 10', 'MATDOC-MBLNR', 'CHAR 10', 'moved'],
    ['MATNR', 'CHAR 18', 'MATDOC-MATNR', 'CHAR 40', 'changed'],
    ['MENGE', 'QUAN 13,3', 'MATDOC-MENGE', 'QUAN 13,3', 'moved']] },
  { name: 'KNKK', desc: 'Customer credit master', status: 'Replaced', change: 'CREDIT', fields: [
    ['KUNNR', 'CHAR 10', 'UKMBP_CMS_SGM-PARTNER', 'CHAR 10', 'moved'],
    ['KLIMK', 'CURR 15,2', 'UKMBP_CMS_SGM-CREDIT_LIMIT', 'CURR 15,2', 'moved']] },
  { name: 'GLT0', desc: 'G/L account totals', status: 'Compatibility view', change: 'ACDOCA', fields: [
    ['RACCT', 'CHAR 10', 'ACDOCA-RACCT', 'CHAR 10', 'moved'],
    ['HSLVT', 'CURR 17,2', 'ACDOCA-HSL (summed)', 'CURR 23,2', 'changed']] },
  { name: 'KNA1', desc: 'Customer general data', status: 'Changed', change: 'BP', fields: [
    ['KUNNR', 'CHAR 10', 'KNA1-KUNNR (via Business Partner)', 'CHAR 10', 'same'],
    ['NAME1', 'CHAR 35', 'KNA1-NAME1', 'CHAR 35', 'same']] }
];

/* ---------- Custom objects ---------- */
/* runs: executions in the last 13 months. null = not tracked for this type. */
function obj(name, type, kind, pkg, desc, runs, uses) {
  return { name: name, type: type, kind: kind, pkg: pkg, desc: desc, runs: runs, uses: uses || [] };
}

/* field row: [name, eccType, dataElement, requiredType, note] */
M.OBJECTS = [
  obj('ZMM_MAT_EXT', 'Table', 'table', 'ZMM', 'Extra material attributes', null, ['MARA']),
  obj('ZMM_STOCK_SNAP', 'Table', 'table', 'ZMM', 'Daily stock snapshot', null, ['MARA']),
  obj('ZSD_PRICE_AUDIT', 'Table', 'table', 'ZSD', 'Price override audit trail', null, ['MARA', 'KONV']),
  obj('ZSD_ORDER_LOG', 'Table', 'table', 'ZSD', 'Order change log', null, []),
  obj('ZFI_CUST_LIMIT', 'Table', 'table', 'ZFI', 'Temporary credit limits', null, []),
  obj('ZBC_CONFIG', 'Table', 'table', 'ZBC', 'Generic configuration', null, []),

  obj('ZMM_GR_ADJUST', 'Program', 'abap', 'ZMM', 'Goods receipt text correction', 412, ['MSEG']),
  obj('ZMM_STOCK_REPORT', 'Program', 'abap', 'ZMM', 'Stock overview report', 5230, ['MSEG', 'ZMM_MAT_EXT', 'ZCL_MM_MATERIAL_API']),
  obj('ZMM_LAST_PRICE', 'Program', 'abap', 'ZMM', 'Last purchase price lookup', 960, []),
  obj('ZSD_PRICE_CHECK', 'Program', 'abap', 'ZSD', 'Order price verification', 3180, ['KONV', 'ZSD_PRICE_AUDIT']),
  obj('ZSD_OPEN_ORDERS', 'Program', 'abap', 'ZSD', 'Open sales order list', 8740, ['VBUK', 'ZCL_SD_ORDER_SERVICE']),
  obj('ZSD_DELIVERY_STATUS', 'Program', 'abap', 'ZSD', 'Item status monitor', 1460, ['VBUP']),
  obj('ZSD_OLD_REBATE', 'Program', 'abap', 'ZSD', 'Rebate settlement (2014)', 0, ['KONV']),
  obj('ZFI_CUST_UPLOAD', 'Program', 'abap', 'ZFI', 'Mass customer creation', 88, ['KNA1']),
  obj('ZFI_CREDIT_CHECK', 'Program', 'abap', 'ZFI', 'Credit exposure check', 2210, ['KNKK', 'ZFI_CUST_LIMIT']),
  obj('ZFI_GL_BALANCE', 'Program', 'abap', 'ZFI', 'Account balance report', 640, ['GLT0']),
  obj('ZBC_GENERIC_EXTRACT', 'Program', 'abap', 'ZBC', 'Configurable table extractor', 275, ['ZBC_CONFIG']),
  obj('ZPP_VENDOR_PROTECTED', 'Program', 'abap', 'ZPP', 'Third-party planning add-on', 130, ['MSEG']),
  obj('Z_SD_GET_PRICE', 'Function module', 'abap', 'ZSD', 'Return active price', 6400, ['KONV']),
  obj('Z_MM_CONVERT_MATNR', 'Function module', 'abap', 'ZMM', 'Format material number', 12900, ['MARA']),
  obj('ZCL_MM_MATERIAL_API', 'Class', 'abap', 'ZMM', 'Material access service', 9100, ['ZMM_MAT_EXT', 'Z_MM_CONVERT_MATNR']),
  obj('ZCL_SD_ORDER_SERVICE', 'Class', 'abap', 'ZSD', 'Order services', 7300, ['VBUK', 'Z_SD_GET_PRICE', 'ZSD_ORDER_LOG']),
  obj('ZBC_UTILS', 'Class', 'abap', 'ZBC', 'Shared utilities', 15000, []),
  obj('MV45AFZZ', 'User exit (modified SAP)', 'abap', 'ZSD', 'Sales order save exit', 4100, ['VBUK', 'ZSD_ORDER_LOG']),

  obj('ZC_SalesOrderStatus', 'CDS view', 'cds', 'ZSD', 'Order status for the cockpit', null, ['VBUK']),
  obj('ZC_PriceConditions', 'CDS view', 'cds', 'ZSD', 'Pricing conditions', null, ['KONV']),
  obj('ZC_StockByMaterial', 'CDS view', 'cds', 'ZMM', 'Stock by material', null, ['MSEG']),
  obj('ZC_CompanyCodes', 'CDS view', 'cds', 'ZFI', 'Company code list', null, []),

  obj('Stock export to warehouse', 'Interface', 'consumer', 'ZMM', 'Outbound file to the warehouse system', null, ['ZMM_STOCK_REPORT', 'ZC_StockByMaterial']),
  obj('Order cockpit app', 'Fiori app', 'consumer', 'ZSD', 'Used by the sales back office', null, ['ZC_SalesOrderStatus', 'ZSD_OPEN_ORDERS', 'ZC_PriceConditions']),
  obj('Nightly credit job', 'Background job', 'consumer', 'ZFI', 'Runs every night', null, ['ZFI_CREDIT_CHECK'])
];

M.CUSTOM_FIELDS = {
  ZMM_MAT_EXT: [['MANDT', 'CLNT 3', 'MANDT'], ['MATNR', 'CHAR 18', 'built-in type', 'CHAR 40', 'Typed directly, so it does not extend with SAP'], ['WERKS', 'CHAR 4', 'WERKS_D'], ['SHELF_LIFE', 'DEC 5', 'built-in type']],
  ZMM_STOCK_SNAP: [['MANDT', 'CLNT 3', 'MANDT'], ['MATNR', 'CHAR 18', 'MATNR', 'CHAR 40', 'Extends automatically through data element MATNR'], ['SNAP_DATE', 'DATS 8', 'DATUM'], ['MENGE', 'QUAN 13,3', 'MENGE_D']],
  ZSD_PRICE_AUDIT: [['MANDT', 'CLNT 3', 'MANDT'], ['VBELN', 'CHAR 10', 'VBELN_VA'], ['MATNR', 'CHAR 18', 'ZMATNR18', 'CHAR 40', 'Custom data element fixed at 18'], ['KBETR', 'CURR 11,2', 'built-in type', 'CURR 24,9', 'Source amount can be longer']],
  ZSD_ORDER_LOG: [['MANDT', 'CLNT 3', 'MANDT'], ['VBELN', 'CHAR 10', 'VBELN_VA'], ['CHANGED_BY', 'CHAR 12', 'SYUNAME'], ['CHANGED_ON', 'DATS 8', 'DATUM']],
  ZFI_CUST_LIMIT: [['MANDT', 'CLNT 3', 'MANDT'], ['KUNNR', 'CHAR 10', 'KUNNR'], ['TEMP_LIMIT', 'CURR 15,2', 'built-in type']],
  ZBC_CONFIG: [['MANDT', 'CLNT 3', 'MANDT'], ['CFG_KEY', 'CHAR 30', 'built-in type'], ['CFG_VALUE', 'CHAR 80', 'built-in type']]
};

/* ---------- Findings ---------- */
/* bad / need: patterns checked against accepted code (comments removed). */
function f(id, object, change, severity, certainty, confidence, hours, title, why, impact, action, before, after, bad, need) {
  return { id: id, object: object, change: change, severity: severity, certainty: certainty, confidence: confidence, hours: hours,
    title: title, why: why, impact: impact, action: action, before: before, after: after, bad: bad, need: need };
}

M.FINDINGS = [
f('F-001', 'ZMM_GR_ADJUST', 'MATDOC', 'critical', 'confirmed', 'medium', 12,
  'Direct database update on MSEG',
  'Material documents are stored in MATDOC. An UPDATE on MSEG does not change the stored document.',
  'Text corrections would be lost, possibly without an error message.',
  'Replace the direct update with a goods movement API. Confirm with the business whether a correcting document is acceptable.',
`UPDATE mseg SET sgtxt = p_text
  WHERE mblnr = p_mblnr
    AND mjahr = p_mjahr
    AND zeile = p_zeile.`,
`" Correct through a goods movement, never by direct update
CALL FUNCTION 'BAPI_GOODSMVT_CREATE'
  EXPORTING
    goodsmvt_header = ls_header
    goodsmvt_code   = ls_code
  TABLES
    goodsmvt_item   = lt_item
    return          = lt_return.`,
  '\\bupdate\\s+mseg\\b', 'bapi_goodsmvt'),

f('F-002', 'ZSD_PRICE_CHECK', 'KONV', 'critical', 'confirmed', 'high', 4,
  'Price read from KONV',
  'Pricing results are written to PRCD_ELEMENTS. KONV is no longer filled for new documents.',
  'The price check would find no price for any order created after conversion.',
  'Read from PRCD_ELEMENTS, or use a released pricing API.',
`SELECT SINGLE kbetr FROM konv
  INTO lv_kbetr
  WHERE knumv = lv_knumv
    AND kposn = lv_posnr
    AND kschl = 'PR00'.`,
`SELECT SINGLE kbetr FROM prcd_elements
  WHERE knumv = @lv_knumv
    AND kposn = @lv_posnr
    AND kschl = 'PR00'
  INTO @lv_kbetr.`,
  '\\bkonv\\b', 'prcd_elements'),

f('F-003', 'Z_SD_GET_PRICE', 'KONV', 'high', 'confirmed', 'high', 3,
  'Function module reads KONV',
  'KONV is replaced by PRCD_ELEMENTS.',
  'Every caller of this function module would receive an empty price.',
  'Change the select to PRCD_ELEMENTS and check the returned amount type.',
`SELECT * FROM konv INTO TABLE lt_cond
  WHERE knumv = iv_knumv
    AND kposn = iv_posnr.`,
`SELECT * FROM prcd_elements
  WHERE knumv = @iv_knumv
    AND kposn = @iv_posnr
  INTO TABLE @DATA(lt_cond).`,
  '\\bkonv\\b', 'prcd_elements'),

f('F-004', 'ZSD_OPEN_ORDERS', 'VBUK', 'critical', 'confirmed', 'high', 4,
  'Join on removed status table VBUK',
  'The overall status is now the field GBSTK on VBAK.',
  'The open order list would be empty or wrong. This is the most used report in scope.',
  'Read the status directly from VBAK and remove the join.',
`SELECT a~vbeln a~erdat a~kunnr u~gbstk
  FROM vbak AS a
  INNER JOIN vbuk AS u ON u~vbeln = a~vbeln
  INTO TABLE lt_orders
  WHERE u~gbstk <> 'C'.`,
`SELECT vbeln, erdat, kunnr, gbstk
  FROM vbak
  WHERE gbstk <> 'C'
  INTO TABLE @lt_orders.`,
  '\\bvbuk\\b', '\\bgbstk\\b'),

f('F-005', 'ZSD_DELIVERY_STATUS', 'VBUK', 'high', 'confirmed', 'high', 3,
  'Item status read from VBUP',
  'Item status fields moved to the item tables.',
  'Item monitor would show no status.',
  'Read GBSTA from VBAP.',
`SELECT posnr gbsta FROM vbup
  INTO TABLE lt_status
  WHERE vbeln = p_vbeln.`,
`SELECT posnr, gbsta FROM vbap
  WHERE vbeln = @p_vbeln
  INTO TABLE @lt_status.`,
  '\\bvbup\\b', '\\bgbsta\\b'),

f('F-006', 'MV45AFZZ', 'VBUK', 'high', 'confirmed', 'medium', 8,
  'User exit in SAP standard reads VBUK',
  'This is a modification of SAP code, so it also has to be reviewed during modification adjustment (SPAU).',
  'Order save could skip the custom status rule.',
  'Read the status from VBAK. Review the exit again during the conversion.',
`SELECT SINGLE gbstk FROM vbuk
  INTO lv_gbstk
  WHERE vbeln = vbak-vbeln.`,
`SELECT SINGLE gbstk FROM vbak
  WHERE vbeln = @vbak-vbeln
  INTO @lv_gbstk.`,
  '\\bvbuk\\b', '\\bvbak\\b'),

f('F-007', 'ZMM_STOCK_REPORT', 'MATNR', 'high', 'confirmed', 'high', 3,
  'Material number held in an 18-character variable',
  'A material number longer than 18 characters is cut off when moved into this variable.',
  'Wrong material shown in the report and in the warehouse export.',
  'Type the variable with data element MATNR.',
`DATA: lv_matnr(18) TYPE c,
      lv_menge     TYPE menge_d.

lv_matnr = ls_stock-matnr.`,
`DATA: lv_matnr     TYPE matnr,
      lv_menge     TYPE menge_d.

lv_matnr = ls_stock-matnr.`,
  '\\(18\\)', 'type\\s+matnr'),

f('F-008', 'Z_MM_CONVERT_MATNR', 'MATNR', 'high', 'confirmed', 'high', 2,
  'Fixed offset cuts material number to 18 characters',
  'The offset +0(18) keeps only the first 18 characters.',
  'Called very often. Truncated values would spread to other objects.',
  'Remove the offset and use the full field.',
`ev_matnr = iv_input+0(18).
CONDENSE ev_matnr.`,
`ev_matnr = CONV matnr( iv_input ).
CONDENSE ev_matnr.`,
  '\\(18\\)', 'matnr'),

f('F-009', 'ZMM_MAT_EXT', 'MATNR', 'critical', 'confirmed', 'high', 6,
  'Table key MATNR is fixed at 18 characters',
  'The field uses a built-in type, so it does not extend with the SAP data element.',
  'Long material numbers cannot be stored. Keys could collide after truncation.',
  'Type the field with data element MATNR, then activate and check the table conversion.',
`define table zmm_mat_ext {
  key mandt  : mandt not null;
  key matnr  : abap.char(18) not null;
  werks      : werks_d;
  shelf_life : abap.dec(5,0);
}`,
`define table zmm_mat_ext {
  key mandt  : mandt not null;
  key matnr  : matnr not null;
  werks      : werks_d;
  shelf_life : abap.dec(5,0);
}`,
  'char\\(18\\)', 'matnr\\s*:\\s*matnr'),

f('F-010', 'ZSD_PRICE_AUDIT', 'MATNR', 'high', 'confirmed', 'high', 3,
  'Custom data element ZMATNR18 limits the material field',
  'ZMATNR18 is a custom domain of length 18.',
  'Audit entries would record a cut-off material number.',
  'Switch the field to data element MATNR.',
`define table zsd_price_audit {
  key mandt : mandt not null;
  key vbeln : vbeln_va not null;
  matnr     : zmatnr18;
  kbetr     : abap.curr(11,2);
}`,
`define table zsd_price_audit {
  key mandt : mandt not null;
  key vbeln : vbeln_va not null;
  matnr     : matnr;
  kbetr     : abap.curr(11,2);
}`,
  'zmatnr18', 'matnr\\s*:\\s*matnr'),

f('F-011', 'ZSD_PRICE_AUDIT', 'KONV', 'medium', 'potential', 'medium', 2,
  'Amount field may be too short for new pricing amounts',
  'The source amount in PRCD_ELEMENTS can hold more digits and decimals than this field.',
  'Large or high-precision prices could overflow or be rounded.',
  'Check real price ranges. Extend the field if larger values are possible.',
`define table zsd_price_audit {
  key mandt : mandt not null;
  key vbeln : vbeln_va not null;
  matnr     : zmatnr18;
  kbetr     : abap.curr(11,2);
}`,
`define table zsd_price_audit {
  key mandt : mandt not null;
  key vbeln : vbeln_va not null;
  matnr     : zmatnr18;
  kbetr     : abap.curr(24,9);
}`,
  'curr\\(11,2\\)', 'curr\\(24,9\\)'),

f('F-012', 'ZCL_MM_MATERIAL_API', 'MATNR', 'medium', 'confirmed', 'high', 2,
  'Method parameter typed with 18 characters',
  'The public method accepts at most 18 characters.',
  'Callers passing long material numbers get wrong results.',
  'Type the parameter with MATNR and check all callers.',
`METHODS get_material
  IMPORTING iv_matnr TYPE char18
  RETURNING VALUE(rs_mat) TYPE zmm_mat_ext.`,
`METHODS get_material
  IMPORTING iv_matnr TYPE matnr
  RETURNING VALUE(rs_mat) TYPE zmm_mat_ext.`,
  'char18|\\(18\\)', 'type\\s+matnr'),

f('F-013', 'ZMM_STOCK_REPORT', 'MATDOC', 'info', 'noaction', 'high', 0,
  'Read from MSEG keeps working',
  'MSEG is served by a compatibility view, so this read returns the same data.',
  'No functional impact. Reading MATDOC directly may be faster for large volumes.',
  'No change needed for conversion.',
`SELECT mblnr matnr menge FROM mseg
  INTO TABLE lt_items
  WHERE werks = p_werks.`, null, null, null),

f('F-014', 'ZFI_CUST_UPLOAD', 'BP', 'critical', 'confirmed', 'medium', 16,
  'Customer creation by batch input on XD01',
  'Customers are maintained as Business Partners. A recording of XD01 no longer works.',
  'Mass customer creation stops completely.',
  'Rebuild the upload with the Business Partner API. This needs field mapping and business testing.',
`PERFORM fill_bdc_xd01 USING ls_upload.
CALL TRANSACTION 'XD01' USING lt_bdc
  MODE 'N' UPDATE 'S'.`,
`" Map each upload row to the Business Partner structure first
PERFORM map_to_business_partner USING ls_upload CHANGING lt_bp.
cl_md_bp_maintain=>maintain(
  EXPORTING i_data   = lt_bp
  IMPORTING e_return = DATA(lt_return) ).`,
  "call\\s+transaction|'XD01'", 'cl_md_bp_maintain'),

f('F-015', 'ZFI_CREDIT_CHECK', 'CREDIT', 'high', 'confirmed', 'medium', 8,
  'Credit limit read from KNKK',
  'The classic credit master is replaced by Business Partner credit segments.',
  'Credit check would run against old or empty limits.',
  'Read the limit from the credit segment. Confirm the partner number mapping.',
`SELECT SINGLE klimk FROM knkk
  INTO lv_limit
  WHERE kunnr = p_kunnr
    AND kkber = p_kkber.`,
`SELECT SINGLE credit_limit FROM ukmbp_cms_sgm
  WHERE partner = @lv_partner
    AND credit_sgmnt = @lv_segment
  INTO @lv_limit.`,
  '\\bknkk\\b', 'ukmbp_cms_sgm'),

f('F-016', 'ZFI_GL_BALANCE', 'ACDOCA', 'low', 'potential', 'medium', 3,
  'Balance read from totals table GLT0',
  'GLT0 reads go through a compatibility layer that calculates totals from the journal.',
  'Result should match, but the report may become slow.',
  'Read the balance from ACDOCA and compare results for a closed period.',
`SELECT SINGLE hslvt FROM glt0
  INTO lv_balance
  WHERE bukrs = p_bukrs
    AND ryear = p_gjahr
    AND racct = p_racct.`,
`SELECT SUM( hsl ) FROM acdoca
  WHERE rldnr = '0L'
    AND rbukrs = @p_bukrs
    AND ryear = @p_gjahr
    AND racct = @p_racct
  INTO @lv_balance.`,
  '\\bglt0\\b', 'acdoca'),

f('F-017', 'ZMM_LAST_PRICE', 'HANA', 'medium', 'potential', 'high', 1,
  'First row is read without ORDER BY',
  'On SAP HANA the row order is not guaranteed, so row 1 may not be the latest price.',
  'Wrong price can be returned without any error.',
  'State the order in the select.',
`SELECT aedat netpr FROM eine
  INTO TABLE lt_price
  WHERE infnr = lv_infnr.
READ TABLE lt_price INTO ls_price INDEX 1.`,
`SELECT aedat, netpr FROM eine
  WHERE infnr = @lv_infnr
  ORDER BY aedat DESCENDING
  INTO TABLE @lt_price.
READ TABLE lt_price INTO ls_price INDEX 1.`,
  null, 'order\\s+by|\\bsort\\b'),

f('F-018', 'ZSD_OLD_REBATE', 'KONV', 'high', 'confirmed', 'high', 6,
  'Old rebate program reads KONV',
  'KONV is replaced by PRCD_ELEMENTS.',
  'The program would return no conditions.',
  'Change the select to PRCD_ELEMENTS.',
`SELECT * FROM konv INTO TABLE lt_konv
  WHERE kschl = 'BO01'.`,
`SELECT * FROM prcd_elements
  WHERE kschl = 'BO01'
  INTO TABLE @DATA(lt_cond).`,
  '\\bkonv\\b', 'prcd_elements'),

f('F-019', 'ZBC_GENERIC_EXTRACT', null, 'medium', 'potential', 'low', 6,
  'Table name is decided at run time',
  'The table name comes from configuration, so static analysis cannot tell which tables are read.',
  'If configuration points to a changed table, the extract would be wrong.',
  'Review the entries in ZBC_CONFIG against the changed tables. No code is suggested.',
`SELECT * FROM (lv_tabname)
  INTO TABLE <lt_data>.`, null, null, null),

f('F-020', 'ZPP_VENDOR_PROTECTED', null, 'medium', 'potential', 'low', 4,
  'Source code cannot be read',
  'This add-on is protected, so it could not be analysed. It is known to reference MSEG.',
  'Compatibility is unknown.',
  'Ask the vendor for an S/4HANA-certified version.',
  null, null, null, null),

f('F-021', 'ZC_SalesOrderStatus', 'VBUK', 'critical', 'confirmed', 'high', 3,
  'CDS view is built on VBUK',
  'The underlying table is removed.',
  'The order cockpit app would show no status.',
  'Select from VBAK only.',
`define view entity ZC_SalesOrderStatus
  as select from vbak
    inner join vbuk on vbuk.vbeln = vbak.vbeln
{
  key vbak.vbeln as SalesOrder,
      vbuk.gbstk as OverallStatus
}`,
`define view entity ZC_SalesOrderStatus
  as select from vbak
{
  key vbeln as SalesOrder,
      gbstk as OverallStatus
}`,
  '\\bvbuk\\b', '\\bgbstk\\b'),

f('F-022', 'ZC_PriceConditions', 'KONV', 'high', 'confirmed', 'high', 2,
  'CDS view selects from KONV',
  'KONV is replaced by PRCD_ELEMENTS.',
  'Pricing data would be missing in the order cockpit app.',
  'Change the data source.',
`define view entity ZC_PriceConditions
  as select from konv
{
  key knumv, key kposn, key stunr, key zaehk,
      kschl as ConditionType
}`,
`define view entity ZC_PriceConditions
  as select from prcd_elements
{
  key knumv, key kposn, key stunr, key zaehk,
      kschl as ConditionType
}`,
  '\\bkonv\\b', 'prcd_elements'),

f('F-023', 'ZC_StockByMaterial', 'MATNR', 'high', 'confirmed', 'high', 2,
  'Material number cast to 18 characters',
  'The cast shortens the material number inside the view.',
  'Warehouse export would contain wrong material numbers.',
  'Remove the cast.',
`define view entity ZC_StockByMaterial
  as select from mseg
{
  key mblnr, key mjahr, key zeile,
      cast( matnr as abap.char(18) ) as Material
}`,
`define view entity ZC_StockByMaterial
  as select from mseg
{
  key mblnr, key mjahr, key zeile,
      matnr as Material
}`,
  'char\\(18\\)', 'material'),

f('F-024', 'ZCL_SD_ORDER_SERVICE', 'VBUK', 'high', 'confirmed', 'high', 3,
  'Service class reads status from VBUK',
  'The status moved to VBAK.',
  'Order services would report every order as not processed.',
  'Read GBSTK from VBAK.',
`SELECT SINGLE gbstk FROM vbuk
  INTO rv_status
  WHERE vbeln = iv_vbeln.`,
`SELECT SINGLE gbstk FROM vbak
  WHERE vbeln = @iv_vbeln
  INTO @rv_status.`,
  '\\bvbuk\\b', '\\bvbak\\b'),

f('F-025', 'ZMM_STOCK_SNAP', 'MATNR', 'info', 'noaction', 'high', 0,
  'Material field extends automatically',
  'The field uses the SAP data element MATNR, which becomes 40 characters in the conversion.',
  'No functional impact.',
  'No change needed. Check any external system that reads this table.',
  null, null, null, null)
];
