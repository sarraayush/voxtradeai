import type {
  BrokerId,
  SecurityLayerStatus,
  TradeOrder,
  TradingMode,
} from './types';

export interface BrokerExecutionInput {
  symbol: string;
  instrumentKey: string;
  side: 'BUY' | 'SELL';
  qty: number;
  limitPrice: number;
  ltp: number;
  brokerId: BrokerId;
  tradingMode: TradingMode;
  pin: string;
  expectedPin: string;
  readbackConfirmed: boolean;
  dailyExposureCap: number;
  usedDailyExposure: number;
  maxSlippagePct: number;
}

export interface BrokerExecutionResult {
  httpStatus: number;
  ok: boolean;
  message: string;
  order?: TradeOrder;
  guardrailVerdict: SecurityLayerStatus;
}

export async function executeProtectedLimitOrder(
  input: BrokerExecutionInput
): Promise<BrokerExecutionResult> {
  const {
    symbol,
    instrumentKey,
    side,
    qty,
    limitPrice,
    ltp,
    brokerId,
    tradingMode,
    pin,
    expectedPin,
    readbackConfirmed,
    dailyExposureCap,
    usedDailyExposure,
    maxSlippagePct,
  } = input;

  // Validate basic numeric fields
  if (!symbol || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(limitPrice) || limitPrice <= 0) {
    const verdict: SecurityLayerStatus = {
      layer1Pin: 'failed',
      layer2Readback: 'pending',
      layer3Cap: 'pending',
      pinAttempts: 1,
      failureReason: 'Invalid order parameters (symbol, qty, or limitPrice).',
    };
    return {
      httpStatus: 400,
      ok: false,
      message: verdict.failureReason!,
      guardrailVerdict: verdict,
    };
  }

  // LAYER 1: Voice PIN verification
  if (!pin || pin.trim() !== expectedPin.trim()) {
    const verdict: SecurityLayerStatus = {
      layer1Pin: 'failed',
      layer2Readback: 'pending',
      layer3Cap: 'pending',
      pinAttempts: 1,
      failureReason: 'Layer 1 Blocked: Invalid 4-digit Voice PIN.',
    };
    return {
      httpStatus: 403,
      ok: false,
      message: verdict.failureReason!,
      guardrailVerdict: verdict,
    };
  }

  // LAYER 2: Mandatory Verbal Readback confirmation
  if (!readbackConfirmed) {
    const verdict: SecurityLayerStatus = {
      layer1Pin: 'verified',
      layer2Readback: 'rejected',
      layer3Cap: 'pending',
      pinAttempts: 1,
      failureReason:
        'Layer 2 Blocked: Mandatory verbal readback confirmation is required before order routing.',
    };
    return {
      httpStatus: 422,
      ok: false,
      message: verdict.failureReason!,
      guardrailVerdict: verdict,
    };
  }

  // LAYER 3: Hard Daily Exposure Cap & Slippage Guard
  const notional = Number((qty * limitPrice).toFixed(2));
  const remainingCap = Math.max(0, Number((dailyExposureCap - usedDailyExposure).toFixed(2)));

  if (notional > remainingCap) {
    const verdict: SecurityLayerStatus = {
      layer1Pin: 'verified',
      layer2Readback: 'confirmed',
      layer3Cap: 'blocked',
      pinAttempts: 1,
      failureReason: `Layer 3 Blocked: Order notional ₹${notional.toLocaleString('en-IN')} exceeds remaining daily exposure cap of ₹${remainingCap.toLocaleString('en-IN')}.`,
    };
    const rejectedOrder: TradeOrder = {
      id: `ord-${Date.now()}`,
      brokerOrderId: 'BLOCKED-CAP',
      brokerId,
      tradingMode,
      symbol,
      instrumentKey,
      side,
      qty,
      limitPrice,
      executedPrice: 0,
      slippagePct: 0,
      notionalValue: notional,
      status: 'REJECTED',
      executionSource: 'local_sandbox_sim',
      guardrailVerdict: verdict,
      rejectionReason: verdict.failureReason,
      timestamp: new Date().toISOString(),
    };
    return {
      httpStatus: 422,
      ok: false,
      message: verdict.failureReason!,
      order: rejectedOrder,
      guardrailVerdict: verdict,
    };
  }

  // Slippage check: for BUY LIMIT, reject if limitPrice exceeds LTP by more than maxSlippagePct
  // For SELL LIMIT, reject if limitPrice is below LTP by more than maxSlippagePct
  const adverseSlippagePct =
    ltp > 0
      ? side === 'BUY'
        ? ((limitPrice - ltp) / ltp) * 100
        : ((ltp - limitPrice) / ltp) * 100
      : 0;

  if (adverseSlippagePct > maxSlippagePct) {
    const verdict: SecurityLayerStatus = {
      layer1Pin: 'verified',
      layer2Readback: 'confirmed',
      layer3Cap: 'blocked',
      pinAttempts: 1,
      failureReason: `Layer 3 Blocked: Limit price slippage (+${adverseSlippagePct.toFixed(2)}%) exceeds max allowed tolerance (${maxSlippagePct.toFixed(2)}%).`,
    };
    const rejectedOrder: TradeOrder = {
      id: `ord-${Date.now()}`,
      brokerOrderId: 'BLOCKED-SLIPPAGE',
      brokerId,
      tradingMode,
      symbol,
      instrumentKey,
      side,
      qty,
      limitPrice,
      executedPrice: 0,
      slippagePct: Number(adverseSlippagePct.toFixed(2)),
      notionalValue: notional,
      status: 'REJECTED',
      executionSource: 'local_sandbox_sim',
      guardrailVerdict: verdict,
      rejectionReason: verdict.failureReason,
      timestamp: new Date().toISOString(),
    };
    return {
      httpStatus: 422,
      ok: false,
      message: verdict.failureReason!,
      order: rejectedOrder,
      guardrailVerdict: verdict,
    };
  }

  const passedVerdict: SecurityLayerStatus = {
    layer1Pin: 'verified',
    layer2Readback: 'confirmed',
    layer3Cap: 'passed',
    pinAttempts: 1,
  };

  // Optional real Upstox Sandbox API execution
  const upstoxToken = process.env.UPSTOX_SANDBOX_ACCESS_TOKEN?.trim();
  let brokerOrderId =
    brokerId === 'upstox'
      ? `UPX-SBX-${Math.floor(100000 + Math.random() * 900000)}`
      : `DHN-SBX-${Math.floor(100000 + Math.random() * 900000)}`;
  let executionSource: TradeOrder['executionSource'] = 'local_sandbox_sim';

  if (upstoxToken && brokerId === 'upstox') {
    try {
      const upstoxRes = await fetch(
        'https://api-sandbox.upstox.com/v3/order/place',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${upstoxToken}`,
          },
          body: JSON.stringify({
            quantity: qty,
            product: 'D',
            validity: 'DAY',
            price: limitPrice,
            tag: 'voxtrade-ai',
            instrument_token: instrumentKey,
            order_type: 'LIMIT',
            transaction_type: side,
            disclosed_quantity: 0,
            trigger_price: 0,
            is_amo: false,
          }),
        }
      );

      if (upstoxRes.ok) {
        const data = (await upstoxRes.json()) as {
          data?: { order_ids?: string[]; order_id?: string };
        };
        const remoteId = data?.data?.order_ids?.[0] || data?.data?.order_id;
        if (remoteId) {
          brokerOrderId = remoteId;
          executionSource = 'upstox_sandbox_api';
        }
      }
    } catch (err) {
      console.warn('[Upstox Sandbox Fallback]', err);
    }
  }

  // Realistic fill price slightly at or better than limit
  const improvementFactor = side === 'BUY' ? 0.9992 : 1.0005;
  const executedPrice = Number((limitPrice * improvementFactor).toFixed(2));
  const actualSlippagePct =
    ltp > 0
      ? Number((((executedPrice - ltp) / ltp) * 100).toFixed(2))
      : 0;
  const filledNotional = Number((qty * executedPrice).toFixed(2));

  const filledOrder: TradeOrder = {
    id: `ord-${Date.now()}`,
    brokerOrderId,
    brokerId,
    tradingMode,
    symbol,
    instrumentKey,
    side,
    qty,
    limitPrice,
    executedPrice,
    slippagePct: actualSlippagePct,
    notionalValue: filledNotional,
    status: 'FILLED',
    executionSource,
    guardrailVerdict: passedVerdict,
    timestamp: new Date().toISOString(),
  };

  return {
    httpStatus: 200,
    ok: true,
    message: `Limit order FILLED via ${
      executionSource === 'upstox_sandbox_api'
        ? 'Upstox Sandbox API'
        : brokerId === 'upstox'
        ? 'Upstox Sandbox Simulator'
        : 'DhanHQ Sandbox Simulator'
    } (${brokerOrderId}).`,
    order: filledOrder,
    guardrailVerdict: passedVerdict,
  };
}
