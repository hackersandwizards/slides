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
      "Calm, sharp CTO talking peer-to-peer to engineers at a tech talk. Natural pauses, direct, no hype.",
  },
} as const;

const ENDPOINT = "/api/v1/services/audio/tts/SpeechSynthesizer";
const HINT = "Check DASHSCOPE_API_KEY and quota, or rerun with --local.";

export function dashScopeBase(): URL {
  const base = URL.parse(
    process.env.DASHSCOPE_BASE_URL?.trim() || "https://dashscope-intl.aliyuncs.com",
  );
  if (!base || !isDashScopeTransport(base) || base.href !== `${base.origin}/`)
    throw new Error(
      "DASHSCOPE_BASE_URL must be an HTTPS origin (scheme, host and optional port, no path), or HTTP on localhost or 127.0.0.1.",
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

async function dashScopeConnection<T>(purpose: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    throw new Error(`Could not ${purpose} with DashScope. ${HINT}`);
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

function dashScopeError(status: number, body: SpeechResponse | undefined): Error {
  const details = [body?.code, body?.message].filter((value) => typeof value === "string" && value);
  return new Error(
    `DashScope HTTP ${status}${details.length ? `: ${details.join(": ")}` : ""}. ${HINT}`,
  );
}

function dashScopeAudioUrl(body: SpeechResponse | undefined, base: URL): URL {
  const address = body?.output?.audio?.url;
  const audio = typeof address === "string" ? URL.parse(address) : null;
  if (audio && trustedDashScopeAudio(audio, base)) return audio;
  throw new Error(`DashScope returned a missing or untrusted audio URL. ${HINT}`);
}

function trustedDashScopeAudio(audio: URL, base: URL): boolean {
  if (hasUrlCredentials(audio)) return false;
  if (audio.hostname.endsWith(".aliyuncs.com")) {
    if (audio.protocol === "http:") audio.protocol = "https:";
    return audio.protocol === "https:";
  }
  return (
    audio.host === base.host &&
    (audio.protocol === "https:" || (base.protocol === "http:" && isDashScopeTransport(audio)))
  );
}

async function dashScopeRequest<T>(
  url: URL,
  {
    purpose,
    init,
    read,
  }: { purpose: string; init?: RequestInit; read: (response: Response) => Promise<T> },
): Promise<T> {
  const result = await dashScopeConnection(purpose, async () => {
    const response = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok)
      return { error: dashScopeError(response.status, await readDashScopeJson(response)) };
    return { body: await read(response) };
  });
  if (result.error) throw result.error;
  return result.body;
}

export async function dashScopeWav(
  base: URL,
  key: string,
  { text, language }: { text: string; language: string },
): Promise<Buffer> {
  const body = await dashScopeRequest(new URL(ENDPOINT, base), {
    purpose: "synthesize speech",
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: DASHSCOPE.model,
        input: { text, ...DASHSCOPE.input, language_hints: [language] },
      }),
    },
    read: readDashScopeJson,
  });
  return dashScopeRequest(dashScopeAudioUrl(body, base), {
    purpose: "download the WAV",
    read: async (response) => Buffer.from(await response.arrayBuffer()),
  });
}
