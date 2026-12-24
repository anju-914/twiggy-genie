export interface Part {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: object };
  [key: string]: unknown; // e.g. thoughtSignature, which must be sent back unchanged
}
export interface Content { role: 'user' | 'model'; parts: Part[] }
export interface ToolDecl { name: string; description?: string; parametersJsonSchema?: object }
export interface LlmResult { parts: Part[]; inputTokens: number; outputTokens: number }
export type Llm = (
  request: { system: string; contents: Content[]; tools: ToolDecl[] },
  onText: (delta: string) => void,
) => Promise<LlmResult>;

export function gemini(apiKey: string, model = 'gemini-3.5-flash-lite'): Llm {
  return async ({ system, contents, tools }, onText) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools: [{ functionDeclarations: tools }],
    });
    let res!: Response;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body,
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) break;
      // Free tier: wait and retry on rate limits and overload.
      if (attempt >= 2 || ![429, 503].includes(res.status)) {
        throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
      }
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    }

    const result: LlmResult = { parts: [], inputTokens: 0, outputTokens: 0 };
    const handle = (line: string) => {
      if (!line.startsWith('data:')) return;
      const chunk = JSON.parse(line.slice(5));
      for (const part of (chunk.candidates?.[0]?.content?.parts ?? []) as Part[]) {
        result.parts.push(part);
        if (part.text && !part.thought) onText(part.text);
      }
      const usage = chunk.usageMetadata;
      if (usage) {
        result.inputTokens = usage.promptTokenCount ?? 0;
        result.outputTokens = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
      }
    };
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const bytes of res.body!) {
      const lines = (buffer + decoder.decode(bytes, { stream: true })).split('\n');
      buffer = lines.pop()!;
      lines.forEach(handle);
    }
    handle(buffer);
    return result;
  };
}
