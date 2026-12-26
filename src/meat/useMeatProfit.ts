import { useMemo } from 'react';
import { useQuery } from '@powersync/react';
import { sumOf, useCosts, type CostLine } from '../costs/useCosts';
import { hasBuyingPrice, isMeatCost } from '../costs/costTypes';
import { createdSince, dayStart, parseDbTime, toDbTime } from '../lib/dates';
import { NO_COST_SQL } from '../sales/noCost';
import { isCounted } from './noStock';

// A meat shop's profit, for a shop that sells in two ways (see noStock.ts):
//
//   chicken, fish, milk: selling price − buying price, as in every shop
//   goat, beef, camel:   what was sold − what the animals and the rest cost
//
// Each item is in one of the two, so nothing is taken off twice.
//
// Shops that used buying prices for goat before keep the profit of those days:
// the second way starts on the day of the first animal written as a cost. A
// shop that sells no such meat starts with the first cost it writes (transport,
// rent ...).
export type MeatProfit = {
  loading: boolean;
  byDay: boolean; // only chicken, fish and milk: every day has its own profit
  started: Date | null; // the day the costs start to count, or null: nothing written yet
  old: { profit: number; known: number; until: string }; // goat, beef ... on the days before it
  counted: { profit: number; known: number; noCost: number }; // chicken, fish, milk; noCost: sold without a buying price
  sales: number; // goat, beef ... from that day on
  spent: { name: string; line: CostLine; amount: number }[]; // daily costs by type, biggest first
  share: number; // of the monthly costs
  leftOut: number; // chicken, fish or milk written as a cost: their buying price counts instead
  profit: number; // all of it
};

type Sold = {
  name: string | null;
  category: string | null;
  sales_new: number;
  profit_old: number;
  known_old: number;
  profit: number;
  known: number;
  unknown_qty: number;
};

export function useMeatProfit(start: string, end: string): MeatProfit {
  const { data: written, isLoading } = useQuery<{ type: string | null; created_at: string }>(
    // (The first of each type: a shop with years of costs reads a few rows.)
    'SELECT type, MIN(datetime(created_at)) AS created_at FROM expenses GROUP BY type',
  );
  const { data: products, isLoading: productsLoading } = useQuery<{ name: string | null; category: string | null }>(
    'SELECT name, category FROM products WHERE archived_at IS NULL',
  );
  const firstOf = (list: typeof written) => list.map((w) => w.created_at).sort()[0];
  const firstAnimal = firstOf(written.filter((w) => isMeatCost(w.type)));
  const byDay = !firstAnimal && products.length > 0 && products.every(isCounted);
  const first = firstAnimal ?? (byDay ? firstOf(written.filter((w) => !hasBuyingPrice(w.type))) : undefined);
  const started = useMemo(() => (first ? dayStart(parseDbTime(first)) : null), [first]);
  const from = started ? toDbTime(started) : null;
  const newWay = from !== null && from < end;
  const oldEnd = !newWay ? end : from > start ? from : start;

  const costs = useCosts(newWay ? oldEnd : start, end);
  const { data: sold, isLoading: soldLoading } = useQuery<Sold>(
    `SELECT p.name, p.category,
            SUM(CASE WHEN datetime(s.created_at) >= ? THEN i.qty * i.unit_price ELSE 0 END) AS sales_new,
            COALESCE(SUM(CASE WHEN datetime(s.created_at) < ? THEN i.qty * (i.unit_price - i.unit_cost) END), 0) AS profit_old,
            COUNT(CASE WHEN datetime(s.created_at) < ? THEN i.unit_cost END) AS known_old,
            COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit,
            COUNT(i.unit_cost) AS known,
            ${NO_COST_SQL} AS unknown_qty
     FROM sales s CROSS JOIN sale_items i ON i.sale_id = s.id LEFT JOIN products p ON p.id = i.product_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY i.product_id`,
    [oldEnd, oldEnd, oldEnd, start, end],
  );
  const add = (rows: Sold[], pick: (r: Sold) => number) => rows.reduce((sum, r) => sum + pick(r), 0);
  const withStock = sold.filter(isCounted);
  const without = sold.filter((r) => !isCounted(r));
  const old = { profit: add(without, (r) => r.profit_old), known: add(without, (r) => r.known_old), until: oldEnd };
  const counted = { profit: add(withStock, (r) => r.profit), known: add(withStock, (r) => r.known), noCost: add(withStock, (r) => r.unknown_qty) };

  const byType = new Map<string, CostLine[]>();
  const taken = newWay ? costs.daily.filter((l) => !hasBuyingPrice(l.typeId)) : [];
  for (const line of taken) byType.set(line.typeId, [...(byType.get(line.typeId) ?? []), line]);
  const spent = [...byType.entries()].map(([name, lines]) => ({ name, line: lines[0], amount: sumOf(lines) })).sort((a, b) => b.amount - a.amount);
  const sales = newWay ? costs.sales - Math.round(add(withStock, (r) => r.sales_new)) : 0;
  const share = newWay ? costs.share : 0;
  return {
    loading: isLoading || productsLoading || soldLoading,
    byDay,
    started,
    old,
    counted,
    sales,
    spent,
    share,
    leftOut: sumOf(costs.daily.filter((l) => hasBuyingPrice(l.typeId))),
    profit: Math.round(old.profit + counted.profit) + sales - sumOf(taken) - share,
  };
}
