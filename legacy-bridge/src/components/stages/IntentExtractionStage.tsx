import React, { useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AnimatedText } from '@/components/shared/AnimatedText';
import { ValidationResults } from '@/components/shared/ValidationResults';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { Sparkles, FileText, Loader2 } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { generateValidationResult, runAIText, buildProjectContext } from '@/lib/stageAI';
import { toast } from '@/hooks/use-toast';

export const IntentExtractionStage: React.FC = () => {
  const { activeProjectId, setStageStatus, setStageProgress, setValidationResult, setStageDraft, clearStageDraft, approveStage, addArtifact, getActiveProject, rerunStage, skipStage, logStageFailure } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[1];
  const stageDraft = (stage?.draftData || {}) as {
    requirementsText?: string;
    showValidation?: boolean;
  };
  const { notifyStageStarted, notifyStageCompleted, notifyStageFailed } = useStageNotifications();

  const [phase, setPhase] = useState<'idle' | 'generating' | 'validating' | 'done'>(
    stage?.approved || !!stageDraft.requirementsText ? 'done' : 'idle'
  );
  const [progress, setProgress] = useState(0);
  const [requirementsText, setRequirementsText] = useState(stageDraft.requirementsText || '');
  const [showValidation, setShowValidation] = useState(
    stage?.approved || stageDraft.showValidation || !!stage?.validationResult || false,
  );

  const handleGenerate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('generating');
    setRequirementsText('');
    setShowValidation(false);
    setStageDraft(activeProjectId, 1, { requirementsText: '', showValidation: false });
    setProgress(5);
    setStageProgress(activeProjectId, 1, 5);
    setStageStatus(activeProjectId, 1, 'in-progress');
    notifyStageStarted(1);

    try {
      const prompt = [
        'You are performing Stage 1: Intent Extraction.',
        'Generate a high-quality requirements document in markdown.',
        'Include: business goals, key workflows, domain entities, business rules, integration points, assumptions, and open questions.',
        'Be explicit, concrete, and implementation-ready.',
        '',
        buildProjectContext(project, 1),
      ].join('\n');

      const generated = await runAIText({
        project,
        stageIndex: 1,
        action: 'analyze',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          setRequirementsText(text);
          setStageDraft(activeProjectId, 1, { requirementsText: text });
        },
      });

      setRequirementsText(generated);
      setProgress(70);
      setStageProgress(activeProjectId, 1, 70);
      setPhase('validating');

      const validation = await generateValidationResult({
        project,
        stageIndex: 1,
        stageOutput: generated,
      });

      addArtifact(activeProjectId, 1, 'requirements.md');
      setValidationResult(activeProjectId, 1, validation);
      setProgress(100);
      setStageProgress(activeProjectId, 1, 100);
      setShowValidation(true);
      setStageDraft(activeProjectId, 1, {
        requirementsText: generated,
        showValidation: true,
      });
      setPhase('done');
    } catch (error) {
      setPhase('idle');
      setProgress(0);
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 1, message);
      notifyStageFailed(1, message);
      toast({
        title: 'Intent extraction failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [activeProjectId, project, setStageStatus, setStageProgress, setValidationResult, setStageDraft, addArtifact, notifyStageStarted, logStageFailure, notifyStageFailed]);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold">Intent Extraction</h2>
        <p className="text-sm text-muted-foreground">Extract system requirements from the legacy codebase using AI analysis.</p>
      </div>
      <StagePromptBanner stageIndex={1} />

      {phase === 'idle' && (
        <Button onClick={handleGenerate}>
          <Sparkles className="h-4 w-4 mr-1" /> Generate Requirements
        </Button>
      )}

      {(phase === 'generating' || phase === 'validating') && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {phase === 'generating' ? 'Analyzing codebase and generating requirements...' : 'Validating requirements against codebase...'}
          </div>
          <Progress value={progress} className="h-2" />
        </div>
      )}

      {phase === 'generating' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <FileText className="h-4 w-4" /> Requirements Document
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AnimatedText text={requirementsText || 'Generating requirements...'} speed={8} />
          </CardContent>
        </Card>
      )}

      {phase === 'done' && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <FileText className="h-4 w-4" /> Requirements Document
              </CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-sm terminal-font">{requirementsText}</pre>
            </CardContent>
          </Card>

          {showValidation && stage?.validationResult && (
            <ValidationResults result={stage.validationResult} />
          )}

          {!stage?.approved && (
            <ApprovalGate
              approved={false}
              history={stage?.approvalHistory ?? []}
              onApprove={(comment) => { if (activeProjectId) { approveStage(activeProjectId, 1, 'approved', undefined, false, comment); notifyStageCompleted(1); } }}
              onReject={(comment) => {
                if (activeProjectId) {
                  approveStage(activeProjectId, 1, 'rejected', undefined, false, comment);
                  clearStageDraft(activeProjectId, 1);
                  setPhase('idle');
                  setShowValidation(false);
                  setProgress(0);
                }
              }}
              stageIndex={1}
              onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 1); }}
            />
          )}

          {stage?.approved && (
            <ApprovalGate
              approved={true}
              history={stage.approvalHistory}
              onApprove={() => {}}
              onReject={() => {}}
              stageIndex={1}
              onRerun={() => { if (activeProjectId) { clearStageDraft(activeProjectId, 1); rerunStage(activeProjectId, 1); setPhase('idle'); setShowValidation(false); setProgress(0); } }}
            />
          )}
        </>
      )}
    </div>
  );
};
