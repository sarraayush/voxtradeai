import { NextResponse } from 'next/server';
import {
  runGeminiGroundedQuery,
  type GeminiRequestPayload,
} from '@/lib/geminiClient';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GeminiRequestPayload;
    if (!body?.event || !body?.stock || !body?.mode) {
      return NextResponse.json(
        { error: 'Missing required fields: mode, event, stock' },
        { status: 400 }
      );
    }

    const result = await runGeminiGroundedQuery(body);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[POST /api/gemini]', error);
    return NextResponse.json(
      { error: 'Failed to process Gemini grounded request' },
      { status: 500 }
    );
  }
}
