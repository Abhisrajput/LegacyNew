import {
  listLLMProviders,
  listStageLLMConfigs,
  LocalLLMProvider,
  LocalStageLLMConfig,
} from '@/lib/localPersistence';

type Msg = { role: 'user' | 'assistant' | 'system'; content: string };

export type AIAction = 'analyze' | 'generate' | 'review' | 'chat';

interface ResolvedLLMTarget {
  provider: LocalLLMProvider;
  config?: LocalStageLLMConfig;
  model: string;
}

interface LLMResolutionResult {
  target?: ResolvedLLMTarget;
  error?: string;
}

const LEGACY_MODEL_KEY_ALIASES: Record<string, string[]> = {
  'openai-gpt4o': ['gpt-4o'],
  'openai-gpt4': ['gpt-4', 'gpt-4-turbo'],
  'claude-3.5-sonnet': ['claude-3.5-sonnet-20241022', 'claude-3.5-sonnet'],
  'claude-3-opus': ['claude-3-opus-20240229', 'claude-3-opus'],
  'gemini-2.5-pro': ['gemini-2.5-pro'],
  'gemini-2.5-flash': ['gemini-2.5-flash'],
};

const ACTION_SYSTEM_PROMPTS: Record<AIAction, string> = {
  analyze:
    'You are a legacy modernization analyst. Provide concrete findings, assumptions, and risks.',
  generate:
    'You are a modernization implementation expert. Generate practical, production-minded outputs.',
  review:
    'You are a strict reviewer. Validate outputs for correctness, completeness, and risk.',
  chat:
    'You are a modernization copilot. Respond clearly and with actionable recommendations.',
};

const STAGE_SYSTEM_PROMPTS: Record<number, string> = {
  0: 'Stage 0 Setup: focus on scope, source inventory, constraints, and risk baseline.',
  1: 'Stage 1 Intent Extraction: focus on business goals, workflows, rules, and entities.',
  2: 'Stage 2 Behavior Lock-in: focus on BDD scenarios, edge cases, and regression confidence.',
  3: 'Stage 3 Capability Map: focus on capability ownership, dependencies, and priorities.',
  4: 'Stage 4 Modernization Approach: focus on architecture, phased rollout, and rollback points.',
  5: 'Stage 5 CoCreate: focus on concrete artifacts and traceability to prior decisions.',
  6: 'Stage 6 Parallel Run: focus on legacy-modern diffs, SLA impact, and cutover readiness.',
  7: 'Stage 7 Continuous Modernization: focus on KPI-driven roadmap and operational improvements.',
};

const DEFAULT_MAX_TOKENS_BY_ACTION: Record<AIAction, number> = {
  analyze: 1100,
  generate: 1600,
  review: 900,
  chat: 900,
};

function buildSystemPrompt(action: AIAction, stageIndex?: number): string {
  const actionPrompt = ACTION_SYSTEM_PROMPTS[action];
  if (stageIndex === undefined || STAGE_SYSTEM_PROMPTS[stageIndex] === undefined) {
    return actionPrompt;
  }
  return `${actionPrompt}\n\n${STAGE_SYSTEM_PROMPTS[stageIndex]}`;
}

function toChatCompletionsUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return normalized;
  if (normalized.endsWith('/chat/completions')) return normalized;
  return `${normalized}/chat/completions`;
}

function toResponsesUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return normalized;
  if (normalized.endsWith('/responses')) return normalized;
  return `${normalized}/responses`;
}

function isCodexResponsesModel(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  return /^gpt-5(?:\.\d+)?-codex(?:-.+)?$/.test(normalized);
}

function resolveLLMTarget(
  projectId?: string,
  stageIndex?: number,
  llmRole?: 'primary' | 'validation',
  modelPreference?: string,
): LLMResolutionResult | null {
  if (!projectId) return null;

  const providers = listLLMProviders(projectId);
  if (providers.length === 0) {
    return {
      error:
        'No LLM provider configured for this project. Open Project Settings -> LLM Providers and add a provider.',
    };
  }

  const configs = listStageLLMConfigs(projectId);
  const desiredRole = llmRole || 'primary';
  const stageConfig = configs.find(
    (config) => config.stage_index === stageIndex && config.role === desiredRole,
  );

  if (stageConfig) {
    const provider = providers.find((item) => item.id === stageConfig.provider_id);
    if (provider) {
      return {
        target: {
          provider,
          config: stageConfig,
          model: stageConfig.model_name,
        },
      };
    }
  }

  const preferenceCandidates = (() => {
    if (!modelPreference) return [] as string[];
    if (modelPreference.includes('::')) return [modelPreference];
    const aliases = LEGACY_MODEL_KEY_ALIASES[modelPreference];
    return aliases && aliases.length > 0 ? aliases : [modelPreference];
  })();

  for (const preference of preferenceCandidates) {
    if (preference.includes('::')) {
      const [providerId, ...parts] = preference.split('::');
      const preferredModel = parts.join('::').trim();
      const preferredProvider = providers.find((provider) => provider.id === providerId);
      if (preferredProvider && preferredModel) {
        return {
          target: {
            provider: preferredProvider,
            model: preferredModel,
          },
        };
      }
      continue;
    }

    const exactMatchProvider =
      providers.find((provider) => provider.is_default && provider.available_models.includes(preference)) ||
      providers.find((provider) => provider.available_models.includes(preference));
    if (exactMatchProvider) {
      return {
        target: {
          provider: exactMatchProvider,
          model: preference,
        },
      };
    }

    const fuzzyMatch = providers
      .map((provider) => {
        const model = provider.available_models.find(
          (candidate) =>
            candidate.toLowerCase() === preference.toLowerCase() ||
            candidate.toLowerCase().startsWith(preference.toLowerCase()),
        );
        return model ? { provider, model } : null;
      })
      .filter(Boolean)[0];

    if (fuzzyMatch) {
      return {
        target: {
          provider: fuzzyMatch.provider,
          model: fuzzyMatch.model,
        },
      };
    }
  }

  if (modelPreference) {
    const roleLabel = desiredRole === 'validation' ? 'validation' : 'primary';
    return {
      error: `Configured ${roleLabel} model "${modelPreference}" is not available in this project's providers.`,
    };
  }

  const defaultProvider = providers.find((provider) => provider.is_default) || providers[0];

  const model = defaultProvider.available_models?.[0];
  if (!model) {
    return {
      error:
        'No models are available on the configured default provider. Update Project Settings -> LLM Providers.',
    };
  }

  return {
    target: {
      provider: defaultProvider,
      model,
    },
  };
}

function parseSseStream({
  reader,
  onDelta,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  onDelta: (text: string) => void;
}): Promise<void> {
  return new Promise(async (resolve) => {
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
        } catch {
          // ignore trailing parse errors
        }
      }
    }

    resolve();
  });
}

function parseResponsesSseStream({
  reader,
  onDelta,
}: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  onDelta: (text: string) => void;
}): Promise<void> {
  return new Promise(async (resolve, reject) => {
    const decoder = new TextDecoder();
    let textBuffer = '';
    let streamDone = false;
    let emittedText = '';

    const emitIfNew = (text: string) => {
      if (!text) return;
      if (text.startsWith(emittedText)) {
        const delta = text.slice(emittedText.length);
        if (delta) {
          emittedText = text;
          onDelta(delta);
        }
        return;
      }
      emittedText += text;
      onDelta(text);
    };

    const extractCompletedText = (parsed: Record<string, unknown>): string => {
      if (typeof parsed.output_text === 'string' && parsed.output_text.trim()) {
        return parsed.output_text;
      }
      const response = parsed.response as Record<string, unknown> | undefined;
      if (!response) return '';
      if (typeof response.output_text === 'string' && response.output_text.trim()) {
        return response.output_text;
      }
      const output = response.output;
      if (!Array.isArray(output)) return '';
      const chunks: string[] = [];
      output.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const content = (item as { content?: unknown }).content;
        if (!Array.isArray(content)) return;
        content.forEach((part) => {
          if (!part || typeof part !== 'object') return;
          const p = part as Record<string, unknown>;
          if (p.type === 'output_text' && typeof p.text === 'string') {
            chunks.push(p.text);
          }
        });
      });
      return chunks.join('');
    };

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
          const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
          const type = typeof parsed.type === 'string' ? parsed.type : '';
          if (type === 'response.output_text.delta') {
            const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
            if (delta) emitIfNew(emittedText + delta);
          }
          if (type === 'response.completed') {
            const completedText = extractCompletedText(parsed);
            if (completedText) emitIfNew(completedText);
          }
          if (type === 'error') {
            const err = parsed.error as Record<string, unknown> | undefined;
            const message =
              (err && typeof err.message === 'string' && err.message) ||
              (typeof parsed.message === 'string' && parsed.message) ||
              'Responses stream returned an error event.';
            reject(new Error(message));
            return;
          }
        } catch {
          textBuffer = line + '\n' + textBuffer;
          break;
        }
      }
    }

    resolve();
  });
}

async function requestOpenAICompatibleStream({
  url,
  apiKey,
  model,
  messages,
  action,
  stageIndex,
  temperature,
  maxTokens,
  onDelta,
}: {
  url: string;
  apiKey?: string;
  model: string;
  messages: Msg[];
  action: AIAction;
  stageIndex?: number;
  temperature?: number;
  maxTokens?: number;
  onDelta: (text: string) => void;
}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: buildSystemPrompt(action, stageIndex) },
      ...messages,
    ],
    stream: true,
  };
  if (temperature !== undefined) body.temperature = temperature;
  if (maxTokens !== undefined) body.max_tokens = maxTokens;

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!resp.ok || !resp.body) {
    const text = await resp.text();
    throw new Error(`AI request failed (${resp.status}): ${text}`);
  }

  await parseSseStream({
    reader: resp.body.getReader(),
    onDelta,
  });
}

async function requestOpenAIResponsesStream({
  url,
  apiKey,
  model,
  messages,
  action,
  stageIndex,
  maxTokens,
  onDelta,
}: {
  url: string;
  apiKey?: string;
  model: string;
  messages: Msg[];
  action: AIAction;
  stageIndex?: number;
  maxTokens?: number;
  onDelta: (text: string) => void;
}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const body: Record<string, unknown> = {
    model,
    instructions: buildSystemPrompt(action, stageIndex),
    input: messages.map((message) => ({
      role: message.role,
      content: [
        {
          type: 'input_text',
          text: message.content,
        },
      ],
    })),
    stream: true,
  };
  if (maxTokens !== undefined) body.max_output_tokens = maxTokens;

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!resp.ok || !resp.body) {
    const text = await resp.text();
    throw new Error(`AI request failed (${resp.status}): ${text}`);
  }

  await parseResponsesSseStream({
    reader: resp.body.getReader(),
    onDelta,
  });
}

function getGatewayAuthHeader(): string | null {
  const explicitApiKey = import.meta.env.VITE_AI_GATEWAY_API_KEY as string | undefined;
  const authScheme = (import.meta.env.VITE_AI_GATEWAY_AUTH_SCHEME as string | undefined) || 'Bearer';
  if (!explicitApiKey) return null;
  return `${authScheme} ${explicitApiKey}`;
}

export async function streamAIChat({
  messages,
  action = 'chat',
  projectId,
  stageIndex,
  llmRole,
  modelPreference,
  onDelta,
  onDone,
  onError,
}: {
  messages: Msg[];
  action?: AIAction;
  projectId?: string;
  stageIndex?: number;
  llmRole?: 'primary' | 'validation';
  modelPreference?: string;
  onDelta: (text: string) => void;
  onDone: () => void;
  onError?: (error: string) => void;
}) {
  try {
    const resolution = resolveLLMTarget(projectId, stageIndex, llmRole, modelPreference);
    if (resolution?.target) {
      const { target } = resolution;
      if (isCodexResponsesModel(target.model)) {
        await requestOpenAIResponsesStream({
          url: toResponsesUrl(target.provider.base_url),
          apiKey: target.provider.api_key_encrypted,
          model: target.model,
          messages,
          action,
          stageIndex,
          maxTokens: target.config?.max_tokens ?? DEFAULT_MAX_TOKENS_BY_ACTION[action],
          onDelta,
        });
      } else {
        await requestOpenAICompatibleStream({
          url: toChatCompletionsUrl(target.provider.base_url),
          apiKey: target.provider.api_key_encrypted,
          model: target.model,
          messages,
          action,
          stageIndex,
          temperature: target.config?.temperature,
          maxTokens: target.config?.max_tokens ?? DEFAULT_MAX_TOKENS_BY_ACTION[action],
          onDelta,
        });
      }
      onDone();
      return;
    }

    if (projectId) {
      onError?.(
        resolution?.error ||
          'No LLM provider configured for this project. Open Project Settings -> LLM Providers and set a default model.',
      );
      return;
    }

    const gatewayUrl = import.meta.env.VITE_AI_GATEWAY_URL as string | undefined;
    if (!gatewayUrl) {
      onError?.(
        'AI is not configured. Add a provider in Project Settings or set VITE_AI_GATEWAY_URL.',
      );
      return;
    }

    const gatewayMode =
      (import.meta.env.VITE_AI_GATEWAY_MODE as string | undefined) || 'openai_compatible';

    if (gatewayMode === 'legacy_router') {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const gatewayAuth = getGatewayAuthHeader();
      if (gatewayAuth) headers.Authorization = gatewayAuth;

      const resp = await fetch(gatewayUrl, {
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

      await parseSseStream({
        reader: resp.body.getReader(),
        onDelta,
      });
      onDone();
      return;
    }

    const gatewayModel = import.meta.env.VITE_AI_GATEWAY_MODEL as string | undefined;
    if (!gatewayModel) {
      onError?.(
        'VITE_AI_GATEWAY_MODEL is required when using VITE_AI_GATEWAY_URL in openai_compatible mode.',
      );
      return;
    }

    if (isCodexResponsesModel(gatewayModel)) {
      await requestOpenAIResponsesStream({
        url: toResponsesUrl(gatewayUrl),
        apiKey: (import.meta.env.VITE_AI_GATEWAY_API_KEY as string | undefined) || undefined,
        model: gatewayModel,
        messages,
        action,
        stageIndex,
        maxTokens: DEFAULT_MAX_TOKENS_BY_ACTION[action],
        onDelta,
      });
    } else {
      await requestOpenAICompatibleStream({
        url: toChatCompletionsUrl(gatewayUrl),
        apiKey: (import.meta.env.VITE_AI_GATEWAY_API_KEY as string | undefined) || undefined,
        model: gatewayModel,
        messages,
        action,
        stageIndex,
        maxTokens: DEFAULT_MAX_TOKENS_BY_ACTION[action],
        onDelta,
      });
    }
    onDone();
  } catch (error) {
    onError?.(error instanceof Error ? error.message : 'AI request failed.');
  }
}
