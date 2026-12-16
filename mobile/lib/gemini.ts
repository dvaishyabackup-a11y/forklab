const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

// Current active, free-tier-friendly multimodal Flash models in priority order.
const PREFERRED_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-2.5-flash",
];

let cachedWorkingModel = "";

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

function stripCodeFences(raw: string): string {
  let s = raw.trim();
  if (s.startsWith("```")) {
    const nl = s.indexOf("\n");
    if (nl !== -1) s = s.slice(nl + 1);
    if (s.endsWith("```")) s = s.slice(0, -3);
  }
  return s.trim();
}

function isTransientOrModelError(status: number, body: string): boolean {
  const lower = body.toLowerCase();
  return (
    status === 404 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("not found") ||
    lower.includes("not available") ||
    lower.includes("no longer available") ||
    lower.includes("deprecated") ||
    lower.includes("shut down") ||
    lower.includes("unavailable") ||
    lower.includes("not supported for generatecontent")
  );
}

async function callSingleModel(
  apiKey: string,
  model: string,
  parts: GeminiPart[]
): Promise<{ ok: true; text: string } | { ok: false; retryNext: boolean; error: string }> {
  const res = await fetch(
    `${BASE_URL}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const lower = errText.toLowerCase();
    if (isTransientOrModelError(res.status, errText)) {
      return {
        ok: false,
        retryNext: true,
        error: "Our AI chef is busy right now — please tap Extract again in a few seconds.",
      };
    }
    if (
      res.status === 401 ||
      res.status === 403 ||
      lower.includes("api_key_invalid") ||
      lower.includes("api key not valid")
    ) {
      return {
        ok: false,
        retryNext: false,
        error: "AI service is temporarily unavailable — please try again later.",
      };
    }
    return {
      ok: false,
      retryNext: false,
      error: "Could not read a recipe from this right now — please try again.",
    };
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return { ok: false, retryNext: false, error: "Gemini returned an empty response." };
  }
  return { ok: true, text: stripCodeFences(rawText) };
}

async function discoverActiveFlashModel(
  apiKey: string,
  tried: Set<string>
): Promise<string | null> {
  try {
    const res = await fetch(`${BASE_URL}/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };

    const scored: Array<{ id: string; score: number }> = [];
    for (const m of data.models || []) {
      const id = (m.name || "").replace(/^models\//, "");
      if (!id || tried.has(id)) continue;
      if (!m.supportedGenerationMethods?.includes("generateContent")) continue;

      const lower = id.toLowerCase();
      if (!lower.startsWith("gemini-")) continue;
      if (
        lower.includes("tts") ||
        lower.includes("image") ||
        lower.includes("embedding") ||
        lower.includes("robotics") ||
        lower.includes("computer-use") ||
        lower.includes("live") ||
        lower.includes("veo") ||
        lower.includes("lyria") ||
        lower.includes("aqa")
      ) {
        continue;
      }

      let score = 10;
      if (lower.includes("flash-lite")) score += 40;
      else if (lower.includes("flash")) score += 35;
      else if (lower.includes("hydrogen")) score += 30;
      if (!lower.includes("exp") && !lower.includes("preview")) score += 10;
      scored.push({ id, score });
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.id.localeCompare(a.id)));
    return scored[0].id;
  } catch {
    return null;
  }
}

/**
 * Calls Gemini generateContent (JSON mode) with automatic model fallback and
 * dynamic /v1beta/models discovery so retired model IDs never break the app.
 */
export async function callGeminiJSON(apiKey: string, parts: GeminiPart[]): Promise<string> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error("Add your free Gemini API key in Settings first.");
  }

  const candidates = cachedWorkingModel
    ? [cachedWorkingModel, ...PREFERRED_MODELS]
    : [...PREFERRED_MODELS];
  const tried = new Set<string>();
  let lastError = "Could not reach Gemini API.";

  for (const model of candidates) {
    if (tried.has(model)) continue;
    tried.add(model);

    const res = await callSingleModel(cleanKey, model, parts);
    if (res.ok) {
      cachedWorkingModel = model;
      return res.text;
    }
    lastError = res.error;
    if (!res.retryNext) {
      throw new Error(res.error);
    }
  }

  // Fallback: dynamically query Google's live /v1beta/models list for this key.
  const discovered = await discoverActiveFlashModel(cleanKey, tried);
  if (discovered) {
    const res = await callSingleModel(cleanKey, discovered, parts);
    if (res.ok) {
      cachedWorkingModel = discovered;
      return res.text;
    }
    lastError = res.error;
  }

  throw new Error(lastError);
}
