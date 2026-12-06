'use client';

import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Flame,
  PhoneCall,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { SCENARIO_PRESETS } from '@/lib/mockData';
import { useVoxTradeStore } from '@/lib/store';
import type { ScenarioKind } from '@/lib/types';
import { formatINR } from '@/lib/utils';

function AnimatedPriceChart({
  history,
  threshold,
  symbol,
}: {
  history: number[];
  threshold?: number;
  symbol: string;
}) {
  const width = 640;
  const height = 220;
  const pad = 22;

  const allValues = threshold ? [...history, threshold] : history;
  const min = Math.min(...allValues) * 0.996;
  const max = Math.max(...allValues) * 1.004;
  const range = max - min || 1;

  const toY = (v: number) =>
    height - pad - ((v - min) / range) * (height - pad * 2);
  const toX = (i: number) =>
    pad + (i / Math.max(1, history.length - 1)) * (width - pad * 2);

  const polyline = history
    .map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`)
    .join(' ');
  const areaPath =
    history.length > 1
      ? `M ${toX(0)},${height - pad} L ${history
          .map((v, i) => `${toX(i)},${toY(v)}`)
          .join(' L ')} L ${toX(history.length - 1)},${height - pad} Z`
      : '';

  const latest = history[history.length - 1] ?? 0;
  const first = history[0] ?? latest;
  const isDrop = latest < first;
  const strokeColor = isDrop ? '#f43f5e' : '#10b981';

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/80 p-4">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-mono font-semibold text-slate-300">
          {symbol} INTRADAY TICK STREAM
        </span>
        <span className="font-mono font-bold tabular-nums text-white">
          LTP {formatINR(latest)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full overflow-visible"
      >
        <defs>
          <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {threshold !== undefined && (
          <g>
            <line
              x1={pad}
              x2={width - pad}
              y1={toY(threshold)}
              y2={toY(threshold)}
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            <text
              x={width - pad}
              y={toY(threshold) - 6}
              textAnchor="end"
              fill="#fbbf24"
              fontSize="11"
              fontFamily="monospace"
            >
              Trigger ₹{threshold.toFixed(2)}
            </text>
          </g>
        )}

        {areaPath && <path d={areaPath} fill="url(#chartFill)" />}

        {polyline && (
          <motion.polyline
            initial={false}
            animate={{ opacity: 1 }}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polyline}
          />
        )}

        {history.length > 0 && (
          <circle
            cx={toX(history.length - 1)}
            cy={toY(latest)}
            r="5"
            fill={strokeColor}
            stroke="#06090f"
            strokeWidth="2"
          />
        )}
      </svg>
    </div>
  );
}

export default function SimulatorPage() {
  const stocks = useVoxTradeStore((s) => s.stocks);
  const triggers = useVoxTradeStore((s) => s.triggers);
  const injectShock = useVoxTradeStore((s) => s.injectShock);

  const [selectedSymbol, setSelectedSymbol] = useState('TATAMOTORS');
  const [scenario, setScenario] = useState<ScenarioKind>('healthy_dip');
  const [dropPct, setDropPct] = useState(3.8);
  const [volumeMult, setVolumeMult] = useState(1.6);

  const activeStock = useMemo(
    () => stocks.find((s) => s.symbol === selectedSymbol) ?? stocks[0],
    [stocks, selectedSymbol]
  );

  const matchingTrigger = useMemo(
    () =>
      triggers.find(
        (t) =>
          t.symbol === activeStock.symbol &&
          t.enabled &&
          (t.conditionType === 'price_below' || t.conditionType === 'price_above')
      ),
    [triggers, activeStock.symbol]
  );

  const handlePresetShock = (presetId: string) => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedSymbol(preset.symbol);
    setScenario(preset.scenario);
    setDropPct(preset.dropPct);
    setVolumeMult(preset.volumeMultiplier);

    injectShock({
      symbol: preset.symbol,
      scenario: preset.scenario,
      dropPct: preset.dropPct,
      targetPrice: preset.targetPrice,
      volumeMultiplier: preset.volumeMultiplier,
      briefHeadline: preset.briefHeadline,
      briefSummary: preset.briefSummary,
      citations: preset.citations,
    });
  };

  const handleCustomShock = () => {
    injectShock({
      symbol: selectedSymbol,
      scenario,
      dropPct,
      volumeMultiplier: volumeMult,
    });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            24/7 Market Shock Simulator
          </h1>
          <Badge variant="amber">Demo-Ready Trigger Engine</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Inject deterministic NSE price/volume shocks anytime (even outside market hours) to ring the Incoming VoIP Call Modal.
        </p>
      </div>

      {/* One-Click Presets */}
      <div className="grid gap-4 md:grid-cols-2">
        {SCENARIO_PRESETS.map((preset) => {
          const isCrash = preset.scenario === 'falling_knife';
          return (
            <Card
              key={preset.id}
              className={
                isCrash
                  ? 'border-rose-500/30 bg-rose-950/15'
                  : 'border-emerald-500/30 bg-emerald-950/15'
              }
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <Badge variant={isCrash ? 'crimson' : 'emerald'}>
                    {isCrash ? (
                      <Flame className="h-3 w-3" />
                    ) : (
                      <TrendingDown className="h-3 w-3" />
                    )}
                    {preset.symbol}
                  </Badge>
                  <span className="font-mono text-xs text-slate-400">
                    Target ₹{preset.targetPrice.toFixed(2)} •{' '}
                    {preset.volumeMultiplier}x Vol
                  </span>
                </div>
                <CardTitle className="mt-2">{preset.title}</CardTitle>
                <p className="text-xs text-slate-300">{preset.subtitle}</p>
              </CardHeader>
              <CardContent>
                <Button
                  variant={isCrash ? 'destructive' : 'default'}
                  className="w-full"
                  onClick={() => handlePresetShock(preset.id)}
                >
                  <PhoneCall className="h-4 w-4" />
                  Trigger {preset.title} &amp; Ring Call
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Live Animated Chart + Custom Shock Injector */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AnimatedPriceChart
            history={activeStock.history}
            threshold={matchingTrigger?.threshold}
            symbol={activeStock.symbol}
          />
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <p className="text-[11px] text-slate-400">Support Shelf</p>
              <p className="font-mono text-sm font-semibold text-sky-300">
                {formatINR(activeStock.supportLevel)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <p className="text-[11px] text-slate-400">Vol vs 10D Avg</p>
              <p className="font-mono text-sm font-semibold text-amber-300">
                {(activeStock.volume / activeStock.avgVolume10d).toFixed(2)}x
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <p className="text-[11px] text-slate-400">52W Low / High</p>
              <p className="font-mono text-xs font-semibold text-slate-200">
                ₹{activeStock.week52Low.toFixed(0)} / ₹
                {activeStock.week52High.toFixed(0)}
              </p>
            </div>
          </div>
        </div>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400" />
              Custom Shock Injector
            </CardTitle>
            <p className="text-xs text-slate-400">
              Test any equity with custom drawdown &amp; volume spikes
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Target NSE Equity
              </label>
              <Select value={selectedSymbol} onValueChange={setSelectedSymbol}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stocks.map((s) => (
                    <SelectItem key={s.symbol} value={s.symbol}>
                      {s.symbol} — {formatINR(s.ltp)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Scenario Classification
              </label>
              <Select
                value={scenario}
                onValueChange={(v) => setScenario(v as ScenarioKind)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="healthy_dip">
                    Healthy Dip (Support Intact)
                  </SelectItem>
                  <SelectItem value="falling_knife">
                    Falling Knife / Panic Crash
                  </SelectItem>
                  <SelectItem value="custom_shock">
                    Custom Volatility Spike
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-400">Intraday Drop (%)</span>
                <span className="font-mono font-bold text-rose-400">
                  -{dropPct.toFixed(1)}%
                </span>
              </div>
              <Slider
                value={[dropPct]}
                min={1}
                max={15}
                step={0.2}
                onValueChange={([v]) => setDropPct(Number(v.toFixed(1)))}
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-400">Volume Spike Ratio</span>
                <span className="font-mono font-bold text-amber-300">
                  {volumeMult.toFixed(1)}x 10d avg
                </span>
              </div>
              <Input
                type="number"
                step="0.1"
                min="0.5"
                max="10"
                value={volumeMult}
                onChange={(e) =>
                  setVolumeMult(Math.max(0.5, parseFloat(e.target.value) || 1))
                }
              />
            </div>

            <Button
              variant="amber"
              className="w-full"
              onClick={handleCustomShock}
            >
              <AlertTriangle className="h-4 w-4" />
              Inject Shock &amp; Ring Call
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
