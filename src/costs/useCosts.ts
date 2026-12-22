import { useQuery } from '@powersync/react';
import { useFoodLost } from '../restaurant/PayLater';
import { useCostTypes } from './costActions';
import { daysIn, isSpread, monthlyShare, typeIdOf, type CostType } from './costTypes';

export type CostRow = {
  id: string;
  type: string | null;
  note: string | null;
  amount: number;
  qty: number | null;
  unit_price: number | null;
  paid_to: string | null;
  paid_by: string | null;
  has_photo: number;
  created_at: string;
  staff_name: string | null;
};

export type CostLine = CostRow & { typeId: string; costType: CostType | undefined };

// Everything about a restaurant's costs and profit for one period, worked out
// from this phone's data (so it works offline):
//
//   profit = sales − food cost (from the dish costs on the Menu)
//                  − food cooked but not paid for
//                  − costs written down (not food, not spread monthly ones)
//                  − the period's share of the monthly costs (rent, staff pay ...)
//
// Food bought at the market is already in the dish costs, so it is not taken
// off twice: it is shown next to the menu's food cost as a check instead.
export function useCosts(start: string, end: string) {
  const { types } = useCostTypes();
  const { data: totals } = useQuery<{ sales: number; food: number }>(
    `SELECT (SELECT COALESCE(SUM(total), 0) FROM sales WHERE datetime(created_at) >= ? AND datetime(created_at) < ?) AS sales,
            (SELECT COALESCE(SUM(i.qty * i.unit_cost), 0) FROM sale_items i JOIN sales s ON s.id = i.sale_id
             WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?) AS food`,
    [start, end, start, end],
  );
  const { data: rows } = useQuery<CostRow>(
    `SELECT e.id, e.type, e.note, e.amount, e.qty, e.unit_price, e.paid_to, e.paid_by, e.created_at,
            e.photo IS NOT NULL AS has_photo, st.name AS staff_name
     FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id
     WHERE datetime(e.created_at) >= ? AND datetime(e.created_at) < ?
     ORDER BY julianday(e.created_at) DESC`,
    [start, end],
  );
  const lost = useFoodLost(start, end);

  const lines: CostLine[] = rows.map((r) => {
    const typeId = typeIdOf(r.type, r.note);
    return { ...r, typeId, costType: types.find((ty) => ty.id === typeId) };
  });
  const sum = (list: CostLine[]) => list.reduce((total, l) => total + l.amount, 0);
  const sales = totals[0]?.sales ?? 0;
  const food = Math.round(totals[0]?.food ?? 0);
  const spent = sum(lines);
  const foodBought = sum(lines.filter((l) => l.costType?.food));
  const spreadPaid = sum(lines.filter((l) => !l.costType?.food && isSpread(l.costType)));
  const counted = spent - foodBought - spreadPaid;
  const days = daysIn(start, end);
  const share = monthlyShare(types, days);
  const cashSpent = sum(lines.filter((l) => l.paid_by === 'cash'));
  const profit = sales - food - lost - counted - share;

  // Totals per type, biggest first, for "Where the money went".
  const byType = types
    .map((ty) => ({ type: ty, amount: sum(lines.filter((l) => l.typeId === ty.id)) }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  return { types, lines, sales, food, lost, spent, foodBought, spreadPaid, counted, share, days, cashSpent, profit, byType };
}
