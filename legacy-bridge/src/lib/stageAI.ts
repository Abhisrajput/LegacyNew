import { AIAction, streamAIChat } from '@/lib/aiClient';
import { Project, ValidationResult, ValidationFinding, BddTestResult } from '@/types/project';
import { useProjectStore } from '@/store/useProjectStore';

const CONTEXT_DOC_LIMIT = 2;
const CONTEXT_DOC_CHAR_LIMIT = 700;
const CONTEXT_DESCRIPTION_CHAR_LIMIT = 180;
const CONTEXT_STAGE_GOAL_CHAR_LIMIT = 420;
const MAX_RUN_AI_ATTEMPTS = 2;
const CHARS_PER_TOKEN_ESTIMATE = 4;

const DEFAULT_STAGE_GOALS: Record<number, string> = {
  0: 'Define migration setup baseline: scope, constraints, dependency inventory, risks, and stage entry/exit criteria.',
  1: 'Extract migration intent from legacy context: business outcomes, workflows, rules, entities, integrations, and assumptions.',
  2: 'Create behavior lock-in assets before migration: BDD scenarios, acceptance criteria, and edge-case regression coverage.',
  3: 'Produce capability map with ownership, coupling, dependencies, and wave-based modernization priorities.',
  4: 'Design modernization approach with target architecture, tradeoffs, migration waves, and rollback/cutover checkpoints.',
  5: 'Generate modernization implementation artifacts: service/API boundaries, data migration changes, tests, and traceability.',
  6: 'Run legacy-vs-modern parallel validation and provide cutover readiness decision with rollback triggers.',
  7: 'Plan continuous modernization with KPIs, automation backlog, governance cadence, and next-quarter delivery roadmap.',
};

function compactText(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars)}...`;
}

function isRetryableError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('temporar') ||
    lower.includes('gateway') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('500') ||
    lower.includes('429') ||
    lower.includes('rate limit')
  );
}

function estimateTokenCount(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  return Math.max(1, Math.ceil(normalized.length / CHARS_PER_TOKEN_ESTIMATE));
}

function recordTokenUsage(projectId: string, prompt: string, completion: string): void {
  const estimatedTokens = estimateTokenCount(prompt) + estimateTokenCount(completion);
  if (estimatedTokens <= 0) return;
  useProjectStore.getState().addTokenUsage(projectId, estimatedTokens);
}

export function buildProjectContext(project: Project, stageIndex: number): string {
  const stagePrompt = project.stagePrompts?.[stageIndex]?.trim();
  const userGoal = compactText(
    stagePrompt || DEFAULT_STAGE_GOALS[stageIndex] || 'Complete this stage.',
    CONTEXT_STAGE_GOAL_CHAR_LIMIT,
  );

  const source = project.codebaseSource
    ? `${project.codebaseSource.type}: ${project.codebaseSource.path}`
    : 'Not provided';

  const docs = (project.supportingDocuments || [])
    .slice(-CONTEXT_DOC_LIMIT)
    .map((doc) => {
      const content = doc.content?.trim()
        ? compactText(doc.content, CONTEXT_DOC_CHAR_LIMIT)
        : '(no parsed text)';
      return `- ${doc.name}\n${content}`;
    });

  return [
    `Project: ${project.name}`,
    `Description: ${compactText(project.description || '(none)', CONTEXT_DESCRIPTION_CHAR_LIMIT)}`,
    `Codebase Source: ${source}`,
    `Current Stage Index: ${stageIndex}`,
    `Stage Goal: ${userGoal}`,
    'Response Constraints: concise output only; avoid repetition.',
    docs.length > 0 ? `Supporting Documents:\n${docs.join('\n\n')}` : 'Supporting Documents: none',
  ].join('\n\n');
}

function isValidJsonShape(candidate: string, kind: 'object' | 'array'): boolean {
  try {
    const parsed = JSON.parse(candidate);
    if (kind === 'array') return Array.isArray(parsed);
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function extractBalancedJsonValue(
  text: string,
  openingChar: '{' | '[',
  closingChar: '}' | ']',
  kind: 'object' | 'array',
): string | null {
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== openingChar) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let end = start; end < text.length; end++) {
      const ch = text[end];

      if (inString) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === openingChar) {
        depth += 1;
        continue;
      }

      if (ch === closingChar) {
        depth -= 1;
        if (depth === 0) {
          const candidate = text.slice(start, end + 1).trim();
          if (isValidJsonShape(candidate, kind)) {
            return candidate;
          }
          break;
        }
      }
    }
  }

  return null;
}

function extractJsonFromFences(text: string, kind: 'object' | 'array'): string | null {
  const jsonFenceRegex = /```json\s*([\s\S]*?)\s*```/gi;
  let match: RegExpExecArray | null;
  while ((match = jsonFenceRegex.exec(text)) !== null) {
    const fenced = (match[1] || '').trim();
    if (!fenced) continue;
    if (isValidJsonShape(fenced, kind)) return fenced;
    const balanced = kind === 'object'
      ? extractBalancedJsonValue(fenced, '{', '}', 'object')
      : extractBalancedJsonValue(fenced, '[', ']', 'array');
    if (balanced) return balanced;
  }

  return null;
}

export function extractJsonObject(text: string): string | null {
  const fenced = extractJsonFromFences(text, 'object');
  if (fenced) return fenced;
  return extractBalancedJsonValue(text, '{', '}', 'object');
}

export function extractJsonArray(text: string): string | null {
  const fenced = extractJsonFromFences(text, 'array');
  if (fenced) return fenced;
  return extractBalancedJsonValue(text, '[', ']', 'array');
}

export function runAIText({
  project,
  stageIndex,
  action = 'generate',
  llmRole = 'primary',
  prompt,
  onDelta,
}: {
  project: Project;
  stageIndex: number;
  action?: AIAction;
  llmRole?: 'primary' | 'validation';
  prompt: string;
  onDelta?: (text: string) => void;
}): Promise<string> {
  if (project.settings.primaryAiModel === project.settings.validationAiModel) {
    return Promise.reject(
      new Error(
        'Execution and validation models must be different. Update Project Settings -> Execution & Validation LLM.',
      ),
    );
  }

  const roleModelPreference =
    llmRole === 'validation' ? project.settings.validationAiModel : project.settings.primaryAiModel;

  return new Promise((resolve, reject) => {
    const executeAttempt = (attempt: number) => {
      let aggregate = '';
      streamAIChat({
        messages: [{ role: 'user', content: prompt }],
        action,
        projectId: project.id,
        stageIndex,
        llmRole,
        modelPreference: roleModelPreference,
        onDelta: (chunk) => {
          aggregate += chunk;
          onDelta?.(aggregate);
        },
        onDone: () => {
          const completion = aggregate.trim();
          recordTokenUsage(project.id, prompt, completion);
          resolve(completion);
        },
        onError: (error) => {
          const normalized = String(error || 'AI request failed.');
          if (attempt < MAX_RUN_AI_ATTEMPTS && isRetryableError(normalized)) {
            onDelta?.('');
            executeAttempt(attempt + 1);
            return;
          }
          reject(new Error(normalized));
        },
      }).catch((error) => {
        const normalized = error instanceof Error ? error.message : String(error || 'AI request failed.');
        if (attempt < MAX_RUN_AI_ATTEMPTS && isRetryableError(normalized)) {
          onDelta?.('');
          executeAttempt(attempt + 1);
          return;
        }
        reject(new Error(normalized));
      });
    };

    executeAttempt(1);
  });
}

function normalizeSeverity(input: string): 'critical' | 'warning' | 'info' {
  const raw = input.toLowerCase();
  if (raw === 'critical') return 'critical';
  if (raw === 'warning') return 'warning';
  return 'info';
}

function normalizeConfidenceScore(value: unknown, fallback = 70): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(100, numeric));
}

function parseValidationFindings(rawFindings: unknown): ValidationFinding[] {
  if (!Array.isArray(rawFindings)) return [];
  return rawFindings.map((finding) => {
    const source = (finding || {}) as {
      category?: unknown;
      severity?: unknown;
      message?: unknown;
      codeLocation?: unknown;
      lineNumber?: unknown;
    };
    return {
      id: crypto.randomUUID(),
      category: typeof source.category === 'string' && source.category.trim() ? source.category : 'General',
      severity: normalizeSeverity(typeof source.severity === 'string' ? source.severity : 'info'),
      message:
        typeof source.message === 'string' && source.message.trim()
          ? source.message
          : 'No details provided.',
      codeLocation:
        typeof source.codeLocation === 'string' && source.codeLocation.trim()
          ? source.codeLocation
          : undefined,
      lineNumber: Number.isFinite(Number(source.lineNumber)) ? Number(source.lineNumber) : undefined,
    };
  });
}

function tryParseValidationJson(raw: string): { confidenceScore: number; findings: ValidationFinding[] } | null {
  const jsonText = extractJsonObject(raw);
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText) as {
      confidenceScore?: unknown;
      findings?: unknown;
    };
    return {
      confidenceScore: normalizeConfidenceScore(parsed.confidenceScore, 70),
      findings: parseValidationFindings(parsed.findings),
    };
  } catch {
    return null;
  }
}

function recoverValidationFromPlainText(raw: string): { confidenceScore: number; findings: ValidationFinding[] } {
  const normalized = raw.replace(/\r/g, '').trim();
  if (!normalized) {
    return {
      confidenceScore: 70,
      findings: [
        {
          id: crypto.randomUUID(),
          category: 'Validation',
          severity: 'info',
          message: 'Validation response was empty; using conservative default confidence.',
        },
      ],
    };
  }

  const confidenceMatch =
    normalized.match(/confidence(?:\s*score)?[^0-9]{0,20}(\d{1,3})(?:\s*%|\/100)?/i) ||
    normalized.match(/\b(\d{1,3})\s*%\s*(?:confidence)?/i);
  const confidenceScore = normalizeConfidenceScore(confidenceMatch?.[1] ?? 72, 72);

  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/^\s*[-*]\s*/, '').replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean);

  const findingLines = lines
    .filter((line) => /critical|warning|info|risk|issue|gap|error|fail|regress|missing/i.test(line))
    .slice(0, 5);

  const findings = (findingLines.length > 0 ? findingLines : [compactText(normalized, 260)]).map((line) => {
    const lower = line.toLowerCase();
    const severity: 'critical' | 'warning' | 'info' = lower.includes('critical')
      ? 'critical'
      : lower.includes('warning') || lower.includes('risk') || lower.includes('issue') || lower.includes('error')
        ? 'warning'
        : 'info';
    return {
      id: crypto.randomUUID(),
      category: 'Validation',
      severity,
      message: line,
    };
  });

  return { confidenceScore, findings };
}

export async function generateValidationResult({
  project,
  stageIndex,
  stageOutput,
}: {
  project: Project;
  stageIndex: number;
  stageOutput: string;
}): Promise<ValidationResult> {
  const prompt = [
    'Validate the following modernization stage output.',
    'Return STRICT JSON object with shape:',
    '{"confidenceScore": number (0-100), "findings": [{"category":"string","severity":"critical|warning|info","message":"string","codeLocation":"string","lineNumber":number}] }',
    'Do not include markdown or extra prose.',
    '',
    'Context:',
    buildProjectContext(project, stageIndex),
    '',
    'Stage Output:',
    stageOutput,
  ].join('\n');

  try {
    const raw = await runAIText({
      project,
      stageIndex,
      action: 'review',
      llmRole: 'validation',
      prompt,
    });

    const parsed = tryParseValidationJson(raw);
    const fallback = parsed ?? recoverValidationFromPlainText(raw);

    return {
      confidenceScore: fallback.confidenceScore,
      findings: fallback.findings,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    const fallbackMessage =
      error instanceof Error && error.message
        ? `Validation model could not run: ${error.message}`
        : 'Validation model response was not parseable JSON; review stage output manually.';
    return {
      confidenceScore: stageOutput.length > 800 ? 82 : 68,
      findings: [
        {
          id: crypto.randomUUID(),
          category: 'Validation',
          severity: 'warning',
          message: fallbackMessage,
        },
      ],
      timestamp: new Date().toISOString(),
    };
  }
}

export function parseBddResults(text: string): BddTestResult[] {
  try {
    const jsonText = extractJsonArray(text) || extractJsonObject(text);
    if (!jsonText) return [];
    const parsed = JSON.parse(jsonText) as Array<{
      name?: string;
      status?: 'pass' | 'fail';
      duration?: number;
      error?: string;
    }>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry.name && (entry.status === 'pass' || entry.status === 'fail'))
      .map((entry) => ({
        name: entry.name as string,
        status: entry.status as 'pass' | 'fail',
        duration: Number(entry.duration ?? 250),
        error: entry.error,
      }));
  } catch {
    return [];
  }
}
