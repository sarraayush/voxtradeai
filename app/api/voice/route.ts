import { NextResponse } from 'next/server';

function getVoiceStatus(callId?: string) {
  const rawGemini = process.env.GEMINI_API_KEY?.trim();
  const geminiConfigured = Boolean(
    rawGemini && rawGemini !== 'your_gemini_api_key_here'
  );
  const upstoxSandboxConfigured = Boolean(
    process.env.UPSTOX_SANDBOX_ACCESS_TOKEN?.trim()
  );

  return {
    sessionId: callId ?? `voip-${Date.now()}`,
    channel: 'in_app_voip_webrtc',
    wsPath: '/ws/gemini-live',
    codec: {
      input: 'audio/pcm;rate=16000;channels=1;format=int16',
      output: 'audio/pcm;rate=24000;channels=1;format=int16',
    },
    bargeInSupported: true,
    geminiConfigured,
    upstoxSandboxConfigured,
    connectionMode: geminiConfigured ? 'gemini_live' : 'simulated_fallback',
    estimatedLatencyMs: geminiConfigured ? 260 : 48,
  };
}

export async function GET() {
  return NextResponse.json(getVoiceStatus());
}

export async function POST(request: Request) {
  let symbol = 'TATAMOTORS';
  try {
    const body = (await request.json()) as { symbol?: string; eventId?: string };
    if (body?.symbol) symbol = body.symbol;
  } catch {
    // optional body
  }

  return NextResponse.json({
    ...getVoiceStatus(`voip-${symbol.toLowerCase()}-${Date.now()}`),
    symbol,
  });
}
