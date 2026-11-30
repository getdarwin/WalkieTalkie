// Transcribes call recordings with Deepgram's pre-recorded API (native fetch, no SDK).
//
// Model nova-3. With no per-line language we send `language=multi` (code-switching,
// auto-detect) plus hints for the languages these IVRs speak; hints bias detection
// but don't restrict it. A per-line language from the directory is sent as-is.
// smart_format adds punctuation and, where the language supports it, numerals —
// which is what lets parseOtp() find spoken codes as digits.

const DEEPGRAM_LISTEN_URL = 'https://api.deepgram.com/v1/listen';
const DEEPGRAM_MODEL = 'nova-3';
const LANGUAGE_HINTS = ['es', 'pt', 'en'];
const TIMEOUT_MS = 60_000;

/**
 * Builds the /v1/listen URL for a recording.
 *
 * @param {string|null} [language]  ISO-639-1 code forced for the line, or null to auto-detect
 * @returns {string}
 */
function buildListenUrl(language = null) {
  const params = new URLSearchParams({ model: DEEPGRAM_MODEL, smart_format: 'true' });
  if (language) {
    params.set('language', language);
  } else {
    params.set('language', 'multi');
    for (const hint of LANGUAGE_HINTS) params.append('language_hint', hint);
  }
  return `${DEEPGRAM_LISTEN_URL}?${params.toString()}`;
}

/**
 * Pulls the transcript text out of a Deepgram response.
 *
 * @param {object} body  parsed JSON response
 * @returns {string|null}
 */
function extractTranscript(body) {
  const transcript = body?.results?.channels?.[0]?.alternatives?.[0]?.transcript;
  if (typeof transcript !== 'string') return null;
  const trimmed = transcript.trim();
  return trimmed || null;
}

/**
 * Transcribes an MP3 buffer. Returns null when DEEPGRAM_API_KEY is not set,
 * the request fails, or nothing was said. Never throws.
 *
 * @param {Buffer} buffer  MP3 audio
 * @param {{ language?: string|null, apiKey?: string, fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<string|null>}
 */
async function transcribeRecording(buffer, { language = null, apiKey = process.env.DEEPGRAM_API_KEY, fetchImpl = fetch } = {}) {
  if (!apiKey || !buffer || buffer.length === 0) return null;

  try {
    const res = await fetchImpl(buildListenUrl(language), {
      method: 'POST',
      headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'audio/mpeg' },
      body: buffer,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[transcription] Deepgram HTTP ${res.status}: ${detail.slice(0, 200)}`);
      return null;
    }
    return extractTranscript(await res.json());
  } catch (err) {
    console.error('[transcription] Deepgram request failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

module.exports = { transcribeRecording, buildListenUrl, extractTranscript };
