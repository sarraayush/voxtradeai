'use client';

import { motion } from 'framer-motion';
import {
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Lock,
  PhoneCall,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SCENARIO_PRESETS } from '@/lib/mockData';
import { useVoxTradeStore } from '@/lib/store';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: '24/7 NSE Trigger Watch',
    desc: 'Set price, % dip, or 10-day volume spike rules across NSE equities with sub-second evaluation.',
    icon: Radar,
  },
  {
    step: '02',
    title: 'Proactive Smartphone Call',
    desc: 'Breaches ring an in-app VoIP modal with GSM tone, caller ID, and latency telemetry.',
    icon: PhoneCall,
  },
  {
    step: '03',
    title: '15s Grounded Voice Brief',
    desc: 'Gemini Live API streams 24kHz native voice with Google Search citations and barge-in Q&A.',
    icon: AudioLines,
  },
  {
    step: '04',
    title: '3-Layer Guardrail Execution',
    desc: 'Voice PIN -> Verbal Readback -> Exposure Cap & Slippage check before Upstox Sandbox fill.',
    icon: ShieldCheck,
  },
];

export default function HomePage() {
  const injectShock = useVoxTradeStore((s) => s.injectShock);
  const stocks = useVoxTradeStore((s) => s.stocks);

  const launchInstantDemoCall = () => {
    const preset = SCENARIO_PRESETS[0];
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

  return (
    <div className="grid-bg relative overflow-hidden">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[44rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-[120px]" />

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
        {/* Hero */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="grid items-center gap-10 lg:grid-cols-12"
        >
          <div className="lg:col-span-7">
            <Badge variant="emerald" className="mb-4 px-3 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              Gemini Live API • Proactive NSE Voice Co-Pilot
            </Badge>

            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
              Your market moves.{' '}
              <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-sky-400 bg-clip-text text-transparent">
                Your AI calls you.
              </span>
            </h1>

            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              VoxTrade AI turns passive NSE price alerts into an interactive,
              full-duplex voice call. Get a grounded 15-second context brief,
              distinguish healthy dips from falling knives, and execute
              limit orders protected by a strict 3-layer security state machine.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={launchInstantDemoCall}>
                <PhoneCall className="h-4 w-4" />
                Ring Instant Demo Call
              </Button>

              <Link href="/dashboard">
                <Button variant="outline" size="lg">
                  Open Watchlist & Rules
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>

              <Link href="/simulator">
                <Button variant="secondary" size="lg">
                  <Zap className="h-4 w-4 text-amber-400" />
                  Market Shock Simulator
                </Button>
              </Link>
            </div>

            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-slate-800/80 pt-6">
              <div>
                <p className="font-mono text-2xl font-bold text-white tabular-nums">
                  16 / 24 kHz
                </p>
                <p className="text-xs text-slate-400">
                  Full-Duplex PCM Audio
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
                  &lt; 300 ms
                </p>
                <p className="text-xs text-slate-400">
                  Barge-In Turn Latency
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold text-sky-400 tabular-nums">
                  3 Layers
                </p>
                <p className="text-xs text-slate-400">
                  PIN • Readback • Cap
                </p>
              </div>
            </div>
          </div>

          {/* Live Ticker Preview Card */}
          <div className="lg:col-span-5">
            <Card className="overflow-hidden border-slate-700/70">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                  <span className="font-mono text-xs font-semibold text-slate-200">
                    NSE LIVE PULSE
                  </span>
                </div>
                <Badge variant="cyan">8 Equities Armed</Badge>
              </div>
              <CardContent className="p-4 space-y-2.5">
                {stocks.slice(0, 5).map((stock) => {
                  const pct =
                    ((stock.ltp - stock.prevClose) / stock.prevClose) * 100;
                  const up = pct >= 0;
                  return (
                    <div
                      key={stock.symbol}
                      className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="font-mono text-sm font-semibold text-white">
                          {stock.symbol}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {stock.sector} •{' '}
                          {(stock.volume / stock.avgVolume10d).toFixed(2)}x Vol
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-sm font-semibold text-white">
                          ₹{stock.ltp.toFixed(2)}
                        </p>
                        <p
                          className={
                            up ? 'text-xs text-emerald-400' : 'text-xs text-rose-400'
                          }
                        >
                          {up ? '+' : ''}
                          {pct.toFixed(2)}%
                        </p>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </motion.section>

        {/* 4-Step Workflow */}
        <section className="mt-14">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-white">
                End-to-End Voice Execution Architecture
              </h2>
              <p className="text-sm text-slate-400">
                Built for sub-second situational awareness without staring at charts.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} className="border-slate-800/80">
                  <CardContent className="p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-500">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-white">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      {item.desc}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* 3-Layer Security Strip */}
        <section className="mt-10">
          <Card className="border-emerald-500/20 bg-gradient-to-r from-slate-900/95 via-emerald-950/20 to-slate-900/95">
            <CardContent className="grid gap-6 p-6 md:grid-cols-3">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <h4 className="text-sm font-semibold text-white">
                    Layer 1: Voice PIN Auth
                  </h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Every order tool call requires your 4-digit Voice PIN (default
                    4829) verified server-side before readback.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
                <div>
                  <h4 className="text-sm font-semibold text-white">
                    Layer 2: Mandatory Readback
                  </h4>
                  <p className="mt-1 text-xs text-slate-400">
                    The AI reads back symbol, quantity, and limit price. Execution is
                    blocked (422) until explicit YES confirmation.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                <div>
                  <h4 className="text-sm font-semibold text-white">
                    Layer 3: Cap & Slippage Guard
                  </h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Hard daily exposure limit (₹50,000) and max slippage tolerance
                    (0.5%) enforced before Upstox Sandbox routing.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
