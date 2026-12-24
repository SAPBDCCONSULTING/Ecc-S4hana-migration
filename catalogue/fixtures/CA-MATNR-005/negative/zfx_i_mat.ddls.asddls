@AbapCatalog.sqlViewName: 'ZFXIMAT'
@EndUserText.label: 'Material'
define view ZFX_I_Mat as select from mara
{
  key mara.matnr,
  cast( mara.mtart as abap.char(4) ) as MaterialType
}
