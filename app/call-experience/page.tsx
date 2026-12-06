'use client';

import { motion } from 'framer-motion';
import {
  AlertOctagon,
  CheckCircle2,
  ExternalLink,
  Hand,
  Lock,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { BrokerExecutionResult } from '@/lib/brokerExecutor';
import type { GeminiResponsePayload } from '@/lib/geminiClient';
import { SCENARIO_PRESETS } from '@/lib/mockData';
import { useVoxTradeStore } from '@/lib/store';
import type {
  PendingOrderDraft,
  SecurityLayerStatus,
  TradeOrder,
} from '@/lib/types';
import { cn, formatINR } from '@/lib/utils';
import { VoiceAudioEngine } from '@/lib/voiceAudio';

const QUICK_CHIPS = [
  'What is the 52-week low?',
  'What are analysts saying?',
  'Buy 15 shares instead of 20',
  'Why did volume spike?',
];

export default function CallExperiencePage() {
  const activeEvent = useVoxTradeStore((s) => s.activeEvent);
  const activeCallLog = useVoxTradeStore((s) => s.activeCallLog);
  const injectShock = useVoxTradeStore((s) => s.injectShock);
  const answerIncomingCall = useVoxTradeStore((s) => s.answerIncomingCall);

  const startStandaloneCall = () => {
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
    setTimeout(() => {
      answerIncomingCall('simulated_fallback', 240);
    }, 60);
  };

  if (!activeCallLog || !activeEvent) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center px-4 py-20 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
          <PhoneCall className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold text-white">
          No Active Voice Call Session
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-400">
          Trigger a market shock on the Shock Simulator or launch an instant
          TATAMOTORS &lt; ₹120 demo call right here.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button size="lg" onClick={startStandaloneCall}>
            <PhoneCall className="h-4 w-4" />
            Start Instant Demo Call (TATAMOTORS &lt; ₹120)
          </Button>
          <Link href="/audit-log">
            <Button variant="outline" size="lg">
              View Call Audit Log
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return <ActiveCallWorkspace key={activeEvent.id} />;
}

function ActiveCallWorkspace() {
  const stocks = useVoxTradeStore((s) => s.stocks);
  const securityConfig = useVoxTradeStore((s) => s.securityConfig);
  const activeEvent = useVoxTradeStore((s) => s.activeEvent)!;
  const activeCallLog = useVoxTradeStore((s) => s.activeCallLog)!;
  const appendTranscript = useVoxTradeStore((s) => s.appendTranscript);
  const sealTranscriptTurn = useVoxTradeStore((s) => s.sealTranscriptTurn);
  const markLastAiInterrupted = useVoxTradeStore(
    (s) => s.markLastAiInterrupted
  );
  const setCallConnectionMode = useVoxTradeStore(
    (s) => s.setCallConnectionMode
  );
  const recordOrderOnActiveCall = useVoxTradeStore(
    (s) => s.recordOrderOnActiveCall
  );
  const endActiveCall = useVoxTradeStore((s) => s.endActiveCall);

  const activeStock = useMemo(() => {
    return stocks.find((s) => s.symbol === activeEvent.symbol) ?? stocks[0];
  }, [activeEvent.symbol, stocks]);

  const audioRef = useRef<VoiceAudioEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsLiveReadyRef = useRef(false);
  const briefPlayedRef = useRef<string | null>(null);
  const initialCallSnapshotRef = useRef({
    activeEvent,
    activeStock,
    securityConfig,
  });

  const [micOn, setMicOn] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const aiSpeakingRef = useRef(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [loadingReply, setLoadingReply] = useState(false);
  const [waveBars, setWaveBars] = useState<number[]>(() =>
    Array.from({ length: 24 }, () => 0.16)
  );

  // 3-Layer Security State Machine
  const [orderDraft, setOrderDraft] = useState<PendingOrderDraft>(() => ({
    symbol: activeEvent.symbol,
    instrumentKey: activeStock.instrumentKey,
    side: 'BUY',
    qty: activeEvent.suggestedQty,
    limitPrice: activeEvent.suggestedLimitPrice,
  }));

  const [pinInput, setPinInput] = useState('');
  const [guardrail, setGuardrail] = useState<SecurityLayerStatus>({
    layer1Pin: 'pending',
    layer2Readback: 'pending',
    layer3Cap: 'pending',
    pinAttempts: 0,
  });
  const [latestOrder, setLatestOrder] = useState<TradeOrder | null>(null);
  const [brokerMessage, setBrokerMessage] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Call timer
  useEffect(() => {
    const id = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [activeCallLog.id]);

  // Waveform animation loop
  useEffect(() => {
    const id = setInterval(() => {
      if (micOn && audioRef.current) {
        setWaveBars(audioRef.current.getMicLevels(24));
      } else if (aiSpeaking) {
        setWaveBars(
          Array.from({ length: 24 }, () => 0.25 + Math.random() * 0.72)
        );
      } else {
        setWaveBars(Array.from({ length: 24 }, () => 0.14));
      }
    }, 120);
    return () => clearInterval(id);
  }, [micOn, aiSpeaking]);

  const speakAndLogAi = useCallback(
    (text: string) => {
      appendTranscript({ speaker: 'ai', text });
      audioRef.current?.speakFallback(
        text,
        () => {
          aiSpeakingRef.current = true;
          setAiSpeaking(true);
        },
        () => {
          aiSpeakingRef.current = false;
          setAiSpeaking(false);
        }
      );
    },
    [appendTranscript]
  );

  // Connect WebSocket & play 15-second brief once per call session
  useEffect(() => {
    const callId = activeCallLog.id;
    const {
      activeEvent: initialEvent,
      activeStock: initialStock,
      securityConfig: initialSecurity,
    } = initialCallSnapshotRef.current;

    if (!audioRef.current) {
      audioRef.current = new VoiceAudioEngine();
    }

    let disposed = false;
    let briefTriggered = false;
    let wasLive = false;
    let receivedAnyAiOutput = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/gemini-live`);
    wsRef.current = ws;

    const triggerSimulatedBrief = async () => {
      if (
        disposed ||
        briefTriggered ||
        wasLive ||
        receivedAnyAiOutput ||
        briefPlayedRef.current === callId
      ) {
        return;
      }
      briefTriggered = true;
      briefPlayedRef.current = callId;
      try {
        const res = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'brief',
            event: initialEvent,
            stock: initialStock,
          }),
        });
        if (disposed || wasLive || receivedAnyAiOutput) return;
        const data = (await res.json()) as GeminiResponsePayload;
        setCallConnectionMode(data.connectionMode, data.latencyMs);
        speakAndLogAi(data.reply);
      } catch {
        if (disposed || wasLive || receivedAnyAiOutput) return;
        speakAndLogAi(
          `VoxTrade Co-Pilot ready for ${initialEvent.symbol} at ₹${initialEvent.priceAtTrigger.toFixed(2)}. ${initialEvent.briefSummary}`
        );
      }
    };

    ws.onopen = () => {
      if (disposed) {
        ws.close();
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'start',
          event: initialEvent,
          stock: initialStock,
          securityConfig: initialSecurity,
        })
      );
    };

    ws.onmessage = (evt) => {
      if (disposed) return;
      try {
        const msg = JSON.parse(evt.data as string) as {
          type: string;
          mode?: 'gemini_live' | 'simulated_fallback';
          latencyMs?: number;
          data?: string;
          speaker?: 'ai' | 'user';
          text?: string;
          isChunk?: boolean;
          layer?: string;
          verified?: boolean;
          confirmed?: boolean;
          draft?: { symbol: string; qty: number; limitPrice: number };
          result?: BrokerExecutionResult;
        };

        if (msg.type === 'session_ready') {
          const mode = msg.mode ?? 'simulated_fallback';
          if (mode === 'gemini_live') {
            wasLive = true;
            wsLiveReadyRef.current = true;
            briefPlayedRef.current = callId;
          } else {
            wsLiveReadyRef.current = false;
          }
          setCallConnectionMode(mode, msg.latencyMs);
          if (mode === 'simulated_fallback') {
            void triggerSimulatedBrief();
          }
        } else if (msg.type === 'fallback') {
          wsLiveReadyRef.current = false;
          setCallConnectionMode('simulated_fallback');
          if (!wasLive && !receivedAnyAiOutput) {
            void triggerSimulatedBrief();
          } else {
            appendTranscript({
              speaker: 'system',
              text: 'Live audio stream closed; continuing in text/voice Q&A mode.',
            });
          }
        } else if (msg.type === 'audio' && msg.data) {
          receivedAnyAiOutput = true;
          aiSpeakingRef.current = true;
          setAiSpeaking(true);
          audioRef.current?.playPcm24kChunk(msg.data);
        } else if (msg.type === 'turn_complete') {
          sealTranscriptTurn();
          aiSpeakingRef.current = false;
          setAiSpeaking(false);
        } else if (msg.type === 'interrupted') {
          audioRef.current?.interruptPlayback();
          aiSpeakingRef.current = false;
          setAiSpeaking(false);
          markLastAiInterrupted();
        } else if (msg.type === 'transcript' && msg.text && msg.speaker) {
          if (msg.speaker === 'ai') receivedAnyAiOutput = true;
          appendTranscript(
            { speaker: msg.speaker, text: msg.text },
            Boolean(msg.isChunk)
          );
        } else if (msg.type === 'guardrail_event') {
          if (msg.layer === 'layer1') {
            setGuardrail((g) => ({
              ...g,
              layer1Pin: msg.verified ? 'verified' : 'failed',
              pinAttempts: g.pinAttempts + 1,
            }));
          } else if (msg.layer === 'layer2') {
            if (msg.draft) {
              setOrderDraft((d) => ({
                ...d,
                qty: msg.draft!.qty,
                limitPrice: msg.draft!.limitPrice,
              }));
            }
            setGuardrail((g) => ({
              ...g,
              layer2Readback: msg.confirmed ? 'confirmed' : 'rejected',
            }));
          }
        } else if (msg.type === 'order_result' && msg.result) {
          setGuardrail(msg.result.guardrailVerdict);
          setBrokerMessage(msg.result.message);
          if (msg.result.order) {
            setLatestOrder(msg.result.order);
            recordOrderOnActiveCall(msg.result.order);
          }
        }
      } catch {
        // ignore malformed ws frame
      }
    };

    ws.onerror = () => {
      if (disposed) return;
      wsLiveReadyRef.current = false;
      setCallConnectionMode('simulated_fallback');
      if (!wasLive && !receivedAnyAiOutput) {
        void triggerSimulatedBrief();
      }
    };

    ws.onclose = () => {
      wsLiveReadyRef.current = false;
    };

    return () => {
      disposed = true;
      wsLiveReadyRef.current = false;
      ws.close();
      audioRef.current?.dispose();
    };
  }, [
    activeCallLog.id,
    appendTranscript,
    markLastAiInterrupted,
    recordOrderOnActiveCall,
    sealTranscriptTurn,
    setCallConnectionMode,
    speakAndLogAi,
  ]);

  const handleBargeIn = () => {
    audioRef.current?.interruptPlayback();
    setAiSpeaking(false);
    markLastAiInterrupted();
    appendTranscript({
      speaker: 'system',
      text: 'Barge-in triggered: AI audio queue flushed immediately.',
    });
  };

  const toggleMic = async () => {
    if (!audioRef.current) {
      audioRef.current = new VoiceAudioEngine();
    }
    if (micOn) {
      audioRef.current.stopMic();
      setMicOn(false);
      return;
    }

    const ok = await audioRef.current.startMic((base64Pcm) => {
      if (
        wsLiveReadyRef.current &&
        wsRef.current?.readyState === WebSocket.OPEN
      ) {
        wsRef.current.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
      }
    });

    if (!ok) {
      appendTranscript({
        speaker: 'system',
        text: 'Microphone permission unavailable; use quick-chips or typed input below.',
      });
      return;
    }

    if (wsLiveReadyRef.current) {
      // Gemini Live handles natural barge-in via its server-side VAD; do not cut off audio on mic toggle.
      setMicOn(true);
      return;
    }

    // In simulated fallback mode, keep existing speech playing until user speaks,
    // and route spoken voice transcripts via browser SpeechRecognition.
    const srStarted = audioRef.current.startSpeechRecognition({
      onSpeechStart: () => {
        if (aiSpeakingRef.current) {
          handleBargeIn();
        }
      },
      onFinalTranscript: (spokenText) => {
        if (aiSpeakingRef.current) return;
        void sendTextRef.current(spokenText);
      },
    });

    setMicOn(true);
    if (!srStarted) {
      appendTranscript({
        speaker: 'system',
        text: 'Mic waveform active, but browser speech-to-text is unavailable here. Use typed input or quick-chips.',
      });
    }
  };

  const notifyAiOrSpeak = useCallback(
    (text: string) => {
      if (wsLiveReadyRef.current) {
        appendTranscript({ speaker: 'system', text });
      } else {
        speakAndLogAi(text);
      }
    },
    [appendTranscript, speakAndLogAi]
  );

  const handleVerifyPin = (pinToCheck?: string) => {
    const candidate = (pinToCheck ?? pinInput).trim();
    if (candidate === securityConfig.voicePin) {
      setGuardrail((g) => ({
        ...g,
        layer1Pin: 'verified',
        pinAttempts: g.pinAttempts + 1,
        failureReason: undefined,
      }));
      notifyAiOrSpeak(
        `Voice PIN verified. Mandatory readback: ${orderDraft.side} ${orderDraft.qty} shares of ${orderDraft.symbol} at Limit ₹${orderDraft.limitPrice.toFixed(2)}, total notional ₹${(orderDraft.qty * orderDraft.limitPrice).toFixed(2)}. Say YES or click Confirm Readback.`
      );
      return true;
    }

    setGuardrail((g) => ({
      ...g,
      layer1Pin: 'failed',
      pinAttempts: g.pinAttempts + 1,
      failureReason: 'Invalid 4-digit Voice PIN.',
    }));
    notifyAiOrSpeak('Voice PIN rejected by Layer 1 Guardrail. Please try again.');
    return false;
  };

  const handleReadbackConfirm = (confirmed: boolean) => {
    if (guardrail.layer1Pin !== 'verified') return;
    if (confirmed) {
      setGuardrail((g) => ({
        ...g,
        layer2Readback: 'confirmed',
        failureReason: undefined,
      }));
      appendTranscript({ speaker: 'user', text: 'YES — Readback confirmed.' });
    } else {
      setGuardrail((g) => ({
        ...g,
        layer2Readback: 'rejected',
        failureReason: 'Cancelled at Layer 2 verbal readback.',
      }));
      notifyAiOrSpeak('Order cancelled at Layer 2 readback.');
    }
  };

  const handleExecuteOrder = async (overrideReadbackConfirmed?: boolean) => {
    if (!activeEvent) return;
    setSubmittingOrder(true);
    setBrokerMessage(null);

    try {
      const res = await fetch('/api/broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: orderDraft.symbol,
          instrumentKey: orderDraft.instrumentKey,
          side: orderDraft.side,
          qty: orderDraft.qty,
          limitPrice: orderDraft.limitPrice,
          ltp: activeStock.ltp,
          brokerId: securityConfig.brokerId,
          tradingMode: securityConfig.tradingMode,
          pin: pinInput || (guardrail.layer1Pin === 'verified' ? securityConfig.voicePin : ''),
          expectedPin: securityConfig.voicePin,
          readbackConfirmed:
            overrideReadbackConfirmed ??
            (!securityConfig.requireVerbalReadback ||
              guardrail.layer2Readback === 'confirmed'),
          dailyExposureCap: securityConfig.dailyExposureCap,
          usedDailyExposure: securityConfig.usedDailyExposure,
          maxSlippagePct: securityConfig.maxSlippagePct,
        }),
      });

      const data = (await res.json()) as BrokerExecutionResult;
      setGuardrail(data.guardrailVerdict);
      setBrokerMessage(data.message);

      if (data.order) {
        setLatestOrder(data.order);
        recordOrderOnActiveCall(data.order);
      }

      notifyAiOrSpeak(data.message);
    } catch {
      setBrokerMessage('Network error contacting /api/broker.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const sendTextMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || !activeEvent) return;

    handleBargeIn();
    setChatInput('');
    appendTranscript({ speaker: 'user', text });

    if (
      wsLiveReadyRef.current &&
      activeCallLog?.connectionMode === 'gemini_live' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return;
    }

    setLoadingReply(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'qa',
          event: activeEvent,
          stock: activeStock,
          allStocks: stocks,
          question: text,
          draft: orderDraft,
          securityState: {
            pinVerified: guardrail.layer1Pin === 'verified',
            readbackConfirmed: guardrail.layer2Readback === 'confirmed',
            expectedPin: securityConfig.voicePin,
            remainingCap: Math.max(
              0,
              securityConfig.dailyExposureCap - securityConfig.usedDailyExposure
            ),
            maxSlippagePct: securityConfig.maxSlippagePct,
            brokerId: securityConfig.brokerId,
          },
        }),
      });

      const data = (await res.json()) as GeminiResponsePayload;

      if (data.updatedDraft) {
        setOrderDraft(data.updatedDraft);
        setGuardrail((g) => ({ ...g, layer2Readback: 'pending' }));
      }

      if (data.detectedIntent?.type === 'pin_attempt' && data.detectedIntent.pin) {
        setPinInput(data.detectedIntent.pin);
        const ok = data.detectedIntent.pin === securityConfig.voicePin;
        setGuardrail((g) => ({
          ...g,
          layer1Pin: ok ? 'verified' : 'failed',
          pinAttempts: g.pinAttempts + 1,
        }));
      } else if (data.detectedIntent?.type === 'readback_yes') {
        setGuardrail((g) => ({ ...g, layer2Readback: 'confirmed' }));
        setLoadingReply(false);
        await handleExecuteOrder(true);
        return;
      } else if (data.detectedIntent?.type === 'readback_no') {
        setGuardrail((g) => ({ ...g, layer2Readback: 'rejected' }));
      }

      speakAndLogAi(data.reply);
    } catch {
      speakAndLogAi('Unable to reach /api/gemini. Please retry.');
    } finally {
      setLoadingReply(false);
    }
  };

  const sendTextRef = useRef(sendTextMessage);
  useEffect(() => {
    sendTextRef.current = sendTextMessage;
  });

  const remainingCap = Math.max(
    0,
    securityConfig.dailyExposureCap - securityConfig.usedDailyExposure
  );
  const notionalValue = orderDraft.qty * orderDraft.limitPrice;
  const capExceeded = notionalValue > remainingCap;

  const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
  const secs = String(callSeconds % 60).padStart(2, '0');

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Top Active Call Telemetry Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-slate-900/90 px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-3 w-3 rounded-full bg-emerald-400 animate-pulse" />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-white">
                ACTIVE CALL • {activeEvent.symbol}
              </span>
              <Badge
                variant={
                  activeCallLog.connectionMode === 'gemini_live'
                    ? 'emerald'
                    : 'amber'
                }
              >
                <Radio className="h-3 w-3" />
                {activeCallLog.connectionMode === 'gemini_live'
                  ? 'Gemini Live 24kHz'
                  : 'Simulated Voice + Grounding'}
              </Badge>
              <Badge variant="cyan">{activeCallLog.latencyMs}ms RTT</Badge>
            </div>
            <p className="text-xs text-slate-400">
              {activeEvent.triggerLabel} • LTP {formatINR(activeStock.ltp)} (
              {activeEvent.volumeRatio}x Vol)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
            {mins}:{secs}
          </span>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              audioRef.current?.dispose();
              wsRef.current?.close();
              endActiveCall(callSeconds);
            }}
          >
            <PhoneOff className="h-3.5 w-3.5" />
            End Call
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Live Voice Controls, Waveform & Transcript */}
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardContent className="p-5">
              {/* Waveform + Controls */}
              <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-950/75 p-4 sm:flex-row">
                <div className="flex h-12 items-center gap-1">
                  {waveBars.map((level, i) => (
                    <motion.div
                      key={i}
                      animate={{ height: `${Math.round(level * 44)}px` }}
                      transition={{ duration: 0.1 }}
                      className={cn(
                        'w-1.5 rounded-full',
                        micOn
                          ? 'bg-sky-400'
                          : aiSpeaking
                          ? 'bg-emerald-400'
                          : 'bg-slate-700'
                      )}
                    />
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={micOn ? 'default' : 'outline'}
                    size="sm"
                    onClick={toggleMic}
                  >
                    {micOn ? (
                      <>
                        <Mic className="h-3.5 w-3.5" /> Mic Live (16kHz)
                      </>
                    ) : (
                      <>
                        <MicOff className="h-3.5 w-3.5" /> Enable Mic
                      </>
                    )}
                  </Button>

                  <Button
                    variant="amber"
                    size="sm"
                    onClick={handleBargeIn}
                    title="Interrupt AI immediately (Barge-In)"
                  >
                    <Hand className="h-3.5 w-3.5" />
                    Barge-In
                  </Button>
                </div>
              </div>

              {/* Transcript Feed */}
              <div className="mt-4 h-72 space-y-3 overflow-y-auto rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
                {activeCallLog.transcript.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      'flex flex-col gap-1 rounded-xl px-3.5 py-2.5 text-xs',
                      entry.speaker === 'ai'
                        ? 'bg-slate-900/95 border border-emerald-500/20 text-slate-100'
                        : entry.speaker === 'user'
                        ? 'ml-auto max-w-[85%] bg-sky-500/15 border border-sky-500/30 text-sky-100'
                        : 'bg-amber-500/10 border border-amber-500/25 text-amber-200'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                      <span className="uppercase">
                        {entry.speaker === 'ai'
                          ? 'VoxTrade Co-Pilot'
                          : entry.speaker === 'user'
                          ? 'You'
                          : 'System'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {entry.interrupted && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                            INTERRUPTED
                          </span>
                        )}
                        <span>{entry.timestamp}</span>
                      </div>
                    </div>
                    <p className="leading-relaxed">{entry.text}</p>
                  </div>
                ))}
                {loadingReply && (
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                    Grounding response...
                  </div>
                )}
              </div>

              {/* Quick Chips */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void sendTextMessage(chip)}
                    className="rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1 text-[11px] text-slate-300 transition-colors hover:border-emerald-500/50 hover:text-white cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Typed Fallback Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendTextMessage(chatInput);
                }}
                className="mt-3 flex gap-2"
              >
                <Input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder='Speak or type (e.g. "Buy 15 shares instead of 20" or PIN "4829")...'
                />
                <Button type="submit" disabled={!chatInput.trim() || loadingReply}>
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Grounded Citations */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Volume2 className="h-4 w-4 text-sky-400" />
                Grounded Context Sources
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {activeEvent.citations.map((c, idx) => (
                <a
                  key={idx}
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs transition-colors hover:border-slate-700"
                >
                  <div>
                    <p className="font-medium text-slate-200">{c.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {c.source} • {c.publishedAt}
                    </p>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                </a>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Right: 3-Layer Security State Machine */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="border-emerald-500/25">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  3-Layer Security State Machine
                </CardTitle>
                <Badge variant="cyan">
                  {securityConfig.brokerId.toUpperCase()} Sandbox
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Complete Layers 1 -&gt; 2 -&gt; 3 to call place_limit_order()
              </p>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Order Draft Controls */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-white">
                    {orderDraft.side} {orderDraft.symbol} (LIMIT)
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    LTP {formatINR(activeStock.ltp)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      Quantity (Shares)
                    </label>
                    <Input
                      type="number"
                      min="1"
                      value={orderDraft.qty}
                      onChange={(e) => {
                        const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
                        setOrderDraft((d) => ({ ...d, qty }));
                        setGuardrail((g) => ({
                          ...g,
                          layer2Readback: 'pending',
                        }));
                      }}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      Limit Price (₹)
                    </label>
                    <Input
                      type="number"
                      step="0.05"
                      min="1"
                      value={orderDraft.limitPrice}
                      onChange={(e) => {
                        const limitPrice = Math.max(
                          1,
                          parseFloat(e.target.value) || 1
                        );
                        setOrderDraft((d) => ({ ...d, limitPrice }));
                        setGuardrail((g) => ({
                          ...g,
                          layer2Readback: 'pending',
                        }));
                      }}
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-xs font-mono">
                  <span className="text-slate-400">Order Notional:</span>
                  <span
                    className={
                      capExceeded
                        ? 'font-bold text-rose-400'
                        : 'font-bold text-emerald-300'
                    }
                  >
                    {formatINR(notionalValue)}
                  </span>
                </div>
              </div>

              {/* Layer 1: Voice PIN */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Lock className="h-3.5 w-3.5 text-emerald-400" />
                    Layer 1: Voice PIN Verification
                  </span>
                  <Badge
                    variant={
                      guardrail.layer1Pin === 'verified'
                        ? 'emerald'
                        : guardrail.layer1Pin === 'failed'
                        ? 'crimson'
                        : 'default'
                    }
                  >
                    {guardrail.layer1Pin.toUpperCase()}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Input
                    maxLength={4}
                    type="password"
                    value={pinInput}
                    onChange={(e) =>
                      setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder={`Enter PIN (default ${securityConfig.voicePin})`}
                    className="font-mono tracking-widest"
                  />
                  <Button
                    variant="secondary"
                    onClick={() => handleVerifyPin()}
                    disabled={pinInput.length < 4}
                  >
                    Verify PIN
                  </Button>
                </div>
              </div>

              {/* Layer 2: Mandatory Verbal Readback */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
                    Layer 2: Mandatory Readback
                  </span>
                  <Badge
                    variant={
                      guardrail.layer2Readback === 'confirmed'
                        ? 'emerald'
                        : guardrail.layer2Readback === 'rejected'
                        ? 'crimson'
                        : 'default'
                    }
                  >
                    {guardrail.layer2Readback.toUpperCase()}
                  </Badge>
                </div>
                <p className="rounded-lg bg-slate-950/80 p-2.5 font-mono text-[11px] text-slate-300">
                  &quot;Confirm {orderDraft.side} {orderDraft.qty} shares of{' '}
                  {orderDraft.symbol} at Limit ₹
                  {orderDraft.limitPrice.toFixed(2)} (Notional{' '}
                  {formatINR(notionalValue)})?&quot;
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={guardrail.layer1Pin !== 'verified'}
                    onClick={() => handleReadbackConfirm(false)}
                  >
                    Cancel Order
                  </Button>
                  <Button
                    size="sm"
                    disabled={guardrail.layer1Pin !== 'verified'}
                    onClick={() => handleReadbackConfirm(true)}
                  >
                    Say &quot;YES&quot; / Confirm
                  </Button>
                </div>
              </div>

              {/* Layer 3: Cap & Execute */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <AlertOctagon className="h-3.5 w-3.5 text-amber-400" />
                    Layer 3: Exposure Cap &amp; Slippage
                  </span>
                  <Badge
                    variant={
                      guardrail.layer3Cap === 'passed'
                        ? 'emerald'
                        : guardrail.layer3Cap === 'blocked'
                        ? 'crimson'
                        : capExceeded
                        ? 'amber'
                        : 'default'
                    }
                  >
                    {guardrail.layer3Cap !== 'pending'
                      ? guardrail.layer3Cap.toUpperCase()
                      : capExceeded
                      ? 'EXCEEDS CAP'
                      : 'READY'}
                  </Badge>
                </div>

                <div className="flex justify-between text-[11px] font-mono text-slate-400">
                  <span>Remaining Daily Cap:</span>
                  <span className="text-slate-200">
                    {formatINR(remainingCap)}
                  </span>
                </div>

                <Button
                  size="lg"
                  className="w-full"
                  disabled={submittingOrder}
                  onClick={() => void handleExecuteOrder()}
                >
                  {submittingOrder
                    ? 'Routing via 3-Layer Guardrail...'
                    : 'Execute place_limit_order()'}
                </Button>
              </div>

              {/* Execution / Block Verdict */}
              {brokerMessage && (
                <div
                  className={cn(
                    'rounded-xl border p-4 text-xs',
                    latestOrder?.status === 'FILLED'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  )}
                >
                  <p className="font-semibold">{brokerMessage}</p>
                  {latestOrder && (
                    <div className="mt-2 grid grid-cols-2 gap-1 font-mono text-[11px] text-slate-300">
                      <span>Order ID: {latestOrder.brokerOrderId}</span>
                      <span>Status: {latestOrder.status}</span>
                      {latestOrder.status === 'FILLED' && (
                        <>
                          <span>
                            Exec Price: {formatINR(latestOrder.executedPrice)}
                          </span>
                          <span>Slippage: {latestOrder.slippagePct}%</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
