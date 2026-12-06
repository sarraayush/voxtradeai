'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  INITIAL_CALL_LOGS,
  INITIAL_SECURITY_CONFIG,
  INITIAL_STOCKS,
  INITIAL_TRIGGERS,
  SCENARIO_PRESETS,
} from './mockData';
import type {
  CallLog,
  MarketEvent,
  NewsCitation,
  ScenarioKind,
  SecurityConfig,
  Stock,
  TradeOrder,
  TranscriptEntry,
  TriggerRule,
} from './types';
import { formatISTTime } from './utils';

export interface ShockPayload {
  symbol: string;
  scenario: ScenarioKind;
  dropPct?: number;
  targetPrice?: number;
  volumeMultiplier?: number;
  briefHeadline?: string;
  briefSummary?: string;
  citations?: NewsCitation[];
}

interface VoxTradeState {
  stocks: Stock[];
  triggers: TriggerRule[];
  securityConfig: SecurityConfig;
  activeEvent: MarketEvent | null;
  incomingCallOpen: boolean;
  activeCallLog: CallLog | null;
  callLogs: CallLog[];
  marketRunning: boolean;
  lastTickAt: string;

  setMarketRunning: (running: boolean) => void;
  tickMarket: () => void;
  injectShock: (payload: ShockPayload) => MarketEvent | null;
  addTrigger: (
    rule: Omit<TriggerRule, 'id' | 'triggeredCount' | 'lastTriggeredAt'>
  ) => void;
  toggleTrigger: (id: string) => void;
  deleteTrigger: (id: string) => void;
  updateSecurityConfig: (patch: Partial<SecurityConfig>) => void;
  answerIncomingCall: (
    connectionMode?: 'gemini_live' | 'simulated_fallback',
    latencyMs?: number
  ) => void;
  declineIncomingCall: () => void;
  appendTranscript: (
    entry: Omit<TranscriptEntry, 'id' | 'timestamp'>,
    mergeWithLastSameSpeaker?: boolean
  ) => void;
  sealTranscriptTurn: () => void;
  markLastAiInterrupted: () => void;
  setCallConnectionMode: (
    mode: 'gemini_live' | 'simulated_fallback',
    latencyMs?: number
  ) => void;
  recordOrderOnActiveCall: (order: TradeOrder) => void;
  endActiveCall: (durationSec: number) => void;
  clearIncomingModal: () => void;
  resetDemoState: () => void;
}

function checkTriggerBreach(stock: Stock, rule: TriggerRule): boolean {
  if (!rule.enabled || rule.symbol !== stock.symbol) return false;
  const pctDrop = ((stock.prevClose - stock.ltp) / stock.prevClose) * 100;
  const volRatio = stock.volume / stock.avgVolume10d;

  switch (rule.conditionType) {
    case 'price_below':
      return stock.ltp <= rule.threshold;
    case 'price_above':
      return stock.ltp >= rule.threshold;
    case 'percent_drop':
      return pctDrop >= rule.threshold;
    case 'volume_spike':
      return volRatio >= rule.threshold;
    default:
      return false;
  }
}

function buildMarketEvent(
  stock: Stock,
  rule: TriggerRule,
  scenario: ScenarioKind,
  custom?: Partial<ShockPayload>
): MarketEvent {
  const pctChange = Number(
    (((stock.ltp - stock.prevClose) / stock.prevClose) * 100).toFixed(2)
  );
  const volumeRatio = Number((stock.volume / stock.avgVolume10d).toFixed(2));
  const preset = SCENARIO_PRESETS.find(
    (p) => p.symbol === stock.symbol && p.scenario === scenario
  );

  const briefHeadline =
    custom?.briefHeadline ??
    preset?.briefHeadline ??
    `${stock.symbol} triggered "${rule.label}" at ₹${stock.ltp.toFixed(2)} (${pctChange >= 0 ? '+' : ''}${pctChange}%)`;

  const briefSummary =
    custom?.briefSummary ??
    preset?.briefSummary ??
    (scenario === 'falling_knife'
      ? `${stock.name} experienced an aggressive sell-off to ₹${stock.ltp.toFixed(2)} (${pctChange}%) on ${volumeRatio}x 10-day average volume, breaking below support at ₹${stock.supportLevel.toFixed(2)}. Elevated slippage risk detected.`
      : `${stock.name} dipped to ₹${stock.ltp.toFixed(2)} (${pctChange}%) with ${volumeRatio}x 10-day volume. Primary support sits at ₹${stock.supportLevel.toFixed(2)} and consensus remains ${stock.analystConsensus}.`);

  const citations: NewsCitation[] = custom?.citations ??
    preset?.citations ?? [
      {
        title: `${stock.symbol} intraday volume & order-book microstructure update`,
        source: 'NSE Market Feed',
        url: 'https://www.nseindia.com',
        snippet: `LTP ₹${stock.ltp.toFixed(2)} vs 52W range ₹${stock.week52Low}-₹${stock.week52High}; support ₹${stock.supportLevel}.`,
        publishedAt: 'Just now',
      },
    ];

  return {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    symbol: stock.symbol,
    triggerId: rule.id,
    triggerLabel: rule.label,
    scenario,
    priceAtTrigger: stock.ltp,
    percentChange: pctChange,
    volumeRatio,
    briefHeadline,
    briefSummary,
    citations,
    suggestedQty: rule.suggestedQty,
    suggestedLimitPrice: Number((stock.ltp * 0.999).toFixed(2)),
    timestamp: new Date().toISOString(),
  };
}

export const useVoxTradeStore = create<VoxTradeState>()(
  persist(
    (set, get) => ({
      stocks: INITIAL_STOCKS,
      triggers: INITIAL_TRIGGERS,
      securityConfig: INITIAL_SECURITY_CONFIG,
      activeEvent: null,
      incomingCallOpen: false,
      activeCallLog: null,
      callLogs: INITIAL_CALL_LOGS,
      marketRunning: true,
      lastTickAt: new Date().toISOString(),

      setMarketRunning: (running) => set({ marketRunning: running }),

      tickMarket: () => {
        const state = get();
        if (!state.marketRunning) return;

        const nowMs = Date.now();
        let breachedStock: Stock | null = null;
        let breachedRule: TriggerRule | null = null;

        const nextStocks = state.stocks.map((stock) => {
          const drift = (Math.random() - 0.495) * 0.0024;
          const nextLtp = Math.max(
            1,
            Number((stock.ltp * (1 + drift)).toFixed(2))
          );
          const volAdd = Math.floor(Math.random() * 18_000);
          const updated: Stock = {
            ...stock,
            ltp: nextLtp,
            dayHigh: Math.max(stock.dayHigh, nextLtp),
            dayLow: Math.min(stock.dayLow, nextLtp),
            volume: stock.volume + volAdd,
            history: [...stock.history.slice(-23), nextLtp],
          };

          if (!breachedRule && !state.incomingCallOpen && !state.activeCallLog) {
            const candidate = state.triggers.find((t) => {
              if (!checkTriggerBreach(updated, t)) return false;
              if (!t.lastTriggeredAt) return true;
              return nowMs - new Date(t.lastTriggeredAt).getTime() > 90_000;
            });
            if (candidate) {
              breachedStock = updated;
              breachedRule = candidate;
            }
          }

          return updated;
        });

        if (breachedStock && breachedRule) {
          const targetRule = breachedRule as TriggerRule;
          const targetStock = breachedStock as Stock;
          const event = buildMarketEvent(targetStock, targetRule, 'healthy_dip');
          set({
            stocks: nextStocks,
            lastTickAt: new Date().toISOString(),
            triggers: state.triggers.map((t) =>
              t.id === targetRule.id
                ? {
                    ...t,
                    triggeredCount: t.triggeredCount + 1,
                    lastTriggeredAt: new Date().toISOString(),
                  }
                : t
            ),
            activeEvent: event,
            incomingCallOpen: true,
          });
        } else {
          set({
            stocks: nextStocks,
            lastTickAt: new Date().toISOString(),
          });
        }
      },

      injectShock: (payload) => {
        const state = get();
        const existingStock = state.stocks.find(
          (s) => s.symbol === payload.symbol
        );
        if (!existingStock) return null;

        const targetPrice =
          payload.targetPrice ??
          Number(
            (
              existingStock.ltp *
              (1 - (payload.dropPct ?? 3.8) / 100)
            ).toFixed(2)
          );

        const steps = 6;
        const stepPrices: number[] = [];
        for (let i = 1; i <= steps; i++) {
          const ratio = i / steps;
          const priceStep = Number(
            (
              existingStock.ltp +
              (targetPrice - existingStock.ltp) * ratio
            ).toFixed(2)
          );
          stepPrices.push(priceStep);
        }

        const volMult = payload.volumeMultiplier ?? 1.6;
        const updatedStock: Stock = {
          ...existingStock,
          ltp: targetPrice,
          dayHigh: Math.max(existingStock.dayHigh, targetPrice),
          dayLow: Math.min(existingStock.dayLow, targetPrice),
          volume: Math.round(existingStock.avgVolume10d * volMult),
          history: [...existingStock.history.slice(-(24 - steps)), ...stepPrices],
        };

        const matchingTrigger =
          state.triggers.find(
            (t) => t.symbol === payload.symbol && t.enabled
          ) ??
          state.triggers.find((t) => t.symbol === payload.symbol) ?? {
            id: `trig-sim-${payload.symbol}`,
            symbol: payload.symbol,
            conditionType: 'percent_drop' as const,
            threshold: payload.dropPct ?? 3.5,
            suggestedQty: Math.max(
              1,
              Math.min(25, Math.round(2500 / targetPrice))
            ),
            suggestedOrderType: 'LIMIT' as const,
            enabled: true,
            triggeredCount: 0,
            label: `${payload.symbol} Shock Alert (${payload.scenario === 'falling_knife' ? 'Panic Crash' : 'Healthy Dip'})`,
          };

        const event = buildMarketEvent(
          updatedStock,
          matchingTrigger,
          payload.scenario,
          payload
        );

        set({
          stocks: state.stocks.map((s) =>
            s.symbol === payload.symbol ? updatedStock : s
          ),
          triggers: state.triggers.map((t) =>
            t.id === matchingTrigger.id
              ? {
                  ...t,
                  triggeredCount: t.triggeredCount + 1,
                  lastTriggeredAt: new Date().toISOString(),
                }
              : t
          ),
          activeEvent: event,
          incomingCallOpen: true,
          lastTickAt: new Date().toISOString(),
        });

        return event;
      },

      addTrigger: (rule) =>
        set((state) => ({
          triggers: [
            {
              ...rule,
              id: `trig-${Date.now()}`,
              triggeredCount: 0,
            },
            ...state.triggers,
          ],
        })),

      toggleTrigger: (id) =>
        set((state) => ({
          triggers: state.triggers.map((t) =>
            t.id === id ? { ...t, enabled: !t.enabled } : t
          ),
        })),

      deleteTrigger: (id) =>
        set((state) => ({
          triggers: state.triggers.filter((t) => t.id !== id),
        })),

      updateSecurityConfig: (patch) =>
        set((state) => ({
          securityConfig: { ...state.securityConfig, ...patch },
        })),

      answerIncomingCall: (
        connectionMode = 'simulated_fallback',
        latencyMs = 285
      ) => {
        const state = get();
        const event = state.activeEvent;
        if (!event) return;

        const callLog: CallLog = {
          id: `call-${Date.now()}`,
          eventId: event.id,
          symbol: event.symbol,
          triggerLabel: event.triggerLabel,
          scenario: event.scenario,
          startedAt: new Date().toISOString(),
          durationSec: 0,
          status: 'active',
          connectionMode,
          latencyMs,
          transcript: [],
          citations: event.citations,
          tradingMode: state.securityConfig.tradingMode,
        };

        set({
          incomingCallOpen: false,
          activeCallLog: callLog,
        });
      },

      declineIncomingCall: () => {
        const state = get();
        const event = state.activeEvent;
        if (!event) {
          set({ incomingCallOpen: false });
          return;
        }

        const declinedLog: CallLog = {
          id: `call-${Date.now()}`,
          eventId: event.id,
          symbol: event.symbol,
          triggerLabel: event.triggerLabel,
          scenario: event.scenario,
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
          durationSec: 0,
          status: 'declined',
          connectionMode: 'simulated_fallback',
          latencyMs: 0,
          transcript: [
            {
              id: `tr-${Date.now()}`,
              speaker: 'system',
              text: `Incoming alert call for ${event.symbol} (${event.triggerLabel}) declined by user.`,
              timestamp: formatISTTime(),
            },
          ],
          citations: event.citations,
          tradingMode: state.securityConfig.tradingMode,
        };

        set({
          incomingCallOpen: false,
          activeEvent: null,
          callLogs: [declinedLog, ...state.callLogs],
        });
      },

      appendTranscript: (entry, mergeWithLastSameSpeaker = false) =>
        set((state) => {
          if (!state.activeCallLog) return state;
          const prevList = state.activeCallLog.transcript;
          const last = prevList[prevList.length - 1];

          if (
            mergeWithLastSameSpeaker &&
            last &&
            last.speaker === entry.speaker &&
            !last.interrupted &&
            !last.toolCall
          ) {
            const updatedLast: TranscriptEntry = {
              ...last,
              text: `${last.text}${entry.text}`,
              timestamp: formatISTTime(),
            };
            return {
              activeCallLog: {
                ...state.activeCallLog,
                transcript: [...prevList.slice(0, -1), updatedLast],
              },
            };
          }

          const nextEntry: TranscriptEntry = {
            ...entry,
            id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: formatISTTime(),
          };
          return {
            activeCallLog: {
              ...state.activeCallLog,
              transcript: [...prevList, nextEntry],
            },
          };
        }),

      sealTranscriptTurn: () =>
        set((state) => {
          if (!state.activeCallLog) return state;
          const prevList = state.activeCallLog.transcript;
          const last = prevList[prevList.length - 1];
          if (!last || last.toolCall) return state;
          return {
            activeCallLog: {
              ...state.activeCallLog,
              transcript: [
                ...prevList.slice(0, -1),
                { ...last, toolCall: last.toolCall ?? 'turn' },
              ],
            },
          };
        }),

      markLastAiInterrupted: () =>
        set((state) => {
          if (!state.activeCallLog) return state;
          const transcript = [...state.activeCallLog.transcript];
          for (let i = transcript.length - 1; i >= 0; i--) {
            if (transcript[i].speaker === 'ai') {
              transcript[i] = { ...transcript[i], interrupted: true };
              break;
            }
          }
          return {
            activeCallLog: {
              ...state.activeCallLog,
              transcript,
            },
          };
        }),

      setCallConnectionMode: (mode, latencyMs) =>
        set((state) => {
          if (!state.activeCallLog) return state;
          return {
            activeCallLog: {
              ...state.activeCallLog,
              connectionMode: mode,
              latencyMs: latencyMs ?? state.activeCallLog.latencyMs,
            },
          };
        }),

      recordOrderOnActiveCall: (order) =>
        set((state) => {
          const nextUsed =
            order.status === 'FILLED'
              ? state.securityConfig.usedDailyExposure + order.notionalValue
              : state.securityConfig.usedDailyExposure;

          const updatedActive = state.activeCallLog
            ? { ...state.activeCallLog, order }
            : null;

          const existingIdx = updatedActive
            ? state.callLogs.findIndex((c) => c.id === updatedActive.id)
            : -1;

          const nextCallLogs =
            updatedActive && existingIdx >= 0
              ? state.callLogs.map((c, idx) =>
                  idx === existingIdx ? updatedActive : c
                )
              : updatedActive
              ? [updatedActive, ...state.callLogs]
              : state.callLogs;

          return {
            securityConfig: {
              ...state.securityConfig,
              usedDailyExposure: Number(nextUsed.toFixed(2)),
            },
            activeCallLog: updatedActive,
            callLogs: nextCallLogs,
          };
        }),

      endActiveCall: (durationSec) =>
        set((state) => {
          if (!state.activeCallLog) return state;
          const finished: CallLog = {
            ...state.activeCallLog,
            status: 'completed',
            endedAt: new Date().toISOString(),
            durationSec,
          };
          const exists = state.callLogs.some((c) => c.id === finished.id);
          const nextLogs = exists
            ? state.callLogs.map((c) => (c.id === finished.id ? finished : c))
            : [finished, ...state.callLogs];
          return {
            activeCallLog: null,
            callLogs: nextLogs,
          };
        }),

      clearIncomingModal: () => set({ incomingCallOpen: false }),

      resetDemoState: () =>
        set({
          stocks: INITIAL_STOCKS,
          triggers: INITIAL_TRIGGERS,
          securityConfig: INITIAL_SECURITY_CONFIG,
          activeEvent: null,
          incomingCallOpen: false,
          activeCallLog: null,
          callLogs: INITIAL_CALL_LOGS,
          marketRunning: true,
          lastTickAt: new Date().toISOString(),
        }),
    }),
    {
      name: 'voxtrade-ai-store-v1',
      partialize: (state) => ({
        triggers: state.triggers,
        securityConfig: state.securityConfig,
        callLogs: state.callLogs,
      }),
    }
  )
);
