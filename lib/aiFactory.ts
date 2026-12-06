import { GoogleGenAI, type GoogleGenAIOptions } from '@google/genai';

export interface ResolvedAIConfig {
  configured: boolean;
  provider: 'vertex_ai' | 'gemini_developer_api' | 'none';
  authMethod: 'api_key' | 'adc_service_account' | 'none';
  apiKey: string | null;
  project?: string;
  location?: string;
  textModel: string;
  liveModel: string;
}

export function resolveAIConfig(): ResolvedAIConfig {
  const rawKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey =
    rawKey && rawKey !== 'your_gemini_api_key_here' ? rawKey : null;

  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
  const project =
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.VERTEX_PROJECT_ID?.trim() ||
    undefined;
  const location =
    process.env.GOOGLE_CLOUD_LOCATION?.trim() ||
    process.env.VERTEX_LOCATION?.trim() ||
    (project ? 'asia-south1' : undefined);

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
      liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
    };
  }

  if (isVertex) {
    // Prefer ADC / Service Account OAuth2 when GOOGLE_APPLICATION_CREDENTIALS + project are set,
    // because Vertex AI Live API (BidiGenerateContent) requires OAuth2/IAM auth.
    const useAdc = Boolean(hasAdc && project);
    return {
      configured: true,
      provider: 'vertex_ai',
      authMethod: useAdc ? 'adc_service_account' : 'api_key',
      apiKey: useAdc ? null : apiKey,
      project,
      location,
      textModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
      liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
    };
  }

  return {
    configured: true,
    provider: 'gemini_developer_api',
    authMethod: 'api_key',
    apiKey,
    textModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
    liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
  };
}

export function createGoogleGenAIClient(): {
  ai: GoogleGenAI | null;
  config: ResolvedAIConfig;
} {
  const config = resolveAIConfig();
  if (!config.configured) {
    return { ai: null, config };
  }

  const options: GoogleGenAIOptions =
    config.provider === 'vertex_ai'
      ? {
          vertexai: true,
          ...(config.project ? { project: config.project } : {}),
          ...(config.location ? { location: config.location } : {}),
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
