import { GoogleGenAI } from '@google/genai';
import type {
  MarketEvent,
  NewsCitation,
  PendingOrderDraft,
  Stock,
} from './types';

export interface GeminiRequestPayload {
  mode: 'brief' | 'qa';
  event: MarketEvent;
  stock: Stock;
  question?: string;
  draft?: PendingOrderDraft;
  securityState?: {
    pinVerified: boolean;
    readbackConfirmed: boolean;
    expectedPin: string;
    remainingCap: number;
  };
}

export interface GeminiResponsePayload {
  reply: string;
  connectionMode: 'gemini_live' | 'simulated_fallback';
  citations: NewsCitation[];
  updatedDraft?: PendingOrderDraft;
  detectedIntent?: {
    type: 'pin_attempt' | 'readback_yes' | 'readback_no' | 'order_update' | 'qa';
    pin?: string;
  };
  latencyMs: number;
}

function getApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw || raw === 'your_gemini_api_key_here') return null;
  return raw;
}

function parseOrderModification(
  text: string,
  draft: PendingOrderDraft
): PendingOrderDraft | undefined {
  const lower = text.toLowerCase();
  let nextQty = draft.qty;
  let nextPrice = draft.limitPrice;
  let changed = false;

  const qtyMatch = lower.match(
    /\b(?:buy|sell|set|change|make|order|want)?\s*(\d{1,4})\s*(?:shares?|qty|units?)\b/i
  );
  if (qtyMatch) {
    const parsed = parseInt(qtyMatch[1], 10);
    if (parsed > 0 && parsed <= 10000) {
      nextQty = parsed;
      changed = true;
    }
  }

  const priceMatch = lower.match(
    /\b(?:at|limit|price|@|rupees|rs\.?|₹)\s*₹?\s*(\d+(?:\.\d{1,2})?)\b/i
  );
  if (priceMatch) {
    const parsed = parseFloat(priceMatch[1]);
    if (parsed > 0) {
      nextPrice = Number(parsed.toFixed(2));
      changed = true;
    }
  }

  if (!changed) return undefined;
  return {
    ...draft,
    qty: nextQty,
    limitPrice: nextPrice,
  };
}

function buildSimulatedReply(payload: GeminiRequestPayload): GeminiResponsePayload {
  const start = Date.now();
  const { mode, event, stock, question = '', draft, securityState } = payload;

  if (mode === 'brief') {
    const scenarioNote =
      event.scenario === 'falling_knife'
        ? `Warning: ${stock.symbol} is down ${Math.abs(event.percentChange)}% on ${event.volumeRatio}x panic volume below ₹${stock.supportLevel} support. Consider waiting or tightening your limit.`
        : `${stock.symbol} dipped ${Math.abs(event.percentChange)}% to ₹${stock.ltp.toFixed(2)} on ${event.volumeRatio}x volume, holding above ₹${stock.supportLevel} support with ${stock.analystConsensus}.`;

    return {
      reply: `VoxTrade Co-Pilot online. ${event.briefHeadline}. ${scenarioNote} Ready to buy ${event.suggestedQty} shares at limit ₹${event.suggestedLimitPrice.toFixed(2)}, or ask me anything.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      latencyMs: Math.max(45, Date.now() - start + 38),
    };
  }

  const trimmed = question.trim();
  const lower = trimmed.toLowerCase();
  const activeDraft: PendingOrderDraft = draft ?? {
    symbol: stock.symbol,
    instrumentKey: stock.instrumentKey,
    side: 'BUY',
    qty: event.suggestedQty,
    limitPrice: event.suggestedLimitPrice,
  };

  // Detect 4-digit PIN in voice/text
  const pinMatch = trimmed.match(/^\D*(\d{4})\D*$/);
  if (pinMatch && securityState && !securityState.pinVerified) {
    return {
      reply:
        pinMatch[1] === securityState.expectedPin
          ? `Voice PIN verified. Mandatory readback: ${activeDraft.side} ${activeDraft.qty} shares of ${activeDraft.symbol} at Limit ₹${activeDraft.limitPrice.toFixed(2)}, total notional ₹${(activeDraft.qty * activeDraft.limitPrice).toFixed(2)}. Say YES to confirm execution.`
          : `PIN ${pinMatch[1]} rejected by Layer 1 Guardrail. Please speak or enter your 4-digit Voice PIN.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'pin_attempt', pin: pinMatch[1] },
      latencyMs: 42,
    };
  }

  // Detect readback confirmation
  if (
    securityState?.pinVerified &&
    !securityState.readbackConfirmed &&
    /^(yes|confirm|confirmed|go ahead|execute|place it|proceed)\b/i.test(lower)
  ) {
    return {
      reply: `Readback confirmed. Running Layer 3 daily exposure cap and slippage check before routing ${activeDraft.qty} ${activeDraft.symbol} at ₹${activeDraft.limitPrice.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'readback_yes' },
      latencyMs: 36,
    };
  }

  if (
    securityState?.pinVerified &&
    !securityState.readbackConfirmed &&
    /^(no|cancel|abort|stop)\b/i.test(lower)
  ) {
    return {
      reply: `Understood. Order cancelled at Layer 2 readback. No trade was sent to the broker.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'readback_no' },
      latencyMs: 34,
    };
  }

  const updatedDraft = parseOrderModification(trimmed, activeDraft);
  if (updatedDraft) {
    const notional = (updatedDraft.qty * updatedDraft.limitPrice).toFixed(2);
    return {
      reply: `Updated your order draft to BUY ${updatedDraft.qty} shares of ${updatedDraft.symbol} at Limit ₹${updatedDraft.limitPrice.toFixed(2)} (Notional ₹${notional}). Verify your Voice PIN in Layer 1 when ready to place.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      updatedDraft,
      detectedIntent: { type: 'order_update' },
      latencyMs: 44,
    };
  }

  if (lower.includes('52') || lower.includes('low') || lower.includes('high')) {
    return {
      reply: `${stock.symbol}'s 52-week range is ₹${stock.week52Low.toFixed(2)} low to ₹${stock.week52High.toFixed(2)} high. Current LTP ₹${stock.ltp.toFixed(2)} sits ${(
        ((stock.ltp - stock.week52Low) / stock.week52Low) *
        100
      ).toFixed(1)}% above its 52-week low, with primary support at ₹${stock.supportLevel.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 40,
    };
  }

  if (lower.includes('analyst') || lower.includes('target') || lower.includes('rating')) {
    return {
      reply: `Analyst consensus on ${stock.name} is ${stock.analystConsensus}. P/E stands at ${stock.peRatio}x with resistance near ₹${stock.resistanceLevel.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 41,
    };
  }

  if (lower.includes('volume') || lower.includes('news') || lower.includes('why')) {
    return {
      reply: `${event.briefSummary}`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 39,
    };
  }

  return {
    reply: `${stock.symbol} is trading at ₹${stock.ltp.toFixed(2)} (${event.percentChange}% vs prev close) at ${event.volumeRatio}x 10-day volume. Support is ₹${stock.supportLevel.toFixed(2)}. You can ask about 52-week levels, analyst targets, or adjust shares (e.g., "Buy 15 shares instead of 20").`,
    connectionMode: 'simulated_fallback',
    citations: event.citations,
    detectedIntent: { type: 'qa' },
    latencyMs: 45,
  };
}

export async function runGeminiGroundedQuery(
  payload: GeminiRequestPayload
): Promise<GeminiResponsePayload> {
  const apiKey = getApiKey();
  const sim = buildSimulatedReply(payload);

  // If the user is in the deterministic PIN / readback / draft-edit state machine,
  // apply those structured detections immediately even when Gemini answers Q&A.
  if (
    payload.mode === 'qa' &&
    sim.detectedIntent &&
    sim.detectedIntent.type !== 'qa'
  ) {
    return sim;
  }

  if (!apiKey) {
    return sim;
  }

  const started = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey });
    const { mode, event, stock, question } = payload;

    const prompt =
      mode === 'brief'
        ? `You are VoxTrade AI, a low-latency NSE voice trading co-pilot.
Give a crisp 15-second spoken market brief (max 50 words, no markdown bullets) for ${stock.name} (${stock.symbol}).
Live metrics: LTP ₹${stock.ltp.toFixed(2)}, change ${event.percentChange}%, volume ${event.volumeRatio}x 10-day avg, 52W range ₹${stock.week52Low}-₹${stock.week52High}, support ₹${stock.supportLevel}, analyst consensus ${stock.analystConsensus}.
Trigger breached: ${event.triggerLabel}. Scenario context: ${event.briefSummary}.
Check latest NSE/Indian market news using Google Search if helpful, state whether this looks like a healthy dip or panic selloff, and ask if the trader wants to place a limit order for ${event.suggestedQty} shares at ₹${event.suggestedLimitPrice.toFixed(2)}.`
        : `You are VoxTrade AI, a real-time NSE voice trading co-pilot on an active phone call.
Stock: ${stock.name} (${stock.symbol}), LTP ₹${stock.ltp.toFixed(2)}, 52W Low ₹${stock.week52Low.toFixed(2)}, 52W High ₹${stock.week52High.toFixed(2)}, Support ₹${stock.supportLevel.toFixed(2)}, Resistance ₹${stock.resistanceLevel.toFixed(2)}, Volume ${event.volumeRatio}x 10-day avg, Consensus: ${stock.analystConsensus}.
Active trigger: ${event.triggerLabel}.
Trader question: "${question}"
Respond concisely in 2-3 spoken sentences (max 55 words, no markdown formatting). Use Google Search grounding for recent corporate/sector context when relevant.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.3,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      return sim;
    }

    const groundedCitations: NewsCitation[] = [];
    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const chunk of chunks) {
      if (chunk.web?.uri && chunk.web?.title) {
        groundedCitations.push({
          title: chunk.web.title,
          source: new URL(chunk.web.uri).hostname.replace(/^www\./, ''),
          url: chunk.web.uri,
          snippet: 'Grounded via Google Search during live call brief.',
          publishedAt: 'Live Grounding',
        });
      }
    }

    return {
      reply: text,
      connectionMode: 'gemini_live',
      citations:
        groundedCitations.length > 0 ? groundedCitations : event.citations,
      updatedDraft: sim.updatedDraft,
      detectedIntent: sim.detectedIntent,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    console.warn('[VoxTrade Gemini Fallback]', err);
    return sim;
  }
}
