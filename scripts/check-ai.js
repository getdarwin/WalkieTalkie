// Smoke test for the AI providers, using the keys in .env (never printed).
//   node scripts/check-ai.js
// Claude: sends the real keypress-classifier request for two phrases and prints
// what comes back (catches a 400 on the request shape, which the live path would
// swallow). Deepgram: checks that the key authenticates.
require('dotenv').config();
const { buildLlmRequest, parseLlmKeypress } = require('../src/services/ivrKeypress');

const PHRASES = [
  { text: 'Si querés seguir, dale al numerito ocho por favor', expect: '8' },
  { text: 'Su código de verificación de WhatsApp es 1 6 9 4 2 9', expect: null },
];

async function checkClaude() {
  if (!process.env.ANTHROPIC_API_KEY) return console.log('Claude:   ANTHROPIC_API_KEY no está en .env — salteado');
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
  for (const { text, expect } of PHRASES) {
    const started = Date.now();
    try {
      const res = await client.beta.messages.create(buildLlmRequest(text));
      const raw = (res.content || []).find((b) => b.type === 'text')?.text;
      const parsed = parseLlmKeypress(raw);
      const got = parsed ? parsed.digit : null;
      const ok = got === expect ? 'OK ' : 'MAL';
      console.log(`Claude:   ${ok} ${Date.now() - started}ms stop=${res.stop_reason} modelo=${res.model} respuesta=${raw}  ← "${text}"`);
    } catch (err) {
      console.log(`Claude:   ERROR ${err.status ?? ''} ${err.message}`);
    }
  }
}

async function checkDeepgram() {
  if (!process.env.DEEPGRAM_API_KEY) return console.log('Deepgram: DEEPGRAM_API_KEY no está en .env — salteado');
  const res = await fetch('https://api.deepgram.com/v1/projects', {
    headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` },
  });
  console.log(`Deepgram: ${res.ok ? 'OK, la key autentica' : `ERROR HTTP ${res.status}`}`);
}

(async () => {
  await checkClaude();
  await checkDeepgram();
})();
