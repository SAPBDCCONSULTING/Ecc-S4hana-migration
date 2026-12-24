@AbapCatalog.sqlViewName: 'ZCCOMPCODES'
@EndUserText.label: 'Company code list'
define view ZC_CompanyCodes as select from t001
{
  key t001.bukrs as CompanyCode,
  t001.butxt as CompanyCodeName,
  t001.waers as Currency
}
