import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAiTimeoutMs,
  getGroqApiKey,
  getGroqChatCompletionsUrl,
  getGroqModel,
  getVisionAiConfig,
} from '../src/application/ai/groqConfig.js';

const ENV_KEYS = [
  'AI_PROVIDER',
  'AI_BASE_URL',
  'AI_TIMEOUT_MS',
  'GROQ_API_KEY',
  'GROQ_BASE_URL',
  'GROQ_MODEL',
  'GROQ_VISION_MODEL',
  'GROQ_VISION_BASE_URL',
  'KRYVO_API_KEY',
  'KRYVO_MODEL',
  'COMMUNITY_AI_API_KEY',
  'COMMUNITY_AI_MODEL',
];

const snapshotEnv = (t) => {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  t.after(() => ENV_KEYS.forEach((key) => {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }));
  ENV_KEYS.forEach((key) => delete process.env[key]);
};

test('existing community key works for Groq and legacy gemini model is ignored', (t) => {
  snapshotEnv(t);

  process.env.COMMUNITY_AI_API_KEY = 'test-groq-key';
  process.env.COMMUNITY_AI_MODEL = 'gemini';
  assert.equal(getGroqApiKey(), 'test-groq-key');
  assert.equal(getGroqModel(), 'openai/gpt-oss-20b');
  assert.equal(getGroqChatCompletionsUrl(), 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(getAiTimeoutMs(10000), 10000);
});

test('KRYVO_API_KEY switches text AI to Kryvo endpoint, model, and 25s timeout', (t) => {
  snapshotEnv(t);

  process.env.KRYVO_API_KEY = 'kryvo_test_123';
  assert.equal(getGroqApiKey(), 'kryvo_test_123');
  assert.equal(getGroqModel(), 'kryvo');
  assert.equal(getGroqChatCompletionsUrl(), 'https://kryvo.devmindaptix.com/api/v1/chat/completions');
  assert.equal(getAiTimeoutMs(10000), 25000);

  process.env.KRYVO_MODEL = 'qwen3:30b-a3b-instruct-2507-q4_K_M';
  assert.equal(getGroqModel(), 'qwen3:30b-a3b-instruct-2507-q4_K_M');
});

test('AI_PROVIDER=groq forces Groq even when KRYVO_API_KEY is present, and custom base URL normalizes', (t) => {
  snapshotEnv(t);

  process.env.KRYVO_API_KEY = 'kryvo_test_123';
  process.env.GROQ_API_KEY = 'gsk_test_456';
  process.env.AI_PROVIDER = 'groq';
  assert.equal(getGroqApiKey(), 'gsk_test_456');
  assert.equal(getGroqModel(), 'openai/gpt-oss-20b');
  assert.equal(getGroqChatCompletionsUrl(), 'https://api.groq.com/openai/v1/chat/completions');

  process.env.AI_BASE_URL = 'https://kryvo.devmindaptix.com/api/v1/';
  assert.equal(getGroqChatCompletionsUrl(), 'https://kryvo.devmindaptix.com/api/v1/chat/completions');
});

test('getVisionAiConfig keeps Groq for images when GROQ_API_KEY is set alongside KRYVO_API_KEY', (t) => {
  snapshotEnv(t);

  process.env.KRYVO_API_KEY = 'kryvo_test_123';
  process.env.GROQ_API_KEY = 'gsk_vision_789';

  const withGroq = getVisionAiConfig();
  assert.equal(withGroq.apiKey, 'gsk_vision_789');
  assert.equal(withGroq.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(withGroq.model, 'qwen/qwen3.8-27b');

  delete process.env.GROQ_API_KEY;
  const fallback = getVisionAiConfig();
  assert.equal(fallback.apiKey, 'kryvo_test_123');
  assert.equal(fallback.url, 'https://kryvo.devmindaptix.com/api/v1/chat/completions');
  assert.equal(fallback.model, 'kryvo');
});
