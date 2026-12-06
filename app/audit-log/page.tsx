'use client';

import {
  CheckCircle2,
  ExternalLink,
  FileText,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useVoxTradeStore } from '@/lib/store';
import { formatINR } from '@/lib/utils';

export default function AuditLogPage() {
  const callLogs = useVoxTradeStore((s) => s.callLogs);
  const [modeFilter, setModeFilter] = useState<'all' | 'sandbox' | 'live_test'>(
    'all'
  );

  const filteredLogs = useMemo(() => {
    if (modeFilter === 'all') return callLogs;
    return callLogs.filter((c) => c.tradingMode === modeFilter);
  }, [callLogs, modeFilter]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Call Audit Log &amp; Execution Receipts
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Immutable call transcripts, Google Search citations, and 3-layer guardrail verdicts.
          </p>
        </div>

        <Tabs
          value={modeFilter}
          onValueChange={(v) =>
            setModeFilter(v as 'all' | 'sandbox' | 'live_test')
          }
        >
          <TabsList>
            <TabsTrigger value="all">All Calls ({callLogs.length})</TabsTrigger>
            <TabsTrigger value="sandbox">Paper / Sandbox</TabsTrigger>
            <TabsTrigger value="live_test">Live Test</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {filteredLogs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-400">
            No calls recorded for this mode yet. Trigger a shock in the Shock Simulator to generate a full call audit entry.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {filteredLogs.map((log) => (
            <Card key={log.id} className="overflow-hidden">
              <CardHeader className="border-b border-slate-800/80 bg-slate-900/50">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                      <PhoneCall className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <span className="font-mono">{log.symbol}</span>
                        <Badge
                          variant={
                            log.status === 'completed'
                              ? 'emerald'
                              : log.status === 'declined'
                              ? 'amber'
                              : 'default'
                          }
                        >
                          {log.status.toUpperCase()}
                        </Badge>
                        <Badge variant="cyan">
                          {log.tradingMode === 'sandbox'
                            ? 'Paper / Sandbox'
                            : 'Live Test'}
                        </Badge>
                      </CardTitle>
                      <p className="text-xs text-slate-400">
                        {log.triggerLabel} • Duration {log.durationSec}s •{' '}
                        {log.latencyMs}ms latency
                      </p>
                    </div>
                  </div>

                  <span className="font-mono text-xs text-slate-400">
                    {new Date(log.startedAt).toLocaleString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                    })}{' '}
                    IST
                  </span>
                </div>
              </CardHeader>

              <CardContent className="grid gap-6 p-5 lg:grid-cols-12">
                {/* Transcript */}
                <div className="space-y-2.5 lg:col-span-7">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <FileText className="h-3.5 w-3.5" />
                    Timestamped Voice Transcript
                  </h4>
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                    {log.transcript.map((tr) => (
                      <div key={tr.id} className="text-xs">
                        <span className="font-mono text-[11px] text-slate-500">
                          [{tr.timestamp}]
                        </span>{' '}
                        <span
                          className={
                            tr.speaker === 'ai'
                              ? 'font-semibold text-emerald-400'
                              : tr.speaker === 'user'
                              ? 'font-semibold text-sky-300'
                              : 'font-semibold text-amber-300'
                          }
                        >
                          {tr.speaker.toUpperCase()}:
                        </span>{' '}
                        <span className="text-slate-200">{tr.text}</span>
                      </div>
                    ))}
                  </div>

                  {/* Citations */}
                  {log.citations.length > 0 && (
                    <div className="pt-1">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Grounded News Sources
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {log.citations.map((c, idx) => (
                          <a
                            key={idx}
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-sky-300 hover:border-sky-500/40"
                          >
                            {c.source}: {c.title.slice(0, 42)}...
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Order Receipt + Guardrails */}
                <div className="space-y-3 lg:col-span-5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Broker Execution &amp; Guardrail Verdict
                  </h4>
                  {log.order ? (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-bold text-white">
                          {log.order.brokerOrderId}
                        </span>
                        <Badge
                          variant={
                            log.order.status === 'FILLED'
                              ? 'emerald'
                              : 'crimson'
                          }
                        >
                          {log.order.status === 'FILLED' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <ShieldAlert className="h-3 w-3" />
                          )}
                          {log.order.status}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                        <div className="rounded-lg bg-slate-900 p-2">
                          <span className="block text-[10px] text-slate-400">
                            Limit Price
                          </span>
                          <span className="text-slate-100">
                            {formatINR(log.order.limitPrice)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-slate-900 p-2">
                          <span className="block text-[10px] text-slate-400">
                            Executed Price
                          </span>
                          <span className="text-emerald-300">
                            {log.order.executedPrice > 0
                              ? formatINR(log.order.executedPrice)
                              : '—'}
                          </span>
                        </div>
                        <div className="rounded-lg bg-slate-900 p-2">
                          <span className="block text-[10px] text-slate-400">
                            Qty / Notional
                          </span>
                          <span className="text-slate-100">
                            {log.order.qty} •{' '}
                            {formatINR(log.order.notionalValue, 0)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-slate-900 p-2">
                          <span className="block text-[10px] text-slate-400">
                            Slippage
                          </span>
                          <span className="text-sky-300">
                            {log.order.slippagePct}%
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Badge
                          variant={
                            log.order.guardrailVerdict.layer1Pin === 'verified'
                              ? 'emerald'
                              : 'crimson'
                          }
                        >
                          L1 PIN: {log.order.guardrailVerdict.layer1Pin}
                        </Badge>
                        <Badge
                          variant={
                            log.order.guardrailVerdict.layer2Readback ===
                            'confirmed'
                              ? 'emerald'
                              : 'crimson'
                          }
                        >
                          L2 Readback:{' '}
                          {log.order.guardrailVerdict.layer2Readback}
                        </Badge>
                        <Badge
                          variant={
                            log.order.guardrailVerdict.layer3Cap === 'passed'
                              ? 'emerald'
                              : 'crimson'
                          }
                        >
                          L3 Cap: {log.order.guardrailVerdict.layer3Cap}
                        </Badge>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                      No order routed during this call session.
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
