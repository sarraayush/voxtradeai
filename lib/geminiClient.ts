import { createGoogleGenAIClient, markUpstreamAuthRejected } from './aiFactory';
import { INITIAL_STOCKS } from './mockData';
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
  allStocks?: Stock[];
  question?: string;
  draft?: PendingOrderDraft;
  securityState?: {
    pinVerified: boolean;
    readbackConfirmed: boolean;
    expectedPin: string;
    remainingCap: number;
    maxSlippagePct?: number;
    brokerId?: string;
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

function parseOrderModification(
  text: string,
  draft: PendingOrderDraft
): PendingOrderDraft | undefined {
  const lower = text.toLowerCase();
  let nextQty = draft.qty;
  let nextPrice = draft.limitPrice;
  let nextSide = draft.side;
  let changed = false;

  if (/\bsell\b/.test(lower) && draft.side !== 'SELL') {
    nextSide = 'SELL';
    changed = true;
  } else if (/\bbuy\b/.test(lower) && draft.side !== 'BUY') {
    nextSide = 'BUY';
    changed = true;
  }

  const qtyMatch =
    lower.match(
      /\b(?:buy|sell|set|change|make|order|want|take|pick)?\s*(\d{1,4})\s*(?:shares?|qty|units?|stocks?)\b/i
    ) ||
    lower.match(
      /\b(?:qty|quantity|shares)\s*(?:to|as|=|:)?\s*(\d{1,4})\b/i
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
    side: nextSide,
    qty: nextQty,
    limitPrice: nextPrice,
  };
}

function extractPinFromQuery(text: string): string | null {
  // Collapse spaced single digits like "4 8 2 9" -> "4829"
  const normalized = text.replace(/\b(\d)\s+(\d)\s+(\d)\s+(\d)\b/g, '$1$2$3$4');
  const explicit = normalized.match(
    /\b(?:pin|code|passcode|password)\s*(?:is|number|no\.?|:|=)?\s*(\d{4})\b/i
  );
  if (explicit) return explicit[1];
  const verify = normalized.match(/\b(?:verify|confirm|enter)\s+(\d{4})\b/i);
  if (verify) return verify[1];
  const standalone = normalized.trim().match(/^(\d{4})$/);
  if (standalone) return standalone[1];
  return null;
}

function buildSimulatedReply(payload: GeminiRequestPayload): GeminiResponsePayload {
  const start = Date.now();
  const {
    mode,
    event,
    stock,
    allStocks = INITIAL_STOCKS,
    question = '',
    draft,
    securityState,
  } = payload;

  if (mode === 'brief') {
    const scenarioNote =
      event.scenario === 'falling_knife'
        ? `Warning: ${stock.symbol} is down ${Math.abs(event.percentChange)}% on ${event.volumeRatio}x panic volume below ₹${stock.supportLevel} support. Consider waiting or tightening your limit.`
        : `${stock.symbol} dipped ${Math.abs(event.percentChange)}% to ₹${stock.ltp.toFixed(2)} on ${event.volumeRatio}x volume, holding above ₹${stock.supportLevel} support with ${stock.analystConsensus}.`;

    return {
      reply: `VoxTrade Co-Pilot online. ${event.briefHeadline}. ${scenarioNote} Ready to buy ${event.suggestedQty} shares at limit ₹${event.suggestedLimitPrice.toFixed(2)}, or ask me anything.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      latencyMs: Math.max(24, Date.now() - start + 18),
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

  // 1. Detect 4-digit Voice PIN (whether not yet verified or already verified)
  const pinCandidate = extractPinFromQuery(trimmed);
  if (pinCandidate) {
    const expectedPin = securityState?.expectedPin ?? '4829';
    if (securityState?.pinVerified) {
      return {
        reply:
          pinCandidate === expectedPin
            ? `Your Voice PIN is already verified. Mandatory readback: ${activeDraft.side} ${activeDraft.qty} shares of ${activeDraft.symbol} at Limit ₹${activeDraft.limitPrice.toFixed(2)}, total notional ₹${(activeDraft.qty * activeDraft.limitPrice).toFixed(2)}. Say YES to confirm execution.`
            : `PIN ${pinCandidate} does not match your configured Voice PIN.`,
        connectionMode: 'simulated_fallback',
        citations: event.citations,
        detectedIntent: { type: 'pin_attempt', pin: pinCandidate },
        latencyMs: 20,
      };
    }

    return {
      reply:
        pinCandidate === expectedPin
          ? `Voice PIN verified. Mandatory readback: ${activeDraft.side} ${activeDraft.qty} shares of ${activeDraft.symbol} at Limit ₹${activeDraft.limitPrice.toFixed(2)}, total notional ₹${(activeDraft.qty * activeDraft.limitPrice).toFixed(2)}. Say YES to confirm execution.`
          : `PIN ${pinCandidate} rejected by Layer 1 Guardrail. Please speak or enter your 4-digit Voice PIN.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'pin_attempt', pin: pinCandidate },
      latencyMs: 22,
    };
  }

  // 2. Detect readback confirmation
  if (
    securityState?.pinVerified &&
    !securityState.readbackConfirmed &&
    /\b(yes|confirm|confirmed|go ahead|execute|place it|proceed|do it)\b/i.test(
      lower
    )
  ) {
    return {
      reply: `Readback confirmed. Routing ${activeDraft.side} ${activeDraft.qty} ${activeDraft.symbol} at Limit ₹${activeDraft.limitPrice.toFixed(2)} through Layer 3 exposure cap check now.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'readback_yes' },
      latencyMs: 20,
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
      latencyMs: 18,
    };
  }

  // 3. Order modification intents ("Buy 15 shares instead of 20", "set limit to 119", etc.)
  const updatedDraft = parseOrderModification(trimmed, activeDraft);
  if (updatedDraft) {
    const notional = updatedDraft.qty * updatedDraft.limitPrice;
    const remCap = securityState?.remainingCap ?? 50_000;
    const capNote =
      notional > remCap
        ? ` Note: ₹${notional.toFixed(2)} exceeds your remaining daily cap of ₹${remCap.toFixed(0)}.`
        : ` Fits within your ₹${remCap.toFixed(0)} remaining daily cap.`;
    return {
      reply: `Updated order draft to ${updatedDraft.side} ${updatedDraft.qty} shares of ${updatedDraft.symbol} at Limit ₹${updatedDraft.limitPrice.toFixed(2)} (Notional ₹${notional.toFixed(2)}).${capNote} Provide your Voice PIN when ready.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      updatedDraft,
      detectedIntent: { type: 'order_update' },
      latencyMs: 24,
    };
  }

  // 4. Cross-stock lookup if user asks about another watchlist symbol
  const mentionedOther = allStocks.find(
    (s) =>
      s.symbol !== stock.symbol &&
      (lower.includes(s.symbol.toLowerCase()) ||
        lower.includes(s.name.toLowerCase().split(' ')[0]))
  );
  if (mentionedOther) {
    const chg = (
      ((mentionedOther.ltp - mentionedOther.prevClose) /
        mentionedOther.prevClose) *
      100
    ).toFixed(2);
    const vr = (mentionedOther.volume / mentionedOther.avgVolume10d).toFixed(2);
    return {
      reply: `${mentionedOther.name} (${mentionedOther.symbol}) is currently at ₹${mentionedOther.ltp.toFixed(2)} (${Number(chg) >= 0 ? '+' : ''}${chg}%), ${vr}x 10-day volume, with support at ₹${mentionedOther.supportLevel.toFixed(2)} and consensus ${mentionedOther.analystConsensus}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 22,
    };
  }

  // 5. Contextual domain Q&A grounded in live mock data
  if (lower.includes('52') || lower.includes('range')) {
    const distFromLow = (
      ((stock.ltp - stock.week52Low) / stock.week52Low) *
      100
    ).toFixed(1);
    return {
      reply: `${stock.symbol}'s 52-week range is ₹${stock.week52Low.toFixed(2)} low to ₹${stock.week52High.toFixed(2)} high. Current LTP ₹${stock.ltp.toFixed(2)} sits ${distFromLow}% above its 52-week low, with primary support at ₹${stock.supportLevel.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 21,
    };
  }

  if (
    lower.includes('support') ||
    lower.includes('resistance') ||
    lower.includes('level') ||
    lower.includes('technical')
  ) {
    return {
      reply: `For ${stock.symbol}, nearest demand support is ₹${stock.supportLevel.toFixed(2)} and overhead resistance sits at ₹${stock.resistanceLevel.toFixed(2)}. Today's range is ₹${stock.dayLow.toFixed(2)} to ₹${stock.dayHigh.toFixed(2)} against LTP ₹${stock.ltp.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 20,
    };
  }

  if (
    lower.includes('day high') ||
    lower.includes('day low') ||
    lower.includes('open') ||
    lower.includes('prev') ||
    lower.includes('close')
  ) {
    return {
      reply: `${stock.symbol} opened at ₹${stock.open.toFixed(2)} (prev close ₹${stock.prevClose.toFixed(2)}), with an intraday high of ₹${stock.dayHigh.toFixed(2)} and low of ₹${stock.dayLow.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 19,
    };
  }

  if (
    lower.includes('analyst') ||
    lower.includes('target') ||
    lower.includes('rating') ||
    lower.includes('consensus')
  ) {
    return {
      reply: `Analyst consensus on ${stock.name} is ${stock.analystConsensus}. Valuation is ${stock.peRatio}x P/E with resistance near ₹${stock.resistanceLevel.toFixed(2)}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 21,
    };
  }

  if (
    lower.includes('pe') ||
    lower.includes('p/e') ||
    lower.includes('valuation') ||
    lower.includes('market cap') ||
    lower.includes('fundamental') ||
    lower.includes('sector')
  ) {
    return {
      reply: `${stock.name} operates in ${stock.sector} with a market cap of ₹${stock.marketCapCr.toLocaleString('en-IN')} Cr and trades at a P/E ratio of ${stock.peRatio}x. Consensus remains ${stock.analystConsensus}.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 20,
    };
  }

  if (
    lower.includes('should i') ||
    lower.includes('buy') ||
    lower.includes('safe') ||
    lower.includes('risk') ||
    lower.includes('dip') ||
    lower.includes('knife') ||
    lower.includes('wait') ||
    lower.includes('recommend')
  ) {
    if (event.scenario === 'falling_knife') {
      return {
        reply: `Caution advised: ${stock.symbol} is exhibiting falling-knife characteristics—down ${Math.abs(event.percentChange)}% on ${event.volumeRatio}x panic volume, below its ₹${stock.supportLevel.toFixed(2)} support. Waiting for stabilization or reducing qty is safer than chasing.`,
        connectionMode: 'simulated_fallback',
        citations: event.citations,
        detectedIntent: { type: 'qa' },
        latencyMs: 22,
      };
    }
    return {
      reply: `${stock.symbol} looks like a controlled pullback: LTP ₹${stock.ltp.toFixed(2)} holds above ₹${stock.supportLevel.toFixed(2)} support on moderate ${event.volumeRatio}x volume, with no negative filing. A small limit buy at ₹${activeDraft.limitPrice.toFixed(2)} respects your ${securityState?.maxSlippagePct ?? 0.5}% slippage guard.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 22,
    };
  }

  if (
    lower.includes('cap') ||
    lower.includes('budget') ||
    lower.includes('exposure') ||
    lower.includes('cost') ||
    lower.includes('notional') ||
    lower.includes('how much') ||
    lower.includes('how many') ||
    lower.includes('slippage') ||
    lower.includes('broker')
  ) {
    const remCap = securityState?.remainingCap ?? 37_600;
    const notional = activeDraft.qty * activeDraft.limitPrice;
    const maxAffordable = Math.floor(remCap / activeDraft.limitPrice);
    return {
      reply: `Your draft (${activeDraft.qty} ${activeDraft.symbol} @ ₹${activeDraft.limitPrice.toFixed(2)}) has a notional of ₹${notional.toFixed(2)}. Remaining daily exposure cap is ₹${remCap.toFixed(0)} (up to ${maxAffordable} shares), max slippage is ${securityState?.maxSlippagePct ?? 0.5}%, routing to ${(securityState?.brokerId ?? 'upstox').toUpperCase()} Sandbox.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 21,
    };
  }

  if (
    lower.includes('volume') ||
    lower.includes('news') ||
    lower.includes('why') ||
    lower.includes('happened') ||
    lower.includes('reason')
  ) {
    return {
      reply: `${event.briefSummary} Current volume is ${event.volumeRatio}x the 10-day average.`,
      connectionMode: 'simulated_fallback',
      citations: event.citations,
      detectedIntent: { type: 'qa' },
      latencyMs: 20,
    };
  }

  // 6. General conversational fallback referencing live context & user question
  return {
    reply: `Regarding "${trimmed}": ${stock.name} (${stock.symbol}) is at ₹${stock.ltp.toFixed(2)} (${event.percentChange}% today, ${event.volumeRatio}x vol), above ₹${stock.supportLevel.toFixed(2)} support. Draft is ${activeDraft.side} ${activeDraft.qty} @ ₹${activeDraft.limitPrice.toFixed(2)}. Ask about support/resistance, valuation, exposure cap, or say your 4-digit PIN to execute.`,
    connectionMode: 'simulated_fallback',
    citations: event.citations,
    detectedIntent: { type: 'qa' },
    latencyMs: 22,
  };
}

export async function runGeminiGroundedQuery(
  payload: GeminiRequestPayload
): Promise<GeminiResponsePayload> {
  const { ai, config } = createGoogleGenAIClient('text');
  const sim = buildSimulatedReply(payload);

  if (
    payload.mode === 'qa' &&
    sim.detectedIntent &&
    sim.detectedIntent.type !== 'qa'
  ) {
    return sim;
  }

  if (!ai) {
    return sim;
  }

  const started = Date.now();
  try {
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
      model: config.textModel,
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
    const status = (err as { status?: number })?.status;
    if (status === 401 || status === 403) {
      markUpstreamAuthRejected(`HTTP ${status}`);
    } else {
      console.warn('[VoxTrade Gemini Fallback]', err);
    }
    return sim;
  }
}
