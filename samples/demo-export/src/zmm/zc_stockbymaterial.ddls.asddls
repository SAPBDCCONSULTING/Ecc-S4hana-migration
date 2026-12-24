@AbapCatalog.sqlViewName: 'ZCSTOCKMAT'
@EndUserText.label: 'Stock by material'
define view ZC_StockByMaterial as select from mseg
{
  key mseg.matnr as Material,
  key mseg.werks as Plant,
  sum( mseg.menge ) as Quantity
}
group by mseg.matnr, mseg.werks
