// For the tests: which barcodes are shared between shops. The phone
// (barcodeNames.ts) and the online database must give the same answers.
export const BARCODE_CASES: [code: string, key: string | null, why: string][] = [
  ['5449000000996', '05449000000996', 'a normal product'],
  [' 5449000000996 ', '05449000000996', 'spaces around it'],
  ['036000291452', '00036000291452', '12 digits'],
  ['0036000291452', '00036000291452', 'the same packet read as 13 digits'],
  ['96385074', '00000096385074', 'a small packet, 8 digits'],
  ['15449000000993', '15449000000993', 'a carton, 14 digits'],
  ['5449000000995', null, 'wrong check digit'],
  ['2000000000008', null, 'a shop\u2019s own label'],
  ['0200000000004', null, 'printed by a scale'],
  ['9900000000004', null, 'a coupon'],
  ['0000000000000', null, 'only zeros'],
  ['12345', null, 'too short'],
  ['ABC-123', null, 'letters'],
  ['', null, 'empty'],
];
