@AbapCatalog.sqlViewName: 'ZCPRICECOND'
@EndUserText.label: 'Pricing conditions'
define view ZC_PriceConditions as select from konv
  inner join vbap on vbap.vbeln = konv.knumv
{
  key konv.knumv as ConditionDocument,
  key konv.kposn as Item,
  key konv.kschl as ConditionType,
  cast( vbap.matnr as abap.char(18) ) as ShortMaterial,
  konv.kbetr as Rate
}
