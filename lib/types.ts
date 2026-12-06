export type BrokerId = 'upstox' | 'dhan';

export type TradingMode = 'sandbox' | 'live_test';

export type TriggerConditionType =
  | 'price_below'
  | 'price_above'
  | 'percent_drop'
  | 'volume_spike';

export type ScenarioKind = 'healthy_dip' | 'falling_knife' | 'custom_shock';

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
  instrumentKey: string;
  ltp: number;
  prevClose: number;
  open: number;
  dayHigh: number;
  dayLow: number;
  week52High: number;
  week52Low: number;
  volume: number;
  avgVolume10d: number;
  supportLevel: number;
  resistanceLevel: number;
  analystConsensus: string;
  peRatio: number;
  marketCapCr: number;
  history: number[];
}

export interface TriggerRule {
  id: string;
  symbol: string;
  conditionType: TriggerConditionType;
  threshold: number;
  timeframeMinutes?: number;
  suggestedQty: number;
  suggestedOrderType: 'LIMIT';
  enabled: boolean;
  triggeredCount: number;
  lastTriggeredAt?: string;
  label: string;
}

export interface NewsCitation {
  title: string;
  source: string;
  url: string;
  snippet: string;
  publishedAt: string;
}

export interface MarketEvent {
  id: string;
  symbol: string;
  triggerId: string;
  triggerLabel: string;
  scenario: ScenarioKind;
  priceAtTrigger: number;
  percentChange: number;
  volumeRatio: number;
  briefHeadline: string;
  briefSummary: string;
  citations: NewsCitation[];
  suggestedQty: number;
  suggestedLimitPrice: number;
  timestamp: string;
}

export interface SecurityConfig {
  voicePin: string;
  dailyExposureCap: number;
  usedDailyExposure: number;
  maxSlippagePct: number;
  brokerId: BrokerId;
  tradingMode: TradingMode;
  requireVerbalReadback: boolean;
}

export interface SecurityLayerStatus {
  layer1Pin: 'pending' | 'verified' | 'failed';
  layer2Readback: 'pending' | 'confirmed' | 'rejected';
  layer3Cap: 'pending' | 'passed' | 'blocked';
  pinAttempts: number;
  failureReason?: string;
}

export interface TradeOrder {
  id: string;
  brokerOrderId: string;
  brokerId: BrokerId;
  tradingMode: TradingMode;
  symbol: string;
  instrumentKey: string;
  side: 'BUY' | 'SELL';
  qty: number;
  limitPrice: number;
  executedPrice: number;
  slippagePct: number;
  notionalValue: number;
  status: 'FILLED' | 'REJECTED' | 'PENDING';
  executionSource: 'upstox_sandbox_api' | 'local_sandbox_sim';
  guardrailVerdict: SecurityLayerStatus;
  rejectionReason?: string;
  timestamp: string;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'ai' | 'user' | 'system';
  text: string;
  timestamp: string;
  interrupted?: boolean;
  toolCall?: string;
}

export interface CallLog {
  id: string;
  eventId: string;
  symbol: string;
  triggerLabel: string;
  scenario: ScenarioKind;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  status: 'active' | 'completed' | 'declined' | 'missed';
  connectionMode: 'gemini_live' | 'simulated_fallback';
  latencyMs: number;
  transcript: TranscriptEntry[];
  citations: NewsCitation[];
  order?: TradeOrder;
  tradingMode: TradingMode;
}

export interface PendingOrderDraft {
  symbol: string;
  instrumentKey: string;
  side: 'BUY' | 'SELL';
  qty: number;
  limitPrice: number;
}
