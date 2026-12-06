import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import {
  type GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import next from 'next';
import { WebSocket, WebSocketServer } from 'ws';
import {
  createGoogleGenAIClient,
  markUpstreamAuthRejected,
} from './lib/aiFactory';
import { executeProtectedLimitOrder } from './lib/brokerExecutor';
import { runGeminiGroundedQuery } from './lib/geminiClient';
import { INITIAL_STOCKS } from './lib/mockData';
import type { MarketEvent, SecurityConfig, Stock } from './lib/types';

function loadEnvFilesFallback() {
  for (const file of ['.env.local', '.env']) {
    const envPath = path.join(process.cwd(), file);
    if (!fs.existsSync(envPath)) continue;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

loadEnvFilesFallback();

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || 'localhost';
const port = parseInt(process.env.PORT || '3000', 10);

const LIVE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_stock_context',
    description:
      'Retrieve live price, 52-week high/low, support levels, and analyst consensus for an NSE stock symbol.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING, description: 'NSE ticker symbol, e.g. TATAMOTORS' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'verify_voice_pin',
    description:
      'Verify the trader 4-digit Voice PIN (Layer 1 Security Guardrail) before order readback.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pin: { type: Type.STRING, description: '4-digit Voice PIN spoken by user' },
      },
      required: ['pin'],
    },
  },
  {
    name: 'confirm_order_readback',
    description:
      'Record mandatory verbal readback confirmation (Layer 2 Security Guardrail) after reading back symbol, quantity, and limit price.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmed: { type: Type.BOOLEAN },
        symbol: { type: Type.STRING },
        qty: { type: Type.NUMBER },
        limit_price: { type: Type.NUMBER },
      },
      required: ['confirmed', 'symbol', 'qty', 'limit_price'],
    },
  },
  {
    name: 'place_limit_order',
    description:
      'Execute a protected LIMIT order through the 3-Layer Security Guardrail (Voice PIN + Readback + Daily Exposure Cap) to Upstox/DhanHQ Sandbox.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING },
        qty: { type: Type.NUMBER },
        limit_price: { type: Type.NUMBER },
        pin: { type: Type.STRING },
        readback_confirmed: { type: Type.BOOLEAN },
      },
      required: ['symbol', 'qty', 'limit_price', 'pin', 'readback_confirmed'],
    },
  },
];

interface ClientStartPayload {
  type: 'start';
  event?: MarketEvent;
  stock?: Stock;
  securityConfig?: SecurityConfig;
}

interface ClientAudioPayload {
  type: 'audio';
  data: string;
}

interface ClientTextPayload {
  type: 'text';
  text: string;
}

type ClientWsMessage = ClientStartPayload | ClientAudioPayload | ClientTextPayload;

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function main() {
  const httpServer = createServer();
  const app = next({ dev, hostname, port, httpServer });
  const handle = app.getRequestHandler();

  await app.prepare();

  httpServer.on('request', (req, res) => {
    handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/ws/gemini-live') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let sessionStock: Stock | undefined;
    let sessionEvent: MarketEvent | undefined;
    let sessionSecurity: SecurityConfig | undefined;
    let pinVerified = false;
    let readbackConfirmed = false;
    let verifiedPin = '';
    let wsClosed = false;

    ws.on('message', async (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'start') {
        sessionEvent = msg.event;
        sessionStock = msg.stock;
        sessionSecurity = msg.securityConfig;

        const { ai, config: aiConfig } = createGoogleGenAIClient('live');
        if (!ai) {
          safeSend(ws, {
            type: 'session_ready',
            mode: 'simulated_fallback',
            latencyMs: 32,
            reason:
              'Gemini / Vertex AI credentials not configured; using simulated fallback voice engine.',
          });
          return;
        }

        const connectStart = Date.now();
        let setupCompleted = false;
        let fallbackSent = false;

        const sendFallback = (reason: string) => {
          liveSession = null;
          if (fallbackSent || wsClosed) return;
          fallbackSent = true;
          safeSend(ws, {
            type: setupCompleted ? 'fallback' : 'session_ready',
            mode: 'simulated_fallback',
            latencyMs: Date.now() - connectStart,
            reason,
          });
        };

        try {
          const model = aiConfig.liveModel;

          const stockSymbol = sessionStock?.symbol || sessionEvent?.symbol || 'TATAMOTORS';
          const stockLtp = sessionStock?.ltp ?? sessionEvent?.priceAtTrigger ?? 119.5;
          const systemText = [
            'You are VoxTrade AI, a calm, ultra-concise institutional NSE trading voice co-pilot.',
            `Active alert: ${sessionEvent?.triggerLabel || stockSymbol} at LTP ₹${stockLtp}.`,
            `Change: ${sessionEvent?.percentChange ?? -3.8}%, Volume: ${sessionEvent?.volumeRatio ?? 1.45}x 10-day avg.`,
            `Context: ${sessionEvent?.briefSummary || 'Market dip alert triggered.'}`,
            sessionStock
              ? `52W Range: ₹${sessionStock.week52Low}-₹${sessionStock.week52High}, Support: ₹${sessionStock.supportLevel}, Consensus: ${sessionStock.analystConsensus}.`
              : '',
            'Follow the 3-Layer Security Guardrail strictly before placing any trade:',
            '1) Call verify_voice_pin(pin) first when the trader provides their 4-digit Voice PIN.',
            '2) Read back exact symbol, quantity, and limit price, then call confirm_order_readback() once trader says YES.',
            '3) Only then call place_limit_order() which checks Daily Exposure Cap & Slippage.',
            'Keep spoken replies crisp (under 3 sentences). Support barge-in gracefully.',
          ]
            .filter(Boolean)
            .join(' ');

          liveSession = await ai.live.connect({
            model,
            config: {
              responseModalities: [Modality.AUDIO],
              systemInstruction: systemText,
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: LIVE_TOOLS }],
            },
            callbacks: {
              onopen: () => {
                // Wait for setupComplete before advertising gemini_live ready.
              },
              onmessage: async (serverMsg: LiveServerMessage) => {
                if (serverMsg.setupComplete && !setupCompleted) {
                  setupCompleted = true;
                  safeSend(ws, {
                    type: 'session_ready',
                    mode: 'gemini_live',
                    latencyMs: Date.now() - connectStart,
                  });
                }

                if (serverMsg.serverContent?.interrupted) {
                  safeSend(ws, { type: 'interrupted' });
                }

                const inputText =
                  serverMsg.serverContent?.inputTranscription?.text;
                if (inputText) {
                  safeSend(ws, {
                    type: 'transcript',
                    speaker: 'user',
                    text: inputText,
                    isChunk: true,
                  });
                }

                const outputText =
                  serverMsg.serverContent?.outputTranscription?.text;
                if (outputText) {
                  safeSend(ws, {
                    type: 'transcript',
                    speaker: 'ai',
                    text: outputText,
                    isChunk: true,
                  });
                }

                const parts = serverMsg.serverContent?.modelTurn?.parts ?? [];
                for (const part of parts) {
                  if (
                    part.inlineData?.data &&
                    part.inlineData.mimeType?.startsWith('audio/pcm')
                  ) {
                    safeSend(ws, {
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: part.inlineData.mimeType,
                    });
                  }
                  if (part.text && !part.thought && !outputText) {
                    safeSend(ws, {
                      type: 'transcript',
                      speaker: 'ai',
                      text: part.text,
                      isChunk: true,
                    });
                  }
                }

                if (serverMsg.serverContent?.turnComplete) {
                  safeSend(ws, { type: 'turn_complete' });
                }

                const calls = serverMsg.toolCall?.functionCalls ?? [];
                if (calls.length > 0 && liveSession) {
                  const functionResponses = [];
                  for (const call of calls) {
                    const args = (call.args ?? {}) as Record<string, unknown>;
                    let resultObj: Record<string, unknown> = { ok: true };

                    if (call.name === 'get_stock_context') {
                      const sym = String(args.symbol || stockSymbol).toUpperCase();
                      const found =
                        (sessionStock?.symbol === sym ? sessionStock : undefined) ||
                        INITIAL_STOCKS.find((s) => s.symbol === sym);
                      resultObj = found
                        ? { ...found }
                        : { error: `Symbol ${sym} not found` };
                    } else if (call.name === 'verify_voice_pin') {
                      const pin = String(args.pin || '').trim();
                      const expected = sessionSecurity?.voicePin || '4829';
                      if (pin === expected) {
                        pinVerified = true;
                        verifiedPin = pin;
                        resultObj = { verified: true, message: 'Voice PIN verified.' };
                      } else {
                        pinVerified = false;
                        resultObj = { verified: false, message: 'Invalid Voice PIN.' };
                      }
                      safeSend(ws, {
                        type: 'guardrail_event',
                        layer: 'layer1',
                        verified: pinVerified,
                      });
                    } else if (call.name === 'confirm_order_readback') {
                      readbackConfirmed = Boolean(args.confirmed);
                      resultObj = {
                        confirmed: readbackConfirmed,
                        symbol: args.symbol,
                        qty: args.qty,
                        limit_price: args.limit_price,
                      };
                      safeSend(ws, {
                        type: 'guardrail_event',
                        layer: 'layer2',
                        confirmed: readbackConfirmed,
                        draft: {
                          symbol: String(args.symbol || stockSymbol),
                          qty: Number(args.qty || 1),
                          limitPrice: Number(args.limit_price || stockLtp),
                        },
                      });
                    } else if (call.name === 'place_limit_order') {
                      const execResult = await executeProtectedLimitOrder({
                        symbol: String(args.symbol || stockSymbol),
                        instrumentKey:
                          sessionStock?.instrumentKey || 'NSE_EQ|INE155A01022',
                        side: 'BUY',
                        qty: Number(args.qty || 0),
                        limitPrice: Number(args.limit_price || 0),
                        ltp: stockLtp,
                        brokerId: sessionSecurity?.brokerId || 'upstox',
                        tradingMode: sessionSecurity?.tradingMode || 'sandbox',
                        pin: String(args.pin || verifiedPin),
                        expectedPin: sessionSecurity?.voicePin || '4829',
                        readbackConfirmed: Boolean(
                          args.readback_confirmed ?? readbackConfirmed
                        ),
                        dailyExposureCap:
                          sessionSecurity?.dailyExposureCap ?? 50_000,
                        usedDailyExposure:
                          sessionSecurity?.usedDailyExposure ?? 0,
                        maxSlippagePct:
                          sessionSecurity?.maxSlippagePct ?? 0.5,
                      });
                      resultObj = {
                        ok: execResult.ok,
                        message: execResult.message,
                        order: execResult.order,
                      };
                      safeSend(ws, {
                        type: 'order_result',
                        result: execResult,
                      });
                    }

                    functionResponses.push({
                      id: call.id,
                      name: call.name,
                      response: resultObj,
                    });
                  }

                  liveSession.sendToolResponse({ functionResponses });
                }
              },
              onerror: (err) => {
                console.warn('[Gemini Live Session Error]', err);
                sendFallback(
                  'Gemini Live WebSocket error; switching to simulated voice fallback.'
                );
              },
              onclose: (ev) => {
                const reason =
                  (ev as { reason?: string } | undefined)?.reason ||
                  'Gemini Live WebSocket closed; switching to simulated voice fallback.';
                sendFallback(reason);
              },
            },
          });

          if (!setupCompleted && !fallbackSent) {
            setupCompleted = true;
            safeSend(ws, {
              type: 'session_ready',
              mode: 'gemini_live',
              latencyMs: Date.now() - connectStart,
            });
          }

          // Trigger the 15-second pre-call brief immediately once setup is ready
          liveSession?.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Give the 15-second brief for ${stockSymbol} right now.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('1007') || msg.includes('1008') || msg.includes('PERMISSION_DENIED')) {
            markUpstreamAuthRejected(msg.slice(0, 90));
          } else {
            console.warn('[VoxTrade Live Fallback]', msg);
          }
          sendFallback(
            'Gemini Live unavailable; using demo co-pilot voice engine.'
          );
        }
      } else if (msg.type === 'audio' && liveSession) {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore send after close
        }
      } else if (msg.type === 'text') {
        if (liveSession) {
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            });
          } catch {
            // ignore send after close
          }
        } else if (sessionEvent && sessionStock) {
          const fallbackRes = await runGeminiGroundedQuery({
            mode: 'qa',
            event: sessionEvent,
            stock: sessionStock,
            question: msg.text,
          });
          safeSend(ws, {
            type: 'transcript',
            speaker: 'ai',
            text: fallbackRes.reply,
          });
        }
      }
    });

    ws.on('close', () => {
      wsClosed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    });
  });

  const listenHost = dev ? undefined : process.env.HOSTNAME || '0.0.0.0';
  httpServer.listen(port, listenHost, () => {
    console.log(
      `> VoxTrade AI server ready at http://${listenHost || hostname}:${port} (${
        dev ? 'development' : 'production'
      }) | WS: /ws/gemini-live`
    );
  });

  const shutdown = () => {
    wss.close();
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start VoxTrade AI server:', err);
  process.exit(1);
});
