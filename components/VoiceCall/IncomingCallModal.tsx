'use client';

import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  PhoneCall,
  PhoneOff,
  Radio,
  ShieldCheck,
  TrendingDown,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useVoxTradeStore } from '@/lib/store';
import { formatINR } from '@/lib/utils';
import { RingtoneController } from '@/lib/voiceAudio';

export function IncomingCallModal() {
  const router = useRouter();
  const incomingCallOpen = useVoxTradeStore((s) => s.incomingCallOpen);
  const activeEvent = useVoxTradeStore((s) => s.activeEvent);
  const answerIncomingCall = useVoxTradeStore((s) => s.answerIncomingCall);
  const declineIncomingCall = useVoxTradeStore((s) => s.declineIncomingCall);
  const ringtoneRef = useRef<RingtoneController | null>(null);
  const [latencyMs, setLatencyMs] = useState(248);

  useEffect(() => {
    if (incomingCallOpen && activeEvent) {
      if (!ringtoneRef.current) {
        ringtoneRef.current = new RingtoneController();
      }
      ringtoneRef.current.start();

      fetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: activeEvent.symbol,
          eventId: activeEvent.id,
        }),
      })
        .then((r) => r.json())
        .then((d: { estimatedLatencyMs?: number }) => {
          if (d?.estimatedLatencyMs) setLatencyMs(d.estimatedLatencyMs);
        })
        .catch(() => {});
    } else {
      ringtoneRef.current?.stop();
    }

    return () => {
      ringtoneRef.current?.stop();
    };
  }, [incomingCallOpen, activeEvent]);

  const handleAnswer = () => {
    ringtoneRef.current?.stop();
    answerIncomingCall('simulated_fallback', latencyMs);
    router.push('/call-experience');
  };

  const handleDecline = () => {
    ringtoneRef.current?.stop();
    declineIncomingCall();
  };

  return (
    <AnimatePresence>
      {incomingCallOpen && activeEvent && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.9, y: 24 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.92, y: 20 }}
            transition={{ type: 'spring', damping: 24, stiffness: 280 }}
            className="relative w-full max-w-sm overflow-hidden rounded-[2.25rem] border border-slate-700/70 bg-gradient-to-b from-slate-900 via-[#0a101f] to-slate-950 p-6 shadow-[0_32px_90px_-15px_rgba(16,185,129,0.35)]"
          >
            {/* Smartphone status notch */}
            <div className="mb-5 flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5 font-mono">
                <Radio className="h-3 w-3 animate-pulse text-emerald-400" />
                VoIP HD • 16/24kHz
              </span>
              <Badge variant="emerald" className="px-2 py-0.5 text-[10px]">
                <Activity className="h-2.5 w-2.5" />
                {latencyMs}ms RTT
              </Badge>
            </div>

            {/* Caller Identity + Pulse */}
            <div className="flex flex-col items-center text-center">
              <div className="relative mb-5 flex h-24 w-24 items-center justify-center">
                <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-emerald-400/50" />
                <span
                  className="animate-pulse-ring absolute inset-0 rounded-full border border-emerald-400/30"
                  style={{ animationDelay: '0.6s' }}
                />
                <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500/30 to-sky-500/20 ring-2 ring-emerald-400/60">
                  <PhoneCall className="h-9 w-9 animate-bounce text-emerald-300" />
                </div>
              </div>

              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-400">
                Incoming Market Alert Call
              </p>
              <h2 className="mt-1 text-xl font-bold text-white">
                VoxTrade AI Co-Pilot
              </h2>
              <p className="text-xs text-slate-400">
                NSE Trigger Breach • Grounded Brief Ready
              </p>
            </div>

            {/* Trigger summary card */}
            <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-bold text-white">
                    {activeEvent.symbol}
                  </span>
                  <Badge
                    variant={
                      activeEvent.scenario === 'falling_knife'
                        ? 'crimson'
                        : 'amber'
                    }
                  >
                    <TrendingDown className="h-3 w-3" />
                    {activeEvent.percentChange >= 0 ? '+' : ''}
                    {activeEvent.percentChange}%
                  </Badge>
                </div>
                <span className="font-mono text-base font-semibold tabular-nums text-white">
                  {formatINR(activeEvent.priceAtTrigger)}
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400">
                <span className="truncate pr-2">{activeEvent.triggerLabel}</span>
                <span className="shrink-0 font-mono text-sky-300">
                  {activeEvent.volumeRatio}x Vol
                </span>
              </div>

              <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-300">
                {activeEvent.briefHeadline}
              </p>
            </div>

            {/* Live mini waveform */}
            <div className="mt-4 flex h-7 items-center justify-center gap-1">
              {Array.from({ length: 18 }).map((_, idx) => (
                <span
                  key={idx}
                  className="animate-wave-bar h-full w-1 rounded-full bg-emerald-400/75"
                  style={{
                    animationDelay: `${(idx % 6) * 0.12}s`,
                    opacity: 0.45 + (idx % 4) * 0.15,
                  }}
                />
              ))}
            </div>

            {/* Security notice */}
            <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              3-Layer PIN + Readback + Cap Guardrail Armed
            </div>

            {/* Answer / Decline buttons */}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button
                variant="destructive"
                size="lg"
                onClick={handleDecline}
                className="rounded-2xl font-semibold"
              >
                <PhoneOff className="h-4 w-4" />
                Decline
              </Button>
              <Button
                variant="default"
                size="lg"
                onClick={handleAnswer}
                className="rounded-2xl font-semibold"
              >
                <PhoneCall className="h-4 w-4" />
                Answer
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
