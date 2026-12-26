import { MEASURED_SQL } from '../lib/units';
import { tn } from '../i18n/i18n';

// Items sold without a buying price are not in the profit. How many (SQL over
// sale_items i and products p): pieces one by one, a kg / metre / yard / litre
// line counts as 1.
export const NO_COST_SQL = `COALESCE(SUM(CASE WHEN i.unit_cost IS NULL
  THEN (CASE WHEN p.unit IN ${MEASURED_SQL} THEN (CASE WHEN i.qty < 0 THEN -1 ELSE 1 END) ELSE i.qty END) ELSE 0 END), 0)`;

// A meat shop has a Meat tab in place of Stock.
export const meatNoCostText = (n: number) =>
  tn(
    n,
    '{n} item of chicken, fish or milk sold had no buying price, so it is not in the profit. Add one on the Meat tab.',
    '{n} items of chicken, fish or milk sold had no buying price, so they are not in the profit. Add one on the Meat tab.',
  );
export const noCostText = (n: number) =>
  tn(
    n,
    '{n} item sold had no buying price, so it is not in the profit. Add one on the Stock tab.',
    '{n} items sold had no buying price, so they are not in the profit. Add one on the Stock tab.',
  );
