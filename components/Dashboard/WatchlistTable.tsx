'use client';

import { Search, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useVoxTradeStore } from '@/lib/store';
import type { Stock } from '@/lib/types';
import { cn, formatCompactNumber, formatINR } from '@/lib/utils';

function MiniSparkline({ data, positive }: { data: number[]; positive: boolean }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 72;
  const h = 24;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} className="overflow-visible">
      <polyline
        fill="none"
        stroke={positive ? '#10b981' : '#f43f5e'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function WatchlistTable({
  onSelectSymbol,
  selectedSymbol,
}: {
  onSelectSymbol?: (stock: Stock) => void;
  selectedSymbol?: string;
}) {
  const stocks = useVoxTradeStore((s) => s.stocks);
  const triggers = useVoxTradeStore((s) => s.triggers);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return stocks;
    return stocks.filter(
      (s) =>
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q)
    );
  }, [stocks, query]);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>NSE Live Watchlist</CardTitle>
          <p className="text-xs text-slate-400">
            Real-time mock NSE feed with 10-day average volume baselines & 52W ranges
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol or sector..."
            className="pl-9"
          />
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0 pb-2">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-y border-slate-800/80 bg-slate-900/50 text-[11px] uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3">Symbol</th>
              <th className="px-3 py-3 text-right">LTP</th>
              <th className="px-3 py-3 text-right">Change</th>
              <th className="px-3 py-3">Trend</th>
              <th className="px-3 py-3 text-right">Vol / 10d Avg</th>
              <th className="px-3 py-3 text-right">Support / 52W</th>
              <th className="px-5 py-3 text-right">Armed Rules</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filtered.map((stock) => {
              const pct =
                ((stock.ltp - stock.prevClose) / stock.prevClose) * 100;
              const positive = pct >= 0;
              const volRatio = stock.volume / stock.avgVolume10d;
              const armedCount = triggers.filter(
                (t) => t.symbol === stock.symbol && t.enabled
              ).length;

              return (
                <tr
                  key={stock.symbol}
                  onClick={() => onSelectSymbol?.(stock)}
                  className={cn(
                    'transition-colors hover:bg-slate-800/40',
                    onSelectSymbol && 'cursor-pointer',
                    selectedSymbol === stock.symbol && 'bg-emerald-500/10'
                  )}
                >
                  <td className="px-5 py-3.5">
                    <div className="font-mono text-sm font-semibold text-white">
                      {stock.symbol}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {stock.name} • {stock.sector}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono text-sm font-semibold tabular-nums text-white">
                    {formatINR(stock.ltp)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium',
                        positive
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      )}
                    >
                      {positive ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {positive ? '+' : ''}
                      {pct.toFixed(2)}%
                    </span>
                  </td>
                  <td className="px-3 py-3.5">
                    <MiniSparkline data={stock.history} positive={positive} />
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums">
                    <div className="text-slate-200">
                      {formatCompactNumber(stock.volume)}
                    </div>
                    <Badge
                      variant={volRatio >= 2 ? 'amber' : 'default'}
                      className="mt-0.5 text-[10px]"
                    >
                      {volRatio.toFixed(2)}x avg
                    </Badge>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums">
                    <div className="text-sky-300">
                      Sup ₹{stock.supportLevel.toFixed(0)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      ₹{stock.week52Low.toFixed(0)} – ₹
                      {stock.week52High.toFixed(0)}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {armedCount > 0 ? (
                      <Badge variant="emerald">{armedCount} active</Badge>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
