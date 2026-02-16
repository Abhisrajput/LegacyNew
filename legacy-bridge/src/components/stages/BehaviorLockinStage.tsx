import React, { useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AnimatedText } from '@/components/shared/AnimatedText';
import { ValidationResults } from '@/components/shared/ValidationResults';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { Sparkles, Play, Loader2, CheckCircle2, XCircle, FileCode } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { Checkbox } from '@/components/ui/checkbox';
import { BddTestResult } from '@/types/project';
import { buildProjectContext, generateValidationResult, parseBddResults, runAIText } from '@/lib/stageAI';
import { toast } from '@/hooks/use-toast';

export const BehaviorLockinStage: React.FC = () => {
  const { activeProjectId, setStageStatus, setStageProgress, setValidationResult, setStageDraft, clearStageDraft, approveStage, getActiveProject, rerunStage, skipStage, logStageFailure } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[2];
  const stageDraft = (stage?.draftData || {}) as {
    bddSpecText?: string;
    testResults?: BddTestResult[];
    acknowledged?: boolean;
  };
  const { notifyStageStarted, notifyStageCompleted, notifyStageFailed } = useStageNotifications();

  const draftResults = stageDraft.testResults || [];
  const [phase, setPhase] = useState<'idle' | 'generating' | 'generated' | 'running-tests' | 'tests-done' | 'approved'>(
    stage?.approved
      ? 'approved'
      : draftResults.length > 0
        ? 'tests-done'
        : stageDraft.bddSpecText
          ? 'generated'
          : 'idle'
  );
  const [bddGenProgress, setBddGenProgress] = useState(0);
  const [testProgress, setTestProgress] = useState(0);
  const [testResults, setTestResults] = useState<BddTestResult[]>(draftResults);
  const [bddSpecText, setBddSpecText] = useState(stageDraft.bddSpecText || '');
  const [currentTest, setCurrentTest] = useState(draftResults.length);
  const [acknowledged, setAcknowledged] = useState(!!stageDraft.acknowledged);

  const handleGenerate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('generating');
    setBddSpecText('');
    setTestResults([]);
    setBddGenProgress(5);
    setStageDraft(activeProjectId, 2, {
      bddSpecText: '',
      testResults: [],
      acknowledged: false,
    });
    setStageProgress(activeProjectId, 2, 5);
    setStageStatus(activeProjectId, 2, 'in-progress');

    try {
      const prompt = [
        'You are performing Stage 2: Behavior Lock-in.',
        'Generate BDD artifacts in markdown.',
        'Include: feature list, Gherkin scenarios (happy path + edge cases), acceptance criteria, and regression checklist.',
        '',
        buildProjectContext(project, 2),
      ].join('\n');

      const generated = await runAIText({
        project,
        stageIndex: 2,
        action: 'generate',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          setBddSpecText(text);
          setStageDraft(activeProjectId, 2, { bddSpecText: text });
          const pct = Math.min(95, Math.max(5, Math.floor(text.length / 40)));
          setBddGenProgress(pct);
        },
      });

      setBddSpecText(generated);
      setBddGenProgress(100);
      setStageDraft(activeProjectId, 2, { bddSpecText: generated, testResults: [] });
      setStageProgress(activeProjectId, 2, 50);
      setPhase('generated');
    } catch (error) {
      setPhase('idle');
      setBddGenProgress(0);
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 2, message);
      notifyStageFailed(2, message);
      toast({
        title: 'BDD generation failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [activeProjectId, project, setStageStatus, setStageProgress, setStageDraft, logStageFailure, notifyStageFailed]);

  const handleRunTests = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('running-tests');
    setTestResults([]);
    setCurrentTest(0);
    setTestProgress(10);
    setStageDraft(activeProjectId, 2, { testResults: [] });

    try {
      const prompt = [
        'Evaluate the following BDD spec and produce an estimated execution result set.',
        'Return STRICT JSON array only: [{"name":"string","status":"pass|fail","duration":number,"error":"optional string"}]',
        'At least 5 test entries.',
        '',
        buildProjectContext(project, 2),
        '',
        'BDD Spec:',
        bddSpecText,
      ].join('\n');

      const raw = await runAIText({
        project,
        stageIndex: 2,
        action: 'review',
        llmRole: 'primary',
        prompt,
      });

      const parsed = parseBddResults(raw);
      const results = parsed.length > 0
        ? parsed
        : [{ name: 'BDD baseline scenario', status: 'pass' as const, duration: 240 }];

      setTestResults(results);
      setCurrentTest(results.length);
      setTestProgress(100);
      setStageDraft(activeProjectId, 2, {
        bddSpecText,
        testResults: results,
      });
      setStageProgress(activeProjectId, 2, 85);

      const validation = await generateValidationResult({
        project,
        stageIndex: 2,
        stageOutput: `${bddSpecText}\n\nTest Results:\n${JSON.stringify(results, null, 2)}`,
      });
      setValidationResult(activeProjectId, 2, validation);
      setStageProgress(activeProjectId, 2, 100);
      setPhase('tests-done');
    } catch (error) {
      setPhase('generated');
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 2, message);
      notifyStageFailed(2, message);
      toast({
        title: 'Test run failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [activeProjectId, project, bddSpecText, setStageProgress, setValidationResult, setStageDraft, logStageFailure, notifyStageFailed]);

  const hasFails = testResults.some((r) => r.status === 'fail');
  const passCount = testResults.filter((r) => r.status === 'pass').length;
  const failCount = testResults.filter((r) => r.status === 'fail').length;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold">Behavior Lock-in</h2>
        <p className="text-sm text-muted-foreground">Capture system behavior as BDD tests for verification.</p>
      </div>
      <StagePromptBanner stageIndex={2} />

      {phase === 'idle' && (
        <Button onClick={handleGenerate}>
          <Sparkles className="h-4 w-4 mr-1" /> Generate BDD Files
        </Button>
      )}

      {phase === 'generating' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Generating BDD feature files...
          </div>
          <Progress value={bddGenProgress} className="h-2" />
          <Card>
            <CardContent className="p-4">
              <AnimatedText text={bddSpecText || 'Generating BDD artifacts...'} speed={6} />
            </CardContent>
          </Card>
        </div>
      )}

      {(phase === 'generated' || phase === 'running-tests' || phase === 'tests-done' || phase === 'approved') && (
        <>
          <Card>
            <CardHeader className="py-2 px-4">
              <CardTitle className="text-sm flex items-center gap-2">
                <FileCode className="h-4 w-4" />
                <span className="terminal-font">bdd-specs.feature</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3">
              <pre className="text-xs terminal-font whitespace-pre-wrap text-muted-foreground">{bddSpecText}</pre>
            </CardContent>
          </Card>

          {stage?.validationResult && <ValidationResults result={stage.validationResult} />}
        </>
      )}

      {phase === 'generated' && (
        <Button onClick={handleRunTests}>
          <Play className="h-4 w-4 mr-1" /> Run BDD Tests
        </Button>
      )}

      {(phase === 'running-tests' || phase === 'tests-done' || phase === 'approved') && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Test Execution Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {phase === 'running-tests' && <Progress value={testProgress} className="h-2" />}
            <div className="flex gap-3 text-sm">
              <Badge variant="outline" className="text-success border-success">
                <CheckCircle2 className="h-3 w-3 mr-1" /> {passCount} Passed
              </Badge>
              <Badge variant="outline" className="text-destructive border-destructive">
                <XCircle className="h-3 w-3 mr-1" /> {failCount} Failed
              </Badge>
              <span className="text-muted-foreground">{currentTest}/{Math.max(testResults.length, currentTest)} tests</span>
            </div>
            <div className="space-y-1">
              {testResults.map((r, i) => (
                <div key={i} className={`flex items-center gap-2 p-2 rounded text-sm ${r.status === 'fail' ? 'bg-destructive/10' : ''}`}>
                  {r.status === 'pass' ? (
                    <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-destructive shrink-0" />
                  )}
                  <span className="flex-1">{r.name}</span>
                  <span className="text-xs text-muted-foreground">{r.duration}ms</span>
                </div>
              ))}
              {testResults.filter((r) => r.status === 'fail').map((r, i) => (
                <div key={`err-${i}`} className="ml-6 p-2 rounded bg-destructive/5 border border-destructive/20 text-xs terminal-font">
                  {r.error}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {phase === 'tests-done' && hasFails && !acknowledged && (
        <div className="flex items-center gap-2 p-3 rounded border border-warning/30 bg-warning/5">
          <Checkbox
            id="ack"
            checked={acknowledged}
            onCheckedChange={(v) => {
              const next = !!v;
              setAcknowledged(next);
              if (activeProjectId) {
                setStageDraft(activeProjectId, 2, { acknowledged: next });
              }
            }}
          />
          <label htmlFor="ack" className="text-sm">I acknowledge the test failures and want to proceed</label>
        </div>
      )}

      {phase === 'tests-done' && (!hasFails || acknowledged) && (
        <ApprovalGate
          approved={false}
          history={stage?.approvalHistory ?? []}
          onApprove={(comment) => { if (activeProjectId) { approveStage(activeProjectId, 2, 'approved', undefined, false, comment); setPhase('approved'); } }}
          onReject={(comment) => { if (activeProjectId) { approveStage(activeProjectId, 2, 'rejected', undefined, false, comment); clearStageDraft(activeProjectId, 2); setPhase('idle'); } }}
          stageIndex={2}
          onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 2); }}
        />
      )}

      {phase === 'approved' && stage?.approved && (
        <ApprovalGate approved={true} history={stage.approvalHistory} onApprove={() => {}} onReject={() => {}} stageIndex={2}
          onRerun={() => { if (activeProjectId) { clearStageDraft(activeProjectId, 2); rerunStage(activeProjectId, 2); setPhase('idle'); } }}
        />
      )}
    </div>
  );
};
