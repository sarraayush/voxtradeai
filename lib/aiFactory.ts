import { GoogleGenAI, type GoogleGenAIOptions } from '@google/genai';

export interface ResolvedAIConfig {
  configured: boolean;
  provider: 'vertex_ai' | 'gemini_developer_api' | 'none';
  authMethod: 'api_key' | 'adc_service_account' | 'none';
  apiKey: string | null;
  project?: string;
  textLocation?: string;
  liveLocation?: string;
  textModel: string;
  liveModel: string;
}

let upstreamAuthRejectedReason: string | null = null;

export function markUpstreamAuthRejected(reason: string) {
  if (!upstreamAuthRejectedReason) {
    upstreamAuthRejectedReason = reason;
    console.info(
      `[VoxTrade AI] Upstream Gemini/Vertex auth unavailable (${reason}). Running in demo co-pilot mode.`
    );
  }
}

export function isUpstreamAuthRejected(): boolean {
  return upstreamAuthRejectedReason !== null;
}

export function resolveAIConfig(): ResolvedAIConfig {
  const rawKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey =
    rawKey && rawKey !== 'your_gemini_api_key_here' ? rawKey : null;

  const hasAdcFile = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
  const project =
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.CLOUD_PROJECT_ID?.trim() ||
    process.env.VERTEX_PROJECT_ID?.trim() ||
    undefined;

  const isCloudRunAdc = Boolean(
    project &&
      (process.env.K_SERVICE ||
        (process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true' &&
          (!apiKey || apiKey.startsWith('AQ.'))))
  );
  const hasAdc = hasAdcFile || isCloudRunAdc;

  const explicitLoc =
    process.env.GOOGLE_CLOUD_LOCATION?.trim() ||
    process.env.CLOUD_LOCATION?.trim() ||
    process.env.VERTEX_LOCATION?.trim() ||
    undefined;

  const textLocation =
    process.env.GEMINI_TEXT_LOCATION?.trim() ||
    explicitLoc ||
    (project ? 'global' : undefined);

  const liveLocation =
    process.env.GEMINI_LIVE_LOCATION?.trim() ||
    explicitLoc ||
    (project ? 'us-central1' : undefined);

  const isVertex =
    process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true' ||
    Boolean(apiKey?.startsWith('AQ.')) ||
    Boolean(hasAdc && project);

  if (!apiKey && !(hasAdc && project)) {
    return {
      configured: false,
      provider: 'none',
      authMethod: 'none',
      apiKey: null,
      textModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
      liveModel:
        process.env.GEMINI_LIVE_MODEL?.trim() ||
        'gemini-live-2.5-flash-native-audio',
    };
  }

  if (isVertex) {
    const useAdc = Boolean(hasAdc && project);
    return {
      configured: true,
      provider: 'vertex_ai',
      authMethod: useAdc ? 'adc_service_account' : 'api_key',
      apiKey: useAdc ? null : apiKey,
      project,
      textLocation,
      liveLocation,
      textModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
      liveModel:
        process.env.GEMINI_LIVE_MODEL?.trim() ||
        'gemini-live-2.5-flash-native-audio',
    };
  }

  return {
    configured: true,
    provider: 'gemini_developer_api',
    authMethod: 'api_key',
    apiKey,
    textModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    liveModel:
      process.env.GEMINI_LIVE_MODEL?.trim() ||
      'gemini-2.5-flash-native-audio-preview-09-2025',
  };
}

export function createGoogleGenAIClient(purpose: 'text' | 'live' = 'text'): {
  ai: GoogleGenAI | null;
  config: ResolvedAIConfig;
} {
  const config = resolveAIConfig();
  if (!config.configured || upstreamAuthRejectedReason) {
    return { ai: null, config };
  }

  const targetLocation =
    purpose === 'live' ? config.liveLocation : config.textLocation;

  const options: GoogleGenAIOptions =
    config.provider === 'vertex_ai'
      ? {
          vertexai: true,
          ...(config.project ? { project: config.project } : {}),
          ...(targetLocation ? { location: targetLocation } : {}),
          ...(config.apiKey ? { apiKey: config.apiKey } : {}),
        }
      : {
          apiKey: config.apiKey!,
        };

  return {
    ai: new GoogleGenAI(options),
    config,
  };
}
