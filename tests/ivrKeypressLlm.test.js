const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseLlmKeypress, detectKeypressWithLlm, detectKeypressSmart, buildLlmRequest } = require('../src/services/ivrKeypress');

// Mimics the Anthropic SDK: client.beta.messages.create → { stop_reason, content: [...] }
const fakeClient = (content, { fail = false, stopReason = 'end_turn' } = {}) => {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (args) => {
          calls.push(args);
          if (fail) throw new Error('boom');
          return {
            stop_reason: stopReason,
            stop_details: stopReason === 'refusal' ? { type: 'refusal', category: 'general_harms' } : null,
            content: [{ type: 'text', text: content }],
          };
        },
      },
    },
  };
};

test('parseLlmKeypress accepts a confident digit', () => {
  assert.deepEqual(parseLlmKeypress('{"key":"8","confidence":0.95}'), { digit: '8', confidence: 0.95 });
});

test('parseLlmKeypress accepts numeric and word keys', () => {
  assert.equal(parseLlmKeypress('{"key":8,"confidence":0.9}').digit, '8');
  assert.equal(parseLlmKeypress('{"key":"ocho","confidence":0.9}').digit, '8');
  assert.equal(parseLlmKeypress('{"key":"#","confidence":0.9}').digit, '#');
});

test('parseLlmKeypress rejects null key, low confidence, garbage', () => {
  assert.equal(parseLlmKeypress('{"key":null,"confidence":0.99}'), null);
  assert.equal(parseLlmKeypress('{"key":"8","confidence":0.4}'), null);
  assert.equal(parseLlmKeypress('{"key":"12","confidence":0.9}'), null);
  assert.equal(parseLlmKeypress('{"key":"<Say>hi</Say>","confidence":0.9}'), null);
  assert.equal(parseLlmKeypress('not json'), null);
  assert.equal(parseLlmKeypress(''), null);
});

test('detectKeypressWithLlm returns digit + matched text', async () => {
  const client = fakeClient('{"key":"8","confidence":0.92}');
  const r = await detectKeypressWithLlm('para seguir apretá el numerito ocho', { client });
  assert.equal(r.digit, '8');
  assert.match(r.matched, /numerito ocho/);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].output_config.format.type, 'json_schema');
});

test('detectKeypressWithLlm reads the text block even after a thinking block', async () => {
  const client = fakeClient('{"key":"9","confidence":0.9}');
  client.beta.messages.create = async () => ({
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"key":"9","confidence":0.9}' }],
  });
  const r = await detectKeypressWithLlm('para continuar marque el nueve por favor', { client });
  assert.equal(r.digit, '9');
});

test('detectKeypressWithLlm never presses on a refusal', async () => {
  const client = fakeClient('{"key":"8","confidence":0.99}', { stopReason: 'refusal' });
  assert.equal(await detectKeypressWithLlm('para continuar aprieta la tecla ocho', { client }), null);
});

test('buildLlmRequest: Sonnet 5.5 with thinking off, strict schema, fallback, no sampling params', () => {
  const req = buildLlmRequest('  press nine to continue  ', 'claude-sonnet-5-5');
  assert.equal(req.model, 'claude-sonnet-5-5');
  assert.deepEqual(req.thinking, { type: 'between_tools' });
  assert.equal(req.output_config.effort, 'low');
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  assert.deepEqual(req.output_config.format.schema.required, ['key', 'confidence']);
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(req.temperature, undefined);
  assert.equal(req.messages[0].content, 'press nine to continue');
});

test('buildLlmRequest: other models do not get between_tools (they reject it)', () => {
  assert.equal(buildLlmRequest('press nine to continue', 'claude-opus-5-5').thinking, undefined);
});

test('detectKeypressWithLlm skips very short fragments without calling the model', async () => {
  const client = fakeClient('{"key":"8","confidence":0.99}');
  assert.equal(await detectKeypressWithLlm('ocho', { client }), null);
  assert.equal(client.calls.length, 0);
});

test('detectKeypressWithLlm never throws when the model fails', async () => {
  const client = fakeClient('', { fail: true });
  assert.equal(await detectKeypressWithLlm('para continuar aprieta la tecla ocho', { client }), null);
});

test('detectKeypressSmart prefers the regex and does not call the model', async () => {
  const client = fakeClient('{"key":"1","confidence":0.99}');
  const r = await detectKeypressSmart('Para continuar, aprieta la tecla ocho', { client });
  assert.equal(r.digit, '8');
  assert.equal(r.source, 'regex');
  assert.equal(client.calls.length, 0);
});

test('detectKeypressSmart falls back to the model when the regex misses', async () => {
  const client = fakeClient('{"key":"8","confidence":0.9}');
  const r = await detectKeypressSmart('Si querés seguir, dale al numerito ocho', { client });
  assert.equal(r.digit, '8');
  assert.equal(r.source, 'llm');
});

test('detectKeypressSmart with useLlm=false stays regex-only', async () => {
  const client = fakeClient('{"key":"8","confidence":0.9}');
  assert.equal(await detectKeypressSmart('dale al numerito ocho', { useLlm: false, client }), null);
});
