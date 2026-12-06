'use client';

import { Pause, Play, RotateCcw } from 'lucide-react';
import { TriggerAndSecurityPanel } from '@/components/Dashboard/TriggerAndSecurityPanel';
import { WatchlistTable } from '@/components/Dashboard/WatchlistTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useVoxTradeStore } from '@/lib/store';

export default function DashboardPage() {
  const marketRunning = useVoxTradeStore((s) => s.marketRunning);
  const setMarketRunning = useVoxTradeStore((s) => s.setMarketRunning);
  const resetDemoState = useVoxTradeStore((s) => s.resetDemoState);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              NSE Watchlist & Guardrail Console
            </h1>
            <Badge variant={marketRunning ? 'emerald' : 'amber'}>
              {marketRunning ? 'Live Ticking (2.5s)' : 'Paused'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Configure proactive trigger rules, broker sandbox routing, and your 3-layer security guardrails.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMarketRunning(!marketRunning)}
          >
            {marketRunning ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause Ticks
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Resume Ticks
              </>
            )}
          </Button>
          <Button variant="ghost" size="sm" onClick={resetDemoState}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
          </Button>
        </div>
      </div>

      <WatchlistTable />
      <TriggerAndSecurityPanel />
    </div>
  );
}
