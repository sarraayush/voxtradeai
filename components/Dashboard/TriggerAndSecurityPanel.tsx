'use client';

import {
  BellPlus,
  Building2,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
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
import { Switch } from '@/components/ui/switch';
import { useVoxTradeStore } from '@/lib/store';
import type { BrokerId, TriggerConditionType } from '@/lib/types';
import { formatINR } from '@/lib/utils';

export function TriggerAndSecurityPanel() {
  const stocks = useVoxTradeStore((s) => s.stocks);
  const triggers = useVoxTradeStore((s) => s.triggers);
  const securityConfig = useVoxTradeStore((s) => s.securityConfig);
  const addTrigger = useVoxTradeStore((s) => s.addTrigger);
  const toggleTrigger = useVoxTradeStore((s) => s.toggleTrigger);
  const deleteTrigger = useVoxTradeStore((s) => s.deleteTrigger);
  const updateSecurityConfig = useVoxTradeStore((s) => s.updateSecurityConfig);

  const [symbol, setSymbol] = useState('TATAMOTORS');
  const [conditionType, setConditionType] =
    useState<TriggerConditionType>('price_below');
  const [threshold, setThreshold] = useState('120');
  const [suggestedQty, setSuggestedQty] = useState('20');

  const handleCreateTrigger = (e: React.FormEvent) => {
    e.preventDefault();
    const numThreshold = parseFloat(threshold);
    const numQty = parseInt(suggestedQty, 10);
    if (!Number.isFinite(numThreshold) || numThreshold <= 0) return;
    if (!Number.isFinite(numQty) || numQty <= 0) return;

    const labelMap: Record<TriggerConditionType, string> = {
      price_below: `${symbol} < ₹${numThreshold}`,
      price_above: `${symbol} > ₹${numThreshold}`,
      percent_drop: `${symbol} Drop > ${numThreshold}% in 15m`,
      volume_spike: `${symbol} Volume > ${numThreshold}x 10-day avg`,
    };

    addTrigger({
      symbol,
      conditionType,
      threshold: numThreshold,
      timeframeMinutes: conditionType === 'percent_drop' ? 15 : undefined,
      suggestedQty: numQty,
      suggestedOrderType: 'LIMIT',
      enabled: true,
      label: labelMap[conditionType],
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* No-code Trigger Builder + Armed Rules */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <BellPlus className="h-4 w-4 text-emerald-400" />
              No-Code Trigger Builder
            </CardTitle>
            <Badge variant="emerald">{triggers.filter((t) => t.enabled).length} Armed</Badge>
          </div>
          <p className="text-xs text-slate-400">
            Breaches automatically ring the In-App VoIP Incoming Call Modal
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={handleCreateTrigger} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                NSE Equity
              </label>
              <Select value={symbol} onValueChange={setSymbol}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stocks.map((s) => (
                    <SelectItem key={s.symbol} value={s.symbol}>
                      {s.symbol} (₹{s.ltp.toFixed(2)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Condition Type
              </label>
              <Select
                value={conditionType}
                onValueChange={(v) =>
                  setConditionType(v as TriggerConditionType)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="price_below">Target Price Breach (&lt; ₹)</SelectItem>
                  <SelectItem value="price_above">Breakout Price (&gt; ₹)</SelectItem>
                  <SelectItem value="percent_drop">Percentage Dip (%)</SelectItem>
                  <SelectItem value="volume_spike">Volume Spike Ratio (x)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Threshold Value
              </label>
              <Input
                type="number"
                step="0.1"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Suggested Limit Qty
              </label>
              <Input
                type="number"
                min="1"
                value={suggestedQty}
                onChange={(e) => setSuggestedQty(e.target.value)}
              />
            </div>

            <Button type="submit" className="sm:col-span-2">
              <BellPlus className="h-4 w-4" />
              Arm Voice Call Trigger
            </Button>
          </form>

          {/* Existing rules */}
          <div className="space-y-2">
            {triggers.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5"
              >
                <div className="min-w-0 pr-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-white">
                      {rule.label}
                    </span>
                    {rule.triggeredCount > 0 && (
                      <Badge variant="amber" className="text-[10px]">
                        Fired {rule.triggeredCount}x
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Suggested: BUY {rule.suggestedQty} {rule.symbol} LIMIT
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={() => toggleTrigger(rule.id)}
                  />
                  <button
                    type="button"
                    onClick={() => deleteTrigger(rule.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400 cursor-pointer"
                    aria-label="Delete trigger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Broker & 3-Layer Security Settings */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              3-Layer Security & Broker Config
            </CardTitle>
            <Badge
              variant={
                securityConfig.tradingMode === 'sandbox' ? 'cyan' : 'amber'
              }
            >
              {securityConfig.tradingMode === 'sandbox'
                ? 'Paper / Sandbox'
                : 'Live Test Mode'}
            </Badge>
          </div>
          <p className="text-xs text-slate-400">
            Enforced server-side inside /api/broker before routing orders
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Broker & Trading Mode */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Building2 className="h-3.5 w-3.5" />
                Execution Broker
              </label>
              <Select
                value={securityConfig.brokerId}
                onValueChange={(v) =>
                  updateSecurityConfig({ brokerId: v as BrokerId })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="upstox">Upstox Sandbox (v3)</SelectItem>
                  <SelectItem value="dhan">DhanHQ Sandbox</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Lock className="h-3.5 w-3.5" />
                Layer 1: 4-Digit Voice PIN
              </label>
              <Input
                maxLength={4}
                value={securityConfig.voicePin}
                onChange={(e) =>
                  updateSecurityConfig({
                    voicePin: e.target.value.replace(/\D/g, '').slice(0, 4),
                  })
                }
                className="font-mono tracking-widest"
              />
            </div>
          </div>

          {/* Exposure Cap Slider */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">
                Layer 3: Hard Daily Exposure Cap
              </span>
              <span className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                {formatINR(securityConfig.dailyExposureCap, 0)}
              </span>
            </div>
            <Slider
              value={[securityConfig.dailyExposureCap]}
              min={5000}
              max={200000}
              step={5000}
              onValueChange={([val]) =>
                updateSecurityConfig({ dailyExposureCap: val })
              }
            />
            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
              <span>
                Used Today: {formatINR(securityConfig.usedDailyExposure, 0)}
              </span>
              <span>
                Remaining:{' '}
                {formatINR(
                  Math.max(
                    0,
                    securityConfig.dailyExposureCap -
                      securityConfig.usedDailyExposure
                  ),
                  0
                )}
              </span>
            </div>
          </div>

          {/* Slippage Tolerance Slider */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">
                Layer 3: Max Adverse Slippage Guard
              </span>
              <span className="font-mono text-sm font-bold text-sky-400 tabular-nums">
                {securityConfig.maxSlippagePct.toFixed(2)}%
              </span>
            </div>
            <Slider
              value={[securityConfig.maxSlippagePct]}
              min={0.1}
              max={3.0}
              step={0.1}
              onValueChange={([val]) =>
                updateSecurityConfig({ maxSlippagePct: Number(val.toFixed(1)) })
              }
            />
          </div>

          {/* Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
              <div>
                <p className="text-xs font-medium text-white">
                  Layer 2: Mandatory Verbal Readback
                </p>
                <p className="text-[11px] text-slate-400">
                  Requires explicit &quot;YES&quot; confirmation before routing
                </p>
              </div>
              <Switch
                checked={securityConfig.requireVerbalReadback}
                onCheckedChange={(checked) =>
                  updateSecurityConfig({ requireVerbalReadback: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
              <div>
                <p className="text-xs font-medium text-white">
                  Live Test Mode Tagging
                </p>
                <p className="text-[11px] text-slate-400">
                  Toggle between Paper Sandbox and Live Test audit tags
                </p>
              </div>
              <Switch
                checked={securityConfig.tradingMode === 'live_test'}
                onCheckedChange={(checked) =>
                  updateSecurityConfig({
                    tradingMode: checked ? 'live_test' : 'sandbox',
                  })
                }
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
