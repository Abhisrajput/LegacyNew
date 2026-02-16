import React, { useCallback, useMemo, useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Play, Loader2, CheckCircle2, XCircle, Trophy } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { BddTestResult } from '@/types/project';
import { buildProjectContext, extractJsonObject, runAIText } from '@/lib/stageAI';
import { toast } from '@/hooks/use-toast';
import {
  buildResultMatrix,
  executeParallelRunViaGateway,
  ParallelRunMatrixRow,
} from '@/lib/parallelRunGateway';

const CHECKLIST = [
  'All critical test scenarios pass on modernized codebase',
  'Performance metrics are within acceptable range',
  'Error handling behavior is equivalent',
  'Data integrity verified across both systems',
  'Edge cases reviewed and documented',
];

const PARALLEL_RUN_FALLBACK_SCENARIOS = [
  'Authentication and session flow',
  'Create core business record',
  'Update workflow with validation',
  'Read/reporting query response',
  'Failure handling and rollback path',
];

const DEFAULT_TEST_COMMAND = 'npm test -- --run';
const DEFAULT_TIMEOUT_SECONDS = 900;

type ExecutionMode = 'local' | 'ai';
type TargetSourceType = 'in_memory' | 'local_path';

interface ParallelRunPayload {
  legacyResults: BddTestResult[];
  modernResults: BddTestResult[];
  assessment: string;
}

function getEntryName(entry: unknown): string | null {
  if (!entry || typeof entry !== 'object') return null;
  const value = (entry as { name?: unknown }).name;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeStatus(value: unknown): 'pass' | 'fail' | null {
  if (value === 'pass' || value === 'fail') return value;
  if (typeof value === 'string') {
    const raw = value.toLowerCase().trim();
    if (raw === 'pass' || raw === 'passed' || raw === 'ok') return 'pass';
    if (raw === 'fail' || raw === 'failed' || raw === 'error') return 'fail';
  }
  return null;
}

function normalizeDuration(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  return fallback;
}

function normalizeResultEntry({
  entry,
  fallbackName,
  fallbackStatus,
  fallbackDuration,
  fallbackError,
}: {
  entry: unknown;
  fallbackName: string;
  fallbackStatus: 'pass' | 'fail';
  fallbackDuration: number;
  fallbackError?: string;
}): BddTestResult {
  if (!entry || typeof entry !== 'object') {
    return {
      name: fallbackName,
      status: fallbackStatus,
      duration: fallbackDuration,
      error: fallbackError,
    };
  }

  const candidate = entry as {
    name?: unknown;
    status?: unknown;
    duration?: unknown;
    error?: unknown;
  };

  return {
    name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : fallbackName,
    status: normalizeStatus(candidate.status) || fallbackStatus,
    duration: normalizeDuration(candidate.duration, fallbackDuration),
    error:
      typeof candidate.error === 'string' && candidate.error.trim()
        ? candidate.error.trim()
        : fallbackError,
  };
}

function parseParallelRunPayload(raw: string, scenarioNames: string[]): ParallelRunPayload | null {
  const jsonText = extractJsonObject(raw);
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText) as {
      legacyResults?: unknown;
      modernResults?: unknown;
      assessment?: unknown;
    };

    const rawLegacy = Array.isArray(parsed.legacyResults) ? parsed.legacyResults : [];
    const rawModern = Array.isArray(parsed.modernResults) ? parsed.modernResults : [];
    const targetLength = Math.max(
      rawLegacy.length,
      rawModern.length,
      scenarioNames.length > 0 ? scenarioNames.length : PARALLEL_RUN_FALLBACK_SCENARIOS.length,
    );

    const legacyResults: BddTestResult[] = [];
    const modernResults: BddTestResult[] = [];

    for (let i = 0; i < targetLength; i++) {
      const fallbackName =
        scenarioNames[i] ||
        getEntryName(rawLegacy[i]) ||
        getEntryName(rawModern[i]) ||
        PARALLEL_RUN_FALLBACK_SCENARIOS[i % PARALLEL_RUN_FALLBACK_SCENARIOS.length];
      const fallbackDuration = 180 + i * 25;

      const legacy = normalizeResultEntry({
        entry: rawLegacy[i],
        fallbackName,
        fallbackStatus: 'fail',
        fallbackDuration,
      });
      const modern = normalizeResultEntry({
        entry: rawModern[i],
        fallbackName,
        fallbackStatus: 'fail',
        fallbackDuration: legacy.duration || fallbackDuration + 15,
      });

      legacyResults.push(legacy);
      modernResults.push(modern);
    }

    const assessment =
      typeof parsed.assessment === 'string' && parsed.assessment.trim()
        ? parsed.assessment.trim()
        : (raw.trim() || 'Assessment not provided.');

    return { legacyResults, modernResults, assessment };
  } catch {
    return null;
  }
}

function buildFallbackParallelRunPayload(raw: string, scenarioNames: string[]): ParallelRunPayload {
  const fallbackScenarios = scenarioNames.length > 0 ? scenarioNames : PARALLEL_RUN_FALLBACK_SCENARIOS;
  const legacyResults = fallbackScenarios.map((name, index) => ({
    name,
    status: 'fail' as const,
    duration: 190 + index * 20,
    error: 'Generated fallback result from unstructured model output.',
  }));
  const modernResults = fallbackScenarios.map((name, index) => ({
    name,
    status: 'fail' as const,
    duration: 200 + index * 20,
    error: 'Generated fallback result from unstructured model output.',
  }));

  return {
    legacyResults,
    modernResults,
    assessment: `Model output was not structured JSON. Applied fallback normalization so stage execution can continue.\n\nRaw response snapshot:\n${raw.slice(0, 1800)}`,
  };
}

function buildScenarioList(project: ReturnType<typeof useProjectStore.getState>['projects'][number] | undefined): string[] {
  if (!project) return [...PARALLEL_RUN_FALLBACK_SCENARIOS];
  const behaviorDraft = (project.stages[2]?.draftData || {}) as { testResults?: BddTestResult[] };
  const fromBehavior = (behaviorDraft.testResults || [])
    .map((entry) => entry.name?.trim())
    .filter((name): name is string => !!name);
  if (fromBehavior.length > 0) return fromBehavior.slice(0, 20);
  return [...PARALLEL_RUN_FALLBACK_SCENARIOS];
}

function compactLog(log: string | undefined, maxChars = 6000): string {
  if (!log) return '';
  if (log.length <= maxChars) return log;
  return `${log.slice(0, maxChars)}\n...[truncated]`;
}

export const ParallelRunStage: React.FC = () => {
  const {
    activeProjectId,
    setStageStatus,
    setStageProgress,
    setStageDraft,
    clearStageDraft,
    completeProject,
    approveStage,
    getActiveProject,
    rerunStage,
    skipStage,
    logStageFailure,
  } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[6];
  const stageDraft = (stage?.draftData || {}) as {
    legacyResults?: BddTestResult[];
    modernResults?: BddTestResult[];
    assessment?: string;
    checks?: boolean[];
    matrixRows?: ParallelRunMatrixRow[];
    executionMode?: ExecutionMode;
    runnerUrl?: string;
    legacyPath?: string;
    modernizedPath?: string;
    targetSourceType?: TargetSourceType;
    setupCommand?: string;
    testCommand?: string;
    timeoutSeconds?: number;
    legacyLog?: string;
    modernizedLog?: string;
  };
  const { notifyStageFailed } = useStageNotifications();

  const envRunnerUrl = (import.meta.env.VITE_PARALLEL_RUNNER_URL as string | undefined) || '';
  const defaultLegacyPath =
    project?.codebaseSource?.type === 'local' ? project.codebaseSource.path : '';

  const draftLegacyResults = stageDraft.legacyResults || [];
  const draftModernResults = stageDraft.modernResults || [];
  const draftChecks = stageDraft.checks || new Array(CHECKLIST.length).fill(false);
  const initialTargetSourceType: TargetSourceType =
    stageDraft.targetSourceType === 'local_path'
      ? 'local_path'
      : stageDraft.modernizedPath
        ? 'local_path'
        : 'in_memory';

  const [phase, setPhase] = useState<'idle' | 'running' | 'done' | 'complete'>(() => {
    if (project?.completed && stage?.approved) return 'complete';
    if (stage?.approved) return 'done';
    if (draftLegacyResults.length > 0 || draftModernResults.length > 0) return 'done';
    if (stage?.status === 'in-progress') return 'running';
    return 'idle';
  });
  const [progress, setProgress] = useState(0);
  const [legacyResults, setLegacyResults] = useState<BddTestResult[]>(draftLegacyResults);
  const [modernResults, setModernResults] = useState<BddTestResult[]>(draftModernResults);
  const [assessment, setAssessment] = useState(stageDraft.assessment || '');
  const [checks, setChecks] = useState<boolean[]>(draftChecks);
  const [matrixRows, setMatrixRows] = useState<ParallelRunMatrixRow[]>(
    stageDraft.matrixRows || buildResultMatrix(draftLegacyResults, draftModernResults),
  );
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(
    stageDraft.executionMode || (envRunnerUrl ? 'local' : 'ai'),
  );
  const [runnerUrl, setRunnerUrl] = useState(stageDraft.runnerUrl || envRunnerUrl);
  const [legacyPath, setLegacyPath] = useState(stageDraft.legacyPath || defaultLegacyPath);
  const [modernizedPath, setModernizedPath] = useState(stageDraft.modernizedPath || '');
  const [targetSourceType, setTargetSourceType] = useState<TargetSourceType>(initialTargetSourceType);
  const [setupCommand, setSetupCommand] = useState(stageDraft.setupCommand || '');
  const [testCommand, setTestCommand] = useState(stageDraft.testCommand || DEFAULT_TEST_COMMAND);
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(
    Number(stageDraft.timeoutSeconds || DEFAULT_TIMEOUT_SECONDS),
  );
  const [legacyLog, setLegacyLog] = useState(stageDraft.legacyLog || '');
  const [modernizedLog, setModernizedLog] = useState(stageDraft.modernizedLog || '');

  const scenarioNames = useMemo(() => buildScenarioList(project), [project]);
  const allChecked = checks.every(Boolean);
  const localRunBlocked =
    executionMode === 'local' &&
    (
      !runnerUrl.trim() ||
      !legacyPath.trim() ||
      !testCommand.trim() ||
      (targetSourceType === 'local_path' && !modernizedPath.trim())
    );

  const persistExecutionConfig = useCallback(
    (data: Partial<typeof stageDraft>) => {
      if (!activeProjectId) return;
      setStageDraft(activeProjectId, 6, data);
    },
    [activeProjectId, setStageDraft],
  );

  const handleRun = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('running');
    setStageStatus(activeProjectId, 6, 'in-progress');
    setLegacyResults([]);
    setModernResults([]);
    setMatrixRows([]);
    setAssessment('');
    setLegacyLog('');
    setModernizedLog('');
    setChecks(new Array(CHECKLIST.length).fill(false));
    setStageDraft(activeProjectId, 6, {
      legacyResults: [],
      modernResults: [],
      matrixRows: [],
      assessment: '',
      checks: new Array(CHECKLIST.length).fill(false),
      executionMode,
      runnerUrl,
      legacyPath,
      modernizedPath,
      targetSourceType,
      setupCommand,
      testCommand,
      timeoutSeconds,
      legacyLog: '',
      modernizedLog: '',
    });
    setProgress(10);
    setStageProgress(activeProjectId, 6, 10);

    try {
      if (executionMode === 'local') {
        const localResult = await executeParallelRunViaGateway({
          gatewayUrl: runnerUrl,
          projectId: project.id,
          legacyPath,
          modernizedPath: targetSourceType === 'local_path' ? modernizedPath : undefined,
          modernizedSourceType: targetSourceType,
          setupCommand,
          testCommand,
          timeoutSeconds: Math.max(60, timeoutSeconds || DEFAULT_TIMEOUT_SECONDS),
          scenarioNames,
          modernizedFiles: project.modernizedFiles || [],
        });

        setLegacyResults(localResult.legacyResults);
        setModernResults(localResult.modernResults);
        setMatrixRows(localResult.matrixRows);
        setAssessment(localResult.assessment);
        setLegacyLog(compactLog(localResult.logs?.legacy));
        setModernizedLog(compactLog(localResult.logs?.modernized));
        setStageDraft(activeProjectId, 6, {
          legacyResults: localResult.legacyResults,
          modernResults: localResult.modernResults,
          matrixRows: localResult.matrixRows,
          assessment: localResult.assessment,
          executionMode,
          runnerUrl,
          legacyPath,
          modernizedPath,
          targetSourceType,
          setupCommand,
          testCommand,
          timeoutSeconds,
          legacyLog: compactLog(localResult.logs?.legacy),
          modernizedLog: compactLog(localResult.logs?.modernized),
        });

        setProgress(100);
        setStageProgress(activeProjectId, 6, 100);
        setPhase('done');
        toast({
          title: 'Local parallel run complete',
          description: `Executed ${localResult.matrixRows.length} aligned scenario(s) on legacy and modernized code.`,
        });
        return;
      }

      const prompt = [
        'You are performing Stage 6: Parallel Run.',
        'Return STRICT JSON object only:',
        '{"legacyResults":[{"name":"string","status":"pass|fail","duration":number,"error":"optional string"}],"modernResults":[{"name":"string","status":"pass|fail","duration":number,"error":"optional string"}],"assessment":"string"}',
        'Use the SAME scenario names and order for both arrays.',
        `Scenario names (must match exactly): ${JSON.stringify(scenarioNames)}`,
        '',
        buildProjectContext(project, 6),
      ].join('\n');

      const raw = await runAIText({
        project,
        stageIndex: 6,
        action: 'review',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          const pct = Math.min(95, Math.max(10, Math.floor(text.length / 50)));
          setProgress(pct);
          setStageProgress(activeProjectId, 6, pct);
        },
      });

      let payload = parseParallelRunPayload(raw, scenarioNames);

      if (!payload) {
        const repairPrompt = [
          'Convert the following Stage 6 output into STRICT JSON object only.',
          'Required schema:',
          '{"legacyResults":[{"name":"string","status":"pass|fail","duration":number,"error":"optional string"}],"modernResults":[{"name":"string","status":"pass|fail","duration":number,"error":"optional string"}],"assessment":"string"}',
          `Scenario names must match this list exactly in order: ${JSON.stringify(scenarioNames)}`,
          'No markdown fences, no prose outside JSON.',
          '',
          raw,
        ].join('\n');

        try {
          const repairedRaw = await runAIText({
            project,
            stageIndex: 6,
            action: 'review',
            llmRole: 'primary',
            prompt: repairPrompt,
          });
          payload = parseParallelRunPayload(repairedRaw, scenarioNames);
        } catch {
          // Fall through to deterministic fallback.
        }
      }

      if (!payload) {
        payload = buildFallbackParallelRunPayload(raw, scenarioNames);
        toast({
          title: 'Parallel run normalized',
          description: 'Model output was not valid JSON. Applied fallback parsing so you can continue.',
        });
      }

      const nextMatrix = buildResultMatrix(payload.legacyResults, payload.modernResults);
      const nextAssessment = `AI-estimated parallel run. Use local runner mode for executable validation.\n\n${payload.assessment || 'Assessment not provided.'}`;

      setLegacyResults(payload.legacyResults);
      setModernResults(payload.modernResults);
      setMatrixRows(nextMatrix);
      setAssessment(nextAssessment);
      setStageDraft(activeProjectId, 6, {
        legacyResults: payload.legacyResults,
        modernResults: payload.modernResults,
        matrixRows: nextMatrix,
        assessment: nextAssessment,
        executionMode,
        runnerUrl,
        legacyPath,
        modernizedPath,
        targetSourceType,
        setupCommand,
        testCommand,
        timeoutSeconds,
        legacyLog: '',
        modernizedLog: '',
      });
      setProgress(100);
      setStageProgress(activeProjectId, 6, 100);
      setPhase('done');
    } catch (error) {
      setPhase('idle');
      setProgress(0);
      const message = error instanceof Error ? error.message : 'Parallel run failed.';
      logStageFailure(activeProjectId, 6, message);
      notifyStageFailed(6, message);
      toast({
        title: 'Parallel run failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [
    activeProjectId,
    executionMode,
    legacyPath,
    logStageFailure,
    modernizedPath,
    notifyStageFailed,
    project,
    runnerUrl,
    scenarioNames,
    setStageDraft,
    setStageProgress,
    setStageStatus,
    setupCommand,
    testCommand,
    targetSourceType,
    timeoutSeconds,
  ]);

  const handleComplete = (comment: string) => {
    if (!activeProjectId) return;
    approveStage(activeProjectId, 6, 'approved', undefined, false, comment);
    completeProject(activeProjectId);
    setPhase('complete');
    setTimeout(() => {
      useProjectStore.getState().setActiveStage(7);
    }, 1500);
  };

  const ResultColumn = ({ title, results }: { title: string; results: BddTestResult[] }) => (
    <div className="flex-1">
      <h4 className="text-sm font-medium mb-2">{title}</h4>
      <div className="space-y-1">
        {results.map((result, index) => (
          <div key={`${result.name}-${index}`} className="flex items-center gap-2 p-2 rounded text-xs bg-muted/50">
            {result.status === 'pass' ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
            )}
            <span className="flex-1 truncate">{result.name}</span>
            <span className="text-muted-foreground">{result.duration}ms</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h2 className="text-lg font-semibold">Parallel Run</h2>
        <p className="text-sm text-muted-foreground">
          Execute the same test scenarios on legacy and modernized systems, then compare results.
        </p>
      </div>
      <StagePromptBanner stageIndex={6} />

      {(phase === 'idle' || phase === 'done' || phase === 'complete') && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Execution Source</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={executionMode === 'local' ? 'default' : 'outline'}
                onClick={() => {
                  setExecutionMode('local');
                  persistExecutionConfig({ executionMode: 'local' });
                }}
              >
                Local Runner
              </Button>
              <Button
                type="button"
                size="sm"
                variant={executionMode === 'ai' ? 'default' : 'outline'}
                onClick={() => {
                  setExecutionMode('ai');
                  persistExecutionConfig({ executionMode: 'ai' });
                }}
              >
                AI Estimate
              </Button>
            </div>

            {executionMode === 'local' ? (
              <div className="grid md:grid-cols-2 gap-3">
                <div className="md:col-span-2">
                  <Label className="text-xs">Runner URL</Label>
                  <Input
                    value={runnerUrl}
                    onChange={(event) => {
                      const value = event.target.value;
                      setRunnerUrl(value);
                      persistExecutionConfig({ runnerUrl: value });
                    }}
                    placeholder="http://127.0.0.1:8089"
                    className="mt-1 text-xs"
                  />
                </div>
                <div className="md:col-span-2 space-y-2">
                  <Label className="text-xs">Modernized Target Source</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={targetSourceType === 'in_memory' ? 'default' : 'outline'}
                      onClick={() => {
                        setTargetSourceType('in_memory');
                        persistExecutionConfig({ targetSourceType: 'in_memory' });
                      }}
                    >
                      In-memory Files
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={targetSourceType === 'local_path' ? 'default' : 'outline'}
                      onClick={() => {
                        setTargetSourceType('local_path');
                        persistExecutionConfig({ targetSourceType: 'local_path' });
                      }}
                    >
                      Local Path
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Use in-memory for generated files or local path for an existing working copy.
                  </p>
                </div>
                <div>
                  <Label className="text-xs">Legacy Code Path</Label>
                  <Input
                    value={legacyPath}
                    onChange={(event) => {
                      const value = event.target.value;
                      setLegacyPath(value);
                      persistExecutionConfig({ legacyPath: value });
                    }}
                    placeholder="/absolute/path/to/legacy/repo"
                    className="mt-1 text-xs"
                  />
                </div>
                {targetSourceType === 'local_path' && (
                  <div>
                    <Label className="text-xs">Modernized Code Path</Label>
                    <Input
                      value={modernizedPath}
                      onChange={(event) => {
                        const value = event.target.value;
                        setModernizedPath(value);
                        persistExecutionConfig({ modernizedPath: value });
                      }}
                      placeholder="/absolute/path/to/modernized/repo"
                      className="mt-1 text-xs"
                    />
                  </div>
                )}
                <div>
                  <Label className="text-xs">Setup Command (optional)</Label>
                  <Input
                    value={setupCommand}
                    onChange={(event) => {
                      const value = event.target.value;
                      setSetupCommand(value);
                      persistExecutionConfig({ setupCommand: value });
                    }}
                    placeholder="npm ci"
                    className="mt-1 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Test Command (same for both)</Label>
                  <Input
                    value={testCommand}
                    onChange={(event) => {
                      const value = event.target.value;
                      setTestCommand(value);
                      persistExecutionConfig({ testCommand: value });
                    }}
                    placeholder="npm test -- --run"
                    className="mt-1 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs">Timeout (seconds)</Label>
                  <Input
                    type="number"
                    value={timeoutSeconds}
                    min={60}
                    onChange={(event) => {
                      const value = Math.max(60, Number(event.target.value || DEFAULT_TIMEOUT_SECONDS));
                      setTimeoutSeconds(value);
                      persistExecutionConfig({ timeoutSeconds: value });
                    }}
                    className="mt-1 text-xs"
                  />
                </div>
                <div className="md:col-span-2 text-xs text-muted-foreground">
                  Local runner mode executes identical scenario names on both codebases and returns a comparison matrix.
                  In-memory mode sends generated files, and local path mode runs a working copy.
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                AI estimate mode does not execute code locally. Use Local Runner mode for executable matrix validation.
              </p>
            )}

            <div className="text-xs text-muted-foreground">
              Scenario set: {scenarioNames.join(', ')}
            </div>
          </CardContent>
        </Card>
      )}

      {phase === 'idle' && (
        <Button onClick={handleRun} disabled={localRunBlocked}>
          <Play className="h-4 w-4 mr-1" /> Execute Parallel Validation
        </Button>
      )}

      {phase === 'running' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {executionMode === 'local'
              ? 'Running local legacy and modernized test commands...'
              : 'Generating AI-estimated comparison...'}
          </div>
          <Progress value={progress} className="h-2" />
        </div>
      )}

      {(phase === 'done' || phase === 'complete') && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Side-by-Side Comparison</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex gap-6">
                <ResultColumn title="Legacy Codebase" results={legacyResults} />
                <div className="w-px bg-border" />
                <ResultColumn title="Modernized Codebase" results={modernResults} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Result Matrix</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {matrixRows.map((row, index) => (
                <div key={`${row.name}-${index}`} className="grid grid-cols-[1fr_120px_120px_90px] gap-2 text-xs p-2 rounded bg-muted/40">
                  <span className="font-medium truncate">{row.name}</span>
                  <span className={row.legacyStatus === 'pass' ? 'text-success' : 'text-destructive'}>
                    Legacy: {row.legacyStatus} ({row.legacyDuration}ms)
                  </span>
                  <span className={row.modernStatus === 'pass' ? 'text-success' : 'text-destructive'}>
                    Modern: {row.modernStatus} ({row.modernDuration}ms)
                  </span>
                  <span className={row.durationDelta <= 0 ? 'text-success' : 'text-warning'}>
                    Δ {row.durationDelta}ms
                  </span>
                </div>
              ))}
              {matrixRows.length === 0 && (
                <p className="text-xs text-muted-foreground">No matrix rows available.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Assessment</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2">
              <p className="whitespace-pre-wrap">{assessment}</p>
            </CardContent>
          </Card>

          {(legacyLog || modernizedLog) && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Execution Logs</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {legacyLog && (
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">Legacy log</summary>
                    <pre className="mt-2 text-xs terminal-font whitespace-pre-wrap bg-muted p-2 rounded">{legacyLog}</pre>
                  </details>
                )}
                {modernizedLog && (
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">Modernized log</summary>
                    <pre className="mt-2 text-xs terminal-font whitespace-pre-wrap bg-muted p-2 rounded">{modernizedLog}</pre>
                  </details>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Manual Verification Checklist</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {CHECKLIST.map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Checkbox
                    id={`check-${index}`}
                    checked={checks[index]}
                    onCheckedChange={(value) => setChecks((current) => {
                      const next = [...current];
                      next[index] = !!value;
                      if (activeProjectId) {
                        setStageDraft(activeProjectId, 6, { checks: next });
                      }
                      return next;
                    })}
                    disabled={phase === 'complete'}
                  />
                  <label htmlFor={`check-${index}`} className="text-sm">{item}</label>
                </div>
              ))}
            </CardContent>
          </Card>

          {phase === 'done' && allChecked && !stage?.approved && (
            <ApprovalGate
              approved={false}
              history={stage?.approvalHistory ?? []}
              onApprove={(comment) => { handleComplete(comment); }}
              onReject={(comment) => {
                if (activeProjectId) {
                  approveStage(activeProjectId, 6, 'rejected', undefined, false, comment);
                  clearStageDraft(activeProjectId, 6);
                  setPhase('idle');
                }
              }}
              stageIndex={6}
              onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 6); }}
            />
          )}

          {stage?.approved && (
            <ApprovalGate
              approved={true}
              history={stage.approvalHistory}
              onApprove={() => {}}
              onReject={() => {}}
              stageIndex={6}
              onRerun={() => {
                if (activeProjectId) {
                  clearStageDraft(activeProjectId, 6);
                  rerunStage(activeProjectId, 6);
                  setPhase('idle');
                }
              }}
            />
          )}

          {phase === 'complete' && (
            <Card className="border-success bg-success/5">
              <CardContent className="p-6 text-center space-y-2">
                <Trophy className="h-10 w-10 text-success mx-auto" />
                <h3 className="text-lg font-semibold">Modernization Complete!</h3>
                <p className="text-sm text-muted-foreground">
                  The legacy system has been successfully modernized. All stages approved and verification complete.
                </p>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
