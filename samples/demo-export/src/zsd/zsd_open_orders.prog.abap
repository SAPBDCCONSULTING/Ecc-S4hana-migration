REPORT zsd_open_orders.
TYPES: BEGIN OF ty_order,
         vbeln TYPE vbeln_va,
         erdat TYPE erdat,
         kunnr TYPE kunnr,
         gbstk TYPE gbstk,
       END OF ty_order.
DATA: lt_orders TYPE STANDARD TABLE OF ty_order,
      lo_srv    TYPE REF TO zcl_sd_order_service.

START-OF-SELECTION.
  SELECT a~vbeln a~erdat a~kunnr u~gbstk
    FROM vbak AS a
    INNER JOIN vbuk AS u ON u~vbeln = a~vbeln
    INTO TABLE lt_orders
    WHERE u~gbstk <> 'C'.
  CREATE OBJECT lo_srv.
