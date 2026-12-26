import { useMemo } from 'react';
import { useQuery } from '@powersync/react';
import { sumOf, useCosts, type CostLine } from '../costs/useCosts';
import { isMeatCost } from '../costs/costTypes';
import { createdSince, dayStart, parseDbTime, toDbTime } from '../lib/dates';

// A meat shop's profit: what was sold, less what was spent (the animals, the
// deliveries, transport, a share of the rent). No kg and no buying price of
// each meat.
//
// Shops that used buying prices before keep the profit of those days: the new
// way starts on the day of the first animal (or delivery) written as a cost. A
// period with days of both kinds adds the two.
export type MeatProfit = {
  loading: boolean;
  started: Date | null; // the day it starts, or null: nothing written yet
  old: { profit: number; known: number; until: string }; // days before it
  sales: number; // from that day on
  spent: { name: string; line: CostLine; amount: number }[]; // daily costs by type, biggest first
  share: number; // of the monthly costs
  profit: number; // all of it
};

export function useMeatProfit(start: string, end: string): MeatProfit {
  const { data: written, isLoading } = useQuery<{ type: string | null; created_at: string }>(
    // (The first of each type: a shop with years of costs reads a few rows.)
    'SELECT type, MIN(datetime(created_at)) AS created_at FROM expenses GROUP BY type',
  );
  const first = written
    .filter((w) => isMeatCost(w.type))
    .map((w) => w.created_at)
    .sort()[0];
  const started = useMemo(() => (first ? dayStart(parseDbTime(first)) : null), [first]);
  const from = started ? toDbTime(started) : null;
  const newWay = from !== null && from < end;
  const oldEnd = !newWay ? end : from > start ? from : start;

  const costs = useCosts(newWay ? oldEnd : start, end);
  const { data: oldRows, isLoading: oldLoading } = useQuery<{ profit: number; known: number }>(
    `SELECT COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit, COUNT(i.unit_cost) AS known
     FROM sales s CROSS JOIN sale_items i ON i.sale_id = s.id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?`,
    [start, oldEnd],
  );
  const old = { ...(oldRows[0] ?? { profit: 0, known: 0 }), until: oldEnd };

  const byType = new Map<string, CostLine[]>();
  for (const line of costs.daily) byType.set(line.typeId, [...(byType.get(line.typeId) ?? []), line]);
  const spent = newWay
    ? [...byType.entries()].map(([name, lines]) => ({ name, line: lines[0], amount: sumOf(lines) })).sort((a, b) => b.amount - a.amount)
    : [];
  return {
    loading: isLoading || oldLoading,
    started,
    old,
    sales: newWay ? costs.sales : 0,
    spent,
    share: newWay ? costs.share : 0,
    profit: Math.round(old.profit) + (newWay ? costs.profit : 0),
  };
}
