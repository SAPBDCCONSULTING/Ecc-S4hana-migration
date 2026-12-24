@AbapCatalog.sqlViewName: 'ZFXIMAT18'
@EndUserText.label: 'Material short'
define view ZFX_I_Mat18 as select from mara
{
  key cast( mara.matnr as abap.char(18) ) as ShortMaterial,
  mara.mtart
}
