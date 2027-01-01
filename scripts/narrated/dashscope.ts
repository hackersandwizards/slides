export const CLOUD_SAMPLE_RATE = 48_000;

export const DASHSCOPE = {
  provider: "dashscope",
  model: "qwen-audio-4-tts",
  input: {
    voice: "xunanchuan_v4",
    format: "wav",
    sample_rate: CLOUD_SAMPLE_RATE,
    rate: 1.12,
    instruction:
      "Speak like a calm, sharp, experienced CTO talking peer-to-peer to engineers at a conference. Natural unhurried rhythm with brief clear pauses between ideas, grounded and direct, no hype or theatrical drama.",
  },
} as const;

const ENDPOINT = "/api/v1/services/audio/tts/SpeechSynthesizer";
const HINT = "Check DASHSCOPE_API_KEY and quota, or rerun with --local.";

export function dashScopeBase(): URL {
  const base = URL.parse(
    process.env.DASHSCOPE_BASE_URL?.trim() || "https://dashscope-intl.aliyuncs.com",
  );
  if (!base || !isDashScopeTransport(base) || hasUrlCredentials(base) || base.search || base.hash)
    throw new Error(
      "DASHSCOPE_BASE_URL must be an HTTPS URL or HTTP on localhost or 127.0.0.1, without credentials, a query or a fragment.",
    );
  return base;
}

function isDashScopeTransport(url: URL): boolean {
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))
  );
}

function hasUrlCredentials(url: URL): boolean {
  return Boolean(url.username || url.password);
}

interface SpeechResponse {
  code?: unknown;
  message?: unknown;
  output?: { audio?: { url?: unknown } };
}

async function dashScopeFetch(url: URL, purpose: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: "manual" });
  } catch {
    throw new Error(`Could not reach DashScope to ${purpose}. ${HINT}`);
  }
}

async function readDashScopeJson(response: Response): Promise<SpeechResponse | undefined> {
  try {
    return (await response.json()) as SpeechResponse | undefined;
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

async function dashScopeError(response: Response): Promise<Error> {
  const body = await readDashScopeJson(response);
  const details = [body?.code, body?.message].filter((value) => typeof value === "string" && value);
  return new Error(
    `DashScope HTTP ${response.status}${details.length ? `: ${details.join(": ")}` : ""}. ${HINT}`,
  );
}

function dashScopeAudioUrl(body: SpeechResponse | undefined, base: URL): URL {
  const address = body?.output?.audio?.url;
  const audio = typeof address === "string" ? URL.parse(address) : null;
  if (
    !audio ||
    !["http:", "https:"].includes(audio.protocol) ||
    hasUrlCredentials(audio) ||
    (!audio.hostname.endsWith(".aliyuncs.com") && audio.host !== base.host)
  )
    throw new Error(`DashScope returned a missing or untrusted audio URL. ${HINT}`);
  return audio;
}

export async function dashScopeWav(base: URL, key: string, text: string): Promise<Buffer> {
  const endpoint = new URL(base);
  endpoint.pathname = base.pathname.replace(/\/$/, "") + ENDPOINT;
  const response = await dashScopeFetch(endpoint, "synthesize speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DASHSCOPE.model, input: { text, ...DASHSCOPE.input } }),
  });
  if (!response.ok) throw await dashScopeError(response);
  const audio = dashScopeAudioUrl(await readDashScopeJson(response), base);
  const wav = await dashScopeFetch(audio, "download the WAV");
  if (!wav.ok) throw await dashScopeError(wav);
  return Buffer.from(await wav.arrayBuffer());
}
