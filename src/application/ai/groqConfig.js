const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const KRYVO_CHAT_COMPLETIONS_URL = 'https://kryvo.devmindaptix.com/api/v1/chat/completions';

const normalizeChatUrl = (rawUrl) => {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
};

const isKryvoActive = () => {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (provider === 'groq') return false;
  if (provider === 'kryvo') return true;
  return Boolean(process.env.KRYVO_API_KEY?.trim());
};

export const getGroqApiKey = () => {
  if (isKryvoActive()) {
    return (
      process.env.KRYVO_API_KEY?.trim() ||
      process.env.GROQ_API_KEY?.trim() ||
      process.env.COMMUNITY_AI_API_KEY?.trim() ||
      ''
    );
  }
  return process.env.GROQ_API_KEY?.trim() || process.env.COMMUNITY_AI_API_KEY?.trim() || '';
};

// COMMUNITY_AI_MODEL previously configured a different provider. Groq uses its
// own model identifier, so the old value (for example "gemini") is ignored.
export const getGroqModel = () => {
  if (isKryvoActive()) {
    return process.env.KRYVO_MODEL?.trim() || process.env.GROQ_MODEL?.trim() || 'kryvo';
  }
  return process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b';
};

export const getGroqChatCompletionsUrl = () => {
  const customUrl = process.env.AI_BASE_URL?.trim() || process.env.GROQ_BASE_URL?.trim();
  if (customUrl) return normalizeChatUrl(customUrl);
  return isKryvoActive() ? KRYVO_CHAT_COMPLETIONS_URL : GROQ_CHAT_COMPLETIONS_URL;
};

export const getAiTimeoutMs = (defaultGroqMs = 10000) => {
  const configured = Number(process.env.AI_TIMEOUT_MS);
  if (Number.isFinite(configured) && configured > 0) return configured;
  const usesCustomOrKryvo =
    isKryvoActive() || Boolean(process.env.AI_BASE_URL?.trim() || process.env.GROQ_BASE_URL?.trim());
  return usesCustomOrKryvo ? Math.max(defaultGroqMs, 25000) : defaultGroqMs;
};

export const getVisionAiConfig = () => {
  const groqKey = process.env.GROQ_API_KEY?.trim() || process.env.COMMUNITY_AI_API_KEY?.trim() || '';
  const customVisionUrl = process.env.GROQ_VISION_BASE_URL?.trim();
  if (customVisionUrl) {
    return {
      apiKey: groqKey || getGroqApiKey(),
      url: normalizeChatUrl(customVisionUrl),
      model: process.env.GROQ_VISION_MODEL?.trim() || 'qwen/qwen3.8-27b',
    };
  }
  if (groqKey) {
    return {
      apiKey: groqKey,
      url: GROQ_CHAT_COMPLETIONS_URL,
      model: process.env.GROQ_VISION_MODEL?.trim() || 'qwen/qwen3.8-27b',
    };
  }
  return {
    apiKey: getGroqApiKey(),
    url: getGroqChatCompletionsUrl(),
    model: process.env.GROQ_VISION_MODEL?.trim() || getGroqModel(),
  };
};
