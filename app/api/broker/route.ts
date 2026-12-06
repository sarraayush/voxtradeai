import { NextResponse } from 'next/server';
import {
  executeProtectedLimitOrder,
  type BrokerExecutionInput,
} from '@/lib/brokerExecutor';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<BrokerExecutionInput>;

    const result = await executeProtectedLimitOrder({
      symbol: body.symbol ?? '',
      instrumentKey: body.instrumentKey ?? 'NSE_EQ|INE155A01022',
      side: body.side ?? 'BUY',
      qty: Number(body.qty ?? 0),
      limitPrice: Number(body.limitPrice ?? 0),
      ltp: Number(body.ltp ?? body.limitPrice ?? 0),
      brokerId: body.brokerId ?? 'upstox',
      tradingMode: body.tradingMode ?? 'sandbox',
      pin: String(body.pin ?? ''),
      expectedPin: String(body.expectedPin ?? '4829'),
      readbackConfirmed: Boolean(body.readbackConfirmed),
      dailyExposureCap: Number(body.dailyExposureCap ?? 50_000),
      usedDailyExposure: Number(body.usedDailyExposure ?? 0),
      maxSlippagePct: Number(body.maxSlippagePct ?? 0.5),
    });

    return NextResponse.json(result, { status: result.httpStatus });
  } catch (error) {
    console.error('[POST /api/broker]', error);
    return NextResponse.json(
      { ok: false, message: 'Broker execution error' },
      { status: 500 }
    );
  }
}
