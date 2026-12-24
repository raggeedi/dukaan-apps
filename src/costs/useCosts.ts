import { useQuery } from '@powersync/react';
import { useCostTypes } from './costActions';
import { daysBetween, findType, monthStart, monthlyShare, typeIdOf, type CostType } from './costTypes';
import { createdSince, dayStart, parseDbTime, toDbTime } from '../lib/dates';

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

export type CostLine = CostRow & { typeId: string; costType: CostType | undefined; monthly: boolean };

const COST_COLUMNS = `e.id, e.type, e.note, e.amount, e.qty, e.unit_price, e.paid_to, e.paid_by, e.created_at,
  e.photo IS NOT NULL AS has_photo, st.name AS staff_name`;

// Each cost with its type. A type this phone doesn't know (made on another
// phone by an older version, not here yet) counts as Other, a daily cost.
export function withTypes(rows: CostRow[], types: CostType[]): CostLine[] {
  return rows.map((r) => {
    const wanted = typeIdOf(r.type, r.note);
    const costType = findType(types, wanted) ?? types.find((ty) => ty.id === 'other');
    return { ...r, typeId: costType?.id ?? 'other', costType, monthly: !!costType?.monthly };
  });
}

// Cash or mobile money (MTN MoMo, Airtel Money, a bank ...). A cost written
// as owed by an older version is not paid yet, so it is neither.
export const paidInCash = (l: { paid_by: string | null }) => (l.paid_by ?? 'cash') === 'cash';
export const paidByMobile = (l: { paid_by: string | null }) => !paidInCash(l) && l.paid_by !== 'owed';
export const sumOf = (list: { amount: number }[]) => list.reduce((total, l) => total + l.amount, 0);

// A restaurant's costs and profit for one period, worked out from this
// phone's data (so it works offline):
//
//   profit = sales − daily costs − the period's share of the monthly costs
//
// Each day carries its month's monthly costs ÷ the days in that month (see
// monthlyShare). Dishes have no cost: the money spent is what counts.
export function useCosts(start: string, end: string) {
  const { types } = useCostTypes();
  const { data: totals } = useQuery<{ sales: number }>(
    `SELECT COALESCE(SUM(total), 0) AS sales FROM sales WHERE ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [start, end],
  );
  const { data: rows } = useQuery<CostRow>(
    `SELECT ${COST_COLUMNS} FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id
     WHERE datetime(e.created_at) >= ? AND datetime(e.created_at) < ?
     ORDER BY julianday(e.created_at) DESC`,
    [start, end],
  );

  // The days of the period, up to the end of today (not days still to come).
  const from = parseDbTime(start);
  const tomorrow = dayStart(new Date(), 1);
  const to = end.startsWith('9999') ? tomorrow : new Date(Math.min(parseDbTime(end).getTime(), tomorrow.getTime()));
  const days = daysBetween(from, to);
  // Every cost in the months those days are in, for the monthly share.
  const { data: monthRows } = useQuery<CostRow>(
    `SELECT ${COST_COLUMNS} FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id
     WHERE datetime(e.created_at) >= ? AND datetime(e.created_at) < ?`,
    [toDbTime(monthStart(from)), toDbTime(monthStart(days[days.length - 1] ?? from, 1))],
  );

  const lines = withTypes(rows, types);
  const daily = lines.filter((l) => !l.monthly);
  const monthlyPaid = withTypes(monthRows, types).filter((l) => l.monthly);
  const sales = totals[0]?.sales ?? 0;
  const dailyTotal = sumOf(daily);
  const share = monthlyShare(monthlyPaid, days);
  const profit = sales - dailyTotal - share;

  return {
    types,
    lines,
    daily,
    sales,
    dailyTotal,
    dailyCash: sumOf(daily.filter(paidInCash)),
    dailyMobile: sumOf(daily.filter(paidByMobile)),
    monthlyPaid, // in the months of the period, for "2,280,000 this month"
    share,
    days: days.length,
    spent: dailyTotal + share, // what comes off the profit
    profit,
  };
}
