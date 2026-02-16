const AI_URL = import.meta.env.VITE_AI_GATEWAY_URL || '';

function getAuthHeader(): string | null {
  const explicitApiKey = import.meta.env.VITE_AI_GATEWAY_API_KEY as string | undefined;
  const authScheme = (import.meta.env.VITE_AI_GATEWAY_AUTH_SCHEME as string | undefined) || 'Bearer';

  if (explicitApiKey) {
    return `${authScheme} ${explicitApiKey}`;
  }

  return null;
}

type Msg = { role: 'user' | 'assistant' | 'system'; content: string };

export type AIAction = 'analyze' | 'generate' | 'review' | 'chat';

export async function streamAIChat({
  messages,
  action = 'chat',
  projectId,
  stageIndex,
  llmRole,
  onDelta,
  onDone,
  onError,
}: {
  messages: Msg[];
  action?: AIAction;
  projectId?: string;
  stageIndex?: number;
  llmRole?: 'primary' | 'validation';
  onDelta: (text: string) => void;
  onDone: () => void;
  onError?: (error: string) => void;
}) {
  if (!AI_URL) {
    onError?.('AI gateway is not configured. Set VITE_AI_GATEWAY_URL.');
    return;
  }

  const authHeader = getAuthHeader();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (authHeader) {
    headers.Authorization = authHeader;
  }

  const resp = await fetch(AI_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ messages, action, projectId, stageIndex, role: llmRole }),
  });

  if (!resp.ok || !resp.body) {
    if (resp.status === 429) {
      onError?.('Rate limit exceeded. Please try again later.');
      return;
    }
    if (resp.status === 402) {
      onError?.('Payment required. Please add credits.');
      return;
    }
    const text = await resp.text();
    onError?.(`AI request failed: ${text}`);
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let textBuffer = '';
  let streamDone = false;

  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) break;
    textBuffer += decoder.decode(value, { stream: true });

    let newlineIndex: number;
    while ((newlineIndex = textBuffer.indexOf('\n')) !== -1) {
      let line = textBuffer.slice(0, newlineIndex);
      textBuffer = textBuffer.slice(newlineIndex + 1);

      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line.startsWith(':') || line.trim() === '') continue;
      if (!line.startsWith('data: ')) continue;

      const jsonStr = line.slice(6).trim();
      if (jsonStr === '[DONE]') {
        streamDone = true;
        break;
      }

      try {
        const parsed = JSON.parse(jsonStr);
        const content = parsed.choices?.[0]?.delta?.content as string | undefined;
        if (content) onDelta(content);
      } catch {
        textBuffer = line + '\n' + textBuffer;
        break;
      }
    }
  }

  // Flush remaining
  if (textBuffer.trim()) {
    for (let raw of textBuffer.split('\n')) {
      if (!raw) continue;
      if (raw.endsWith('\r')) raw = raw.slice(0, -1);
      if (raw.startsWith(':') || raw.trim() === '') continue;
      if (!raw.startsWith('data: ')) continue;
      const jsonStr = raw.slice(6).trim();
      if (jsonStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(jsonStr);
        const content = parsed.choices?.[0]?.delta?.content as string | undefined;
        if (content) onDelta(content);
      } catch { /* ignore */ }
    }
  }

  onDone();
}
