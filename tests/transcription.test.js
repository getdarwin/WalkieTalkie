const { test } = require('node:test');
const assert = require('node:assert/strict');
const { transcribeRecording, buildListenUrl, extractTranscript } = require('../src/services/transcription');

const deepgramBody = (transcript) => ({ results: { channels: [{ alternatives: [{ transcript }] }] } });

const fakeFetch = (response, { fail = false } = {}) => {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    if (fail) throw new Error('network down');
    return response;
  };
  impl.calls = calls;
  return impl;
};

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

test('buildListenUrl auto-detects with language=multi and es/pt/en hints when no line language', () => {
  const url = new URL(buildListenUrl());
  assert.equal(url.origin + url.pathname, 'https://api.deepgram.com/v1/listen');
  assert.equal(url.searchParams.get('model'), 'nova-3');
  assert.equal(url.searchParams.get('smart_format'), 'true');
  assert.equal(url.searchParams.get('language'), 'multi');
  assert.deepEqual(url.searchParams.getAll('language_hint'), ['es', 'pt', 'en']);
});

test('buildListenUrl forces the per-line language without hints', () => {
  const url = new URL(buildListenUrl('pt'));
  assert.equal(url.searchParams.get('language'), 'pt');
  assert.deepEqual(url.searchParams.getAll('language_hint'), []);
});

test('extractTranscript trims and maps empty speech to null', () => {
  assert.equal(extractTranscript(deepgramBody('  Su código es 169429. ')), 'Su código es 169429.');
  assert.equal(extractTranscript(deepgramBody('   ')), null);
  assert.equal(extractTranscript({}), null);
  assert.equal(extractTranscript(null), null);
});

test('transcribeRecording posts the MP3 with the token header', async () => {
  const fetchImpl = fakeFetch(okResponse(deepgramBody('Your code is 482913')));
  const text = await transcribeRecording(Buffer.from('mp3'), { apiKey: 'k', fetchImpl });
  assert.equal(text, 'Your code is 482913');
  assert.equal(fetchImpl.calls.length, 1);
  const { init } = fetchImpl.calls[0];
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Token k');
  assert.equal(init.headers['Content-Type'], 'audio/mpeg');
});

test('transcribeRecording returns null without a key or audio, without calling Deepgram', async () => {
  const fetchImpl = fakeFetch(okResponse(deepgramBody('x')));
  assert.equal(await transcribeRecording(Buffer.from('mp3'), { apiKey: '', fetchImpl }), null);
  assert.equal(await transcribeRecording(Buffer.alloc(0), { apiKey: 'k', fetchImpl }), null);
  assert.equal(fetchImpl.calls.length, 0);
});

test('transcribeRecording never throws on HTTP errors or network failures', async () => {
  const bad = fakeFetch({ ok: false, status: 401, text: async () => 'invalid credentials' });
  assert.equal(await transcribeRecording(Buffer.from('mp3'), { apiKey: 'k', fetchImpl: bad }), null);
  const down = fakeFetch(null, { fail: true });
  assert.equal(await transcribeRecording(Buffer.from('mp3'), { apiKey: 'k', fetchImpl: down }), null);
});
