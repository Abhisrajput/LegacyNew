import { CodeFile, flattenFiles } from '@/data/mockFiles';
import { BddTestResult } from '@/types/project';

export interface ParallelRunMatrixRow {
  name: string;
  legacyStatus: 'pass' | 'fail';
  modernStatus: 'pass' | 'fail';
  legacyDuration: number;
  modernDuration: number;
  durationDelta: number;
  error?: string;
}

export type ParallelTargetSourceType = 'in_memory' | 'local_path' | 'git';

export interface ParallelGitTarget {
  repoUrl: string;
  branch?: string;
  provider?: 'github' | 'generic';
}

export interface ExecuteParallelRunInput {
  gatewayUrl: string;
  projectId: string;
  legacyPath: string;
  modernizedPath?: string;
  modernizedSourceType?: ParallelTargetSourceType;
  modernizedGit?: ParallelGitTarget;
  setupCommand?: string;
  testCommand: string;
  timeoutSeconds?: number;
  scenarioNames: string[];
  modernizedFiles: CodeFile[];
}

export interface ExecuteParallelRunResult {
  legacyResults: BddTestResult[];
  modernResults: BddTestResult[];
  matrixRows: ParallelRunMatrixRow[];
  assessment: string;
  logs?: {
    legacy?: string;
    modernized?: string;
  };
}

function normalizeStatus(value: unknown): 'pass' | 'fail' {
  if (value === 'pass' || value === 'fail') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'pass' || normalized === 'passed' || normalized === 'ok' || normalized === 'success') {
      return 'pass';
    }
  }
  return 'fail';
}

function normalizeDuration(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value);
  return fallback;
}

function normalizeError(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeResultEntry(
  raw: unknown,
  fallbackName: string,
  fallbackStatus: 'pass' | 'fail',
  fallbackDuration = 0,
): BddTestResult {
  if (!raw || typeof raw !== 'object') {
    return {
      name: fallbackName,
      status: fallbackStatus,
      duration: fallbackDuration,
      error: 'Missing execution result from local runner.',
    };
  }

  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : fallbackName;
  const status = normalizeStatus(obj.status ?? fallbackStatus);
  const duration = normalizeDuration(obj.duration, fallbackDuration);
  const error = normalizeError(obj.error);

  return { name, status, duration, error };
}

function normalizeResultList(raw: unknown, scenarios: string[]): BddTestResult[] {
  const source = Array.isArray(raw) ? raw : [];
  if (scenarios.length > 0) {
    return scenarios.map((scenarioName, index) =>
      normalizeResultEntry(source[index], scenarioName, 'fail', 0),
    );
  }

  if (source.length === 0) return [];
  return source.map((entry, index) =>
    normalizeResultEntry(entry, `Scenario ${index + 1}`, 'fail', 0),
  );
}

function toParallelRunUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return '';
  if (normalized.endsWith('/parallel-run')) return normalized;
  return `${normalized}/parallel-run`;
}

export function buildResultMatrix(
  legacyResults: BddTestResult[],
  modernResults: BddTestResult[],
): ParallelRunMatrixRow[] {
  const byName = new Map<string, { legacy?: BddTestResult; modern?: BddTestResult }>();
  const orderedNames: string[] = [];

  const pushName = (name: string) => {
    if (byName.has(name)) return;
    byName.set(name, {});
    orderedNames.push(name);
  };

  legacyResults.forEach((result) => pushName(result.name));
  modernResults.forEach((result) => pushName(result.name));

  legacyResults.forEach((result) => {
    const current = byName.get(result.name);
    if (current) current.legacy = result;
  });
  modernResults.forEach((result) => {
    const current = byName.get(result.name);
    if (current) current.modern = result;
  });

  return orderedNames.map((name) => {
    const pair = byName.get(name) || {};
    const legacy = pair.legacy || { name, status: 'fail' as const, duration: 0, error: 'Missing legacy result.' };
    const modern = pair.modern || { name, status: 'fail' as const, duration: 0, error: 'Missing modernized result.' };
    const error = [legacy.error, modern.error].filter(Boolean).join(' | ') || undefined;
    return {
      name,
      legacyStatus: legacy.status,
      modernStatus: modern.status,
      legacyDuration: legacy.duration,
      modernDuration: modern.duration,
      durationDelta: modern.duration - legacy.duration,
      error,
    };
  });
}

function parseMatrixRows(raw: unknown): ParallelRunMatrixRow[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .filter((entry) => !!entry && typeof entry === 'object')
    .map((entry) => {
      const row = entry as Record<string, unknown>;
      const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Scenario';
      const legacyStatus = normalizeStatus(row.legacyStatus ?? row.legacy_status ?? row.legacy);
      const modernStatus = normalizeStatus(row.modernStatus ?? row.modern_status ?? row.modern);
      const legacyDuration = normalizeDuration(row.legacyDuration ?? row.legacy_duration, 0);
      const modernDuration = normalizeDuration(row.modernDuration ?? row.modern_duration, 0);
      const durationDelta = normalizeDuration(
        row.durationDelta ?? row.delta ?? modernDuration - legacyDuration,
        modernDuration - legacyDuration,
      );
      const error = normalizeError(row.error);
      return {
        name,
        legacyStatus,
        modernStatus,
        legacyDuration,
        modernDuration,
        durationDelta,
        error,
      } satisfies ParallelRunMatrixRow;
    });
}

function summarizeAssessment(
  legacyResults: BddTestResult[],
  modernResults: BddTestResult[],
): string {
  const legacyPass = legacyResults.filter((result) => result.status === 'pass').length;
  const modernPass = modernResults.filter((result) => result.status === 'pass').length;
  const total = Math.max(legacyResults.length, modernResults.length);
  return [
    `Local runner executed ${total} aligned scenario(s).`,
    `Legacy pass: ${legacyPass}/${total}.`,
    `Modernized pass: ${modernPass}/${total}.`,
    modernPass >= legacyPass
      ? 'Modernized code meets or exceeds legacy pass count.'
      : 'Modernized code is below legacy pass count and needs remediation.',
  ].join(' ');
}

export async function executeParallelRunViaGateway(
  input: ExecuteParallelRunInput,
): Promise<ExecuteParallelRunResult> {
  const url = toParallelRunUrl(input.gatewayUrl);
  if (!url) {
    throw new Error('Parallel runner URL is missing. Set VITE_PARALLEL_RUNNER_URL or provide a runner URL in Stage 6.');
  }

  const legacyPath = input.legacyPath.trim();
  if (!legacyPath) {
    throw new Error('Legacy code path is required for local parallel run.');
  }

  const testCommand = input.testCommand.trim();
  if (!testCommand) {
    throw new Error('Test command is required for local parallel run.');
  }

  const setupCommand = input.setupCommand?.trim() || undefined;
  const modernizedPath = input.modernizedPath?.trim() || undefined;
  const modernizedSourceType: ParallelTargetSourceType =
    input.modernizedSourceType ||
    (input.modernizedGit?.repoUrl
      ? 'git'
      : modernizedPath
        ? 'local_path'
        : 'in_memory');
  const modernizedGit =
    input.modernizedGit && input.modernizedGit.repoUrl.trim()
      ? {
          repoUrl: input.modernizedGit.repoUrl.trim(),
          branch: input.modernizedGit.branch?.trim() || undefined,
          provider: input.modernizedGit.provider || 'generic',
        }
      : undefined;

  if (modernizedSourceType === 'local_path' && !modernizedPath) {
    throw new Error('Modernized local path is required when target source is local path.');
  }
  if (modernizedSourceType === 'git' && !modernizedGit?.repoUrl) {
    throw new Error('Modernized git repository URL is required when target source is git.');
  }

  const scenarios = input.scenarioNames.filter((name) => name.trim());
  const modernizedFilePayload = flattenFiles(input.modernizedFiles)
    .filter((file) => file.type === 'file' && typeof file.path === 'string' && typeof file.content === 'string')
    .map((file) => ({
      path: file.path,
      content: file.content || '',
    }));

  const body = {
    projectId: input.projectId,
    timeoutSeconds: input.timeoutSeconds,
    scenarios,
    legacy: {
      path: legacyPath,
      setupCommand,
      testCommand,
    },
    modernized: {
      sourceType: modernizedSourceType,
      path: modernizedSourceType === 'local_path' ? modernizedPath : undefined,
      git: modernizedSourceType === 'git' ? modernizedGit : undefined,
      setupCommand,
      testCommand,
      files: modernizedSourceType === 'in_memory' ? modernizedFilePayload : [],
    },
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Parallel runner failed (${response.status}): ${responseText.slice(0, 400)}`);
  }

  let parsed: Record<string, unknown> = {};
  if (responseText.trim()) {
    try {
      parsed = JSON.parse(responseText) as Record<string, unknown>;
    } catch {
      throw new Error('Parallel runner returned a non-JSON response.');
    }
  }

  const legacyResults = normalizeResultList(parsed.legacyResults, scenarios);
  const modernResults = normalizeResultList(parsed.modernResults, scenarios);
  const matrixRows =
    parseMatrixRows(parsed.matrix) || buildResultMatrix(legacyResults, modernResults);

  const assessment =
    typeof parsed.assessment === 'string' && parsed.assessment.trim()
      ? parsed.assessment.trim()
      : summarizeAssessment(legacyResults, modernResults);

  const logs =
    parsed.logs && typeof parsed.logs === 'object'
      ? {
          legacy:
            typeof (parsed.logs as Record<string, unknown>).legacy === 'string'
              ? ((parsed.logs as Record<string, unknown>).legacy as string)
              : undefined,
          modernized:
            typeof (parsed.logs as Record<string, unknown>).modernized === 'string'
              ? ((parsed.logs as Record<string, unknown>).modernized as string)
              : undefined,
        }
      : undefined;

  return {
    legacyResults,
    modernResults,
    matrixRows,
    assessment,
    logs,
  };
}
