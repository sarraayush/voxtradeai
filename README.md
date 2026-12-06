# VoxTrade AI — Proactive Voice Trading Co-Pilot (NSE)

**VoxTrade AI** turns passive stock price alerts into proactive, full-duplex voice calls powered by the **Gemini Live API** and **Google Cloud Vertex AI**. Instead of forcing a trader to stare at charts or unlock an app during a sudden market move, VoxTrade AI calls the trader when a custom rule breaches, delivers a grounded 15-second context brief, answers follow-up questions with natural barge-in interruption, and routes limit orders through a strict **3-Layer Security Guardrail**.

---

## Architecture Overview

This repository separates the **Target Production Architecture** (Broker Market Feeds + MCP OpenAPI Tool Server) from the **24/7 Demo Architecture** implemented for hackathon evaluation outside market hours.

### 1. Target Production ("Real") Architecture

In production, VoxTrade AI connects directly to live broker WebSocket market feeds and executes **Gemini Live API** tool calls through a **Model Context Protocol (MCP)** server backed by **OpenAPI-typed broker and research tools**:

```mermaid
flowchart LR
    BROKER_FEED["Broker Market Data API\n(Upstox / DhanHQ WebSocket Feed)"] -->|"Real-Time L1/L2 Ticks & Volume"| ENGINE["Trigger Evaluator\n(Price, % Dip, 10D Vol Ratio)"]
    ENGINE -->|"Threshold Breached"| CALL_GW["VoIP / SIP / WebRTC Gateway\n(Proactive Outbound Call)"]
    CALL_GW <-->|"16kHz / 24kHz Full-Duplex Audio"| GEMINI_LIVE["Gemini Live API\n(BidiGenerateContent + VAD Barge-In)"]
    GEMINI_LIVE <-->|"MCP Client <-> Server"| MCP["MCP Server\n(OpenAPI-Typed Tool Registry)"]
    MCP -->|"OpenAPI: GET /quote, /depth, /holdings"| BROKER_DATA["Broker Market & Portfolio APIs"]
    MCP -->|"OpenAPI: GET /filings, /news"| NEWS_API["NSE Filings & Grounded Search"]
    MCP -->|"OpenAPI: POST /v3/order/place\n(PIN + Readback + Cap Guardrail)"| BROKER_EXEC["Broker Order Execution API\n(Upstox / DhanHQ Live)"]
    BROKER_EXEC -->|"Order Receipt & Slippage"| AUDIT["Immutable Call & Trade Audit Log"]
```

**How the MCP + OpenAPI Layer Works in Production:**
- **Broker Market Data Ingestion:** Upstox / DhanHQ WebSocket APIs stream real-time NSE ticks (`LTP`, bid/ask depth, cumulative volume) into the trigger engine.
- **Gemini Live <-> MCP Server:** During an active voice call, Gemini Live delegates every factual lookup and trade action to an MCP server generated from OpenAPI specifications:
  - `market.get_quote` / `market.get_technicals` — fetches live quote, VWAP, 52W range, and order-book depth from the Broker Data API.
  - `research.get_filings_and_news` — fetches NSE corporate announcements and analyst commentary with source citations.
  - `risk.get_exposure_cap` — checks remaining intraday margin and daily exposure cap before proposing an order.
  - `security.verify_voice_pin` & `security.confirm_readback` — enforces Layer 1 & Layer 2 verification before unlocking order execution.
  - `broker.place_limit_order` — submits the validated `LIMIT` order to the Broker Order API and returns fill/slippage telemetry.

---

### 2. Implemented Demo Architecture (24/7 Hackathon MVP)

Because NSE markets are closed outside IST trading hours and live brokerage accounts require KYC/TOTP sessions, this repository implements a self-contained, 24/7 demo-ready architecture that preserves the real **Gemini Live API** audio pipeline, **Google Search Grounding**, **3-Layer Server-Side Guardrails**, and optional **Upstox Sandbox** order routing:

```mermaid
flowchart LR
    MOCK_MKT["Mock NSE Market Engine\n(8 Equities, 2.5s Ticks, Shock Simulator)"] -->|"Price / % Dip / Volume Breach"| MODAL["In-App Smartphone Call Modal\n(GSM Ringtone + Latency Telemetry)"]
    MODAL -->|"Answer Call"| UI["/call-experience\n(16kHz PCM Mic + 24kHz Audio Playback)"]
    UI <-->|"WebSocket (/ws/gemini-live)"| SERVER["Custom Node Server (server.ts)\nNext.js 16 + ws"]
    SERVER <-->|"ai.live.connect()\n(us-central1: gemini-live-2.5-flash-native-audio)"| LIVE_API["Vertex AI Gemini Live API\n(Native Audio + Function Calling)"]
    UI -->|"POST /api/gemini\n(global: gemini-3.8-flash)"| GROUNDING["Google Search Grounding\n& Co-Pilot Fallback"]
    UI & LIVE_API -->|"POST /api/broker\n(PIN -> Readback -> Cap & Slippage)"| BROKER["3-Layer Guardrail Executor\n(Upstox Sandbox API or Local Sim)"]
    BROKER -->|"Receipt + Transcript + Citations"| AUDIT_PAGE["/audit-log\n(Persisted Call & Order History)"]
```

**Key Differences in the Demo Implementation:**
- **Market Data:** Simulated 8-stock NSE watchlist (`TATAMOTORS`, `RELIANCE`, `INFY`, `HDFCBANK`, `ICICIBANK`, `TCS`, `ZOMATO`, `BAJFINANCE`) in [lib/mockData.ts](file:///d:/Aayush/development/voxtradeai/lib/mockData.ts) and [lib/store.ts](file:///d:/Aayush/development/voxtradeai/lib/store.ts), plus one-click **Healthy Dip (`-3.8%`)** and **Falling Knife (`-9.2%`)** shock generators on `/simulator`.
- **Call Channel:** Browser-based **In-App Smartphone VoIP Simulator** ([IncomingCallModal.tsx](file:///d:/Aayush/development/voxtradeai/components/VoiceCall/IncomingCallModal.tsx)) with synthesized WAV ringtone ([ringtone.wav](file:///d:/Aayush/development/voxtradeai/public/sounds/ringtone.wav)) and Web Audio API PCM capture/playback ([lib/voiceAudio.ts](file:///d:/Aayush/development/voxtradeai/lib/voiceAudio.ts)).
- **Tool Calling:** Directly registered as Gemini Live `functionDeclarations` inside [server.ts](file:///d:/Aayush/development/voxtradeai/server.ts) (`get_stock_context`, `verify_voice_pin`, `confirm_order_readback`, `place_limit_order`) rather than an external MCP server process.
- **Broker Execution:** Routes validated limit orders to `https://api-sandbox.upstox.com/v3/order/place` when `UPSTOX_SANDBOX_ACCESS_TOKEN` is configured, or falls back to the built-in Upstox/DhanHQ Sandbox simulator in [lib/brokerExecutor.ts](file:///d:/Aayush/development/voxtradeai/lib/brokerExecutor.ts).
- **Resilient Demo Fallback:** If Vertex AI / Gemini credentials are unavailable, `/api/gemini` and `/call-experience` seamlessly switch to a local context-aware co-pilot responder + browser `SpeechRecognition` / `speechSynthesis` fallback.

---

## 3-Layer Security Guardrail State Machine

Every trade routed through [app/api/broker/route.ts](file:///d:/Aayush/development/voxtradeai/app/api/broker/route.ts) and [lib/brokerExecutor.ts](file:///d:/Aayush/development/voxtradeai/lib/brokerExecutor.ts) is enforced server-side:

1. **Layer 1 — Voice PIN (`403` on failure):** Requires the trader's 4-digit Voice PIN (default `4829`) before readback.
2. **Layer 2 — Mandatory Verbal Readback (`422` on failure):** Blocks execution unless `readbackConfirmed === true` after reading back symbol, quantity, and limit price.
3. **Layer 3 — Hard Daily Exposure Cap & Slippage Guard (`422` on failure):** Blocks orders whose notional (`qty * limitPrice`) exceeds remaining daily exposure (default `₹50,000` cap, `₹12,400` used -> `₹37,600` remaining) or whose adverse slippage exceeds `maxSlippagePct` (default `0.50%`).

---

## Tech Stack

- **Framework:** Next.js `16.5.0` (App Router, Turbopack), React `19.3.1`, TypeScript
- **Custom Realtime Server:** Node.js `http` + `ws` (`/ws/gemini-live`) via `tsx` ([server.ts](file:///d:/Aayush/development/voxtradeai/server.ts))
- **AI & Voice:** `@google/genai` (Vertex AI `gemini-live-2.5-flash-native-audio` in `us-central1` + `gemini-3.8-flash` with `googleSearch` in `global`, plus Google AI Studio fallback)
- **State & Data:** Zustand (`persist` to `localStorage`), TanStack React Query
- **UI & Audio:** Tailwind CSS v4, Radix UI, Framer Motion, Lucide Icons, Web Audio API (`16kHz` PCM capture / `24kHz` PCM playback)

---

## Routes & API Endpoints

| Route | Purpose |
| --- | --- |
| `/` | Landing overview, 3-layer security summary, instant demo call launcher |
| `/dashboard` | Live NSE watchlist, No-Code Trigger Builder, Broker & Security Guardrail settings |
| `/simulator` | One-click **Healthy Dip** & **Falling Knife** shocks + custom shock injector & live chart |
| `/call-experience` | Full-duplex voice call UI, live waveform, barge-in, quick-chips, 3-layer execution panel |
| `/audit-log` | Timestamped call transcripts, grounded news citations, broker order receipts & verdicts |
| `WS /ws/gemini-live` | Bidirectional `16kHz`/`24kHz` PCM audio + tool-call relay to Gemini Live API |
| `POST /api/gemini` | 15-second pre-call grounded brief & Q&A fallback (`gemini-3.8-flash` + `googleSearch`) |
| `POST /api/broker` | Server-side 3-layer guardrail validation + Upstox Sandbox / local sandbox execution |
| `GET/POST /api/voice` | VoIP session metadata, codec config, and active AI provider telemetry |
| `GET /api/health` | Cloud Run container health endpoint |

---

## Environment Configuration

Copy `.env.local.example` to `.env.local` (or `.env`):

```env
# Vertex AI (Recommended for gemini-live-2.5-flash-native-audio + gemini-3.8-flash)
GEMINI_API_KEY=
CLOUD_PROJECT_ID=your_gcp_project_id
GOOGLE_APPLICATION_CREDENTIALS=C:\path\to\service-account.json

# Optional Model / Region Overrides
# GEMINI_MODEL=gemini-3.8-flash
# GEMINI_LIVE_MODEL=gemini-live-2.5-flash-native-audio
# GEMINI_TEXT_LOCATION=global
# GEMINI_LIVE_LOCATION=us-central1

# Optional: Real Upstox Sandbox Order Placement (uses local simulator if omitted)
UPSTOX_SANDBOX_ACCESS_TOKEN=
```

> **Authentication Notes:**
> - **Vertex AI (Local):** Set `CLOUD_PROJECT_ID` and `GOOGLE_APPLICATION_CREDENTIALS` pointing to a Service Account JSON with the **Vertex AI User** (`roles/aiplatform.user`) role.
> - **Vertex AI (Cloud Run):** Set `GOOGLE_GENAI_USE_VERTEXAI=true` and `CLOUD_PROJECT_ID` and attach your Service Account in Cloud Run settings (no JSON file upload needed).
> - **Google AI Studio:** Omit `CLOUD_PROJECT_ID` / `GOOGLE_APPLICATION_CREDENTIALS` and set a standard `AIza...` `GEMINI_API_KEY`.

---

## Running Locally

```powershell
npm install
npm run dev
```

*(Uses `tsx watch server.ts` so both Next.js and `/ws/gemini-live` run on `http://localhost:3000`.)*

### Quick 4-Step Demo Flow
1. **`/dashboard`:** Inspect the live NSE watchlist and armed triggers (default Voice PIN `4829`, Daily Cap `₹50,000`).
2. **`/simulator`:** Click **Trigger Healthy Dip (-3.8%) & Ring Call** on `TATAMOTORS` -> click **Answer** on the Incoming Call Modal.
3. **`/call-experience`:** Listen to the 15-second brief, ask questions via mic or quick-chips (e.g., *"Buy 15 shares instead of 20"*), then complete **Layer 1 (PIN `4829`) -> Layer 2 (`YES`) -> Layer 3 (`Execute`)**.
4. **`/audit-log`:** Review the saved transcript, grounded sources, slippage %, and order receipt.

---

## Deploying to Google Cloud Run

The repository includes [Dockerfile](file:///d:/Aayush/development/voxtradeai/Dockerfile) and [.dockerignore](file:///d:/Aayush/development/voxtradeai/.dockerignore) configured for Cloud Run (`PORT=8080`, `0.0.0.0` binding, graceful `SIGTERM` handling, and metadata ADC support):

```powershell
gcloud run deploy voxtrade-ai `
  --source . `
  --region us-central1 `
  --allow-unauthenticated `
  --service-account vertex-express@gen-lang-client-0824076673.iam.gserviceaccount.com `
  --set-env-vars "GOOGLE_GENAI_USE_VERTEXAI=true,CLOUD_PROJECT_ID=gen-lang-client-0824076673" `
  --timeout 3600 `
  --max-instances 1
```
