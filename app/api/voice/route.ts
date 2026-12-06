import { NextResponse } from 'next/server';
import { resolveAIConfig } from '@/lib/aiFactory';

function getVoiceStatus(callId?: string) {
  const aiConfig = resolveAIConfig();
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
    geminiConfigured: aiConfig.configured,
    aiProvider: aiConfig.provider,
    aiAuthMethod: aiConfig.authMethod,
    vertexLocation: aiConfig.liveLocation ?? null,
    liveModel: aiConfig.liveModel,
    upstoxSandboxConfigured,
    connectionMode: aiConfig.configured ? 'gemini_live' : 'simulated_fallback',
    estimatedLatencyMs: aiConfig.configured ? 260 : 48,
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
