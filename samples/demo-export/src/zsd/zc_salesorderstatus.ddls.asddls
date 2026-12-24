@AbapCatalog.sqlViewName: 'ZCSOSTATUS'
@EndUserText.label: 'Order status for the cockpit'
define view ZC_SalesOrderStatus as select from vbak
  inner join vbuk on vbuk.vbeln = vbak.vbeln
{
  key vbak.vbeln as SalesOrder,
  vbak.kunnr as SoldToParty,
  vbuk.gbstk as OverallStatus
}
