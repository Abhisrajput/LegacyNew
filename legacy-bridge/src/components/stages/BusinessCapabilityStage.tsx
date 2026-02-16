import React, { useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ValidationResults } from '@/components/shared/ValidationResults';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { Sparkles, Loader2, FileCode } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { buildProjectContext, generateValidationResult, runAIText } from '@/lib/stageAI';
import { toast } from '@/hooks/use-toast';

export const BusinessCapabilityStage: React.FC = () => {
  const { activeProjectId, setStageStatus, setStageProgress, setValidationResult, setStageDraft, clearStageDraft, approveStage, getActiveProject, rerunStage, skipStage, logStageFailure } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[3];
  const stageDraft = (stage?.draftData || {}) as {
    capabilityMapText?: string;
  };
  const { notifyStageStarted, notifyStageCompleted, notifyStageFailed } = useStageNotifications();

  const [phase, setPhase] = useState<'idle' | 'generating' | 'done'>(
    stage?.approved || !!stageDraft.capabilityMapText ? 'done' : 'idle'
  );
  const [progress, setProgress] = useState(0);
  const [capabilityMapText, setCapabilityMapText] = useState(stageDraft.capabilityMapText || '');

  const handleGenerate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('generating');
    setCapabilityMapText('');
    setStageDraft(activeProjectId, 3, { capabilityMapText: '' });
    setProgress(5);
    setStageProgress(activeProjectId, 3, 5);
    setStageStatus(activeProjectId, 3, 'in-progress');

    try {
      const prompt = [
        'You are performing Stage 3: Business Capability Mapping.',
        'Generate a capability map document in markdown.',
        'Include capability hierarchy, ownership, dependencies, risks, and modernization priority.',
        'For each capability include impacted modules/components.',
        '',
        buildProjectContext(project, 3),
      ].join('\n');

      const output = await runAIText({
        project,
        stageIndex: 3,
        action: 'analyze',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          setCapabilityMapText(text);
          setStageDraft(activeProjectId, 3, { capabilityMapText: text });
          setProgress(Math.min(95, Math.max(5, Math.floor(text.length / 40))));
        },
      });

      setCapabilityMapText(output);
      setStageDraft(activeProjectId, 3, { capabilityMapText: output });
      setProgress(100);
      setStageProgress(activeProjectId, 3, 100);
      const validation = await generateValidationResult({
        project,
        stageIndex: 3,
        stageOutput: output,
      });
      setValidationResult(activeProjectId, 3, validation);
      setPhase('done');
    } catch (error) {
      setPhase('idle');
      setProgress(0);
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 3, message);
      notifyStageFailed(3, message);
      toast({
        title: 'Capability mapping failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [activeProjectId, project, setStageStatus, setStageProgress, setValidationResult, setStageDraft, logStageFailure, notifyStageFailed]);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold">Business Capability Map</h2>
        <p className="text-sm text-muted-foreground">Map business capabilities to code components.</p>
      </div>
      <StagePromptBanner stageIndex={3} />

      {phase === 'idle' && (
        <Button onClick={handleGenerate}><Sparkles className="h-4 w-4 mr-1" /> Generate Capability Map</Button>
      )}

      {phase === 'generating' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Mapping business capabilities...
          </div>
          <Progress value={progress} className="h-2" />
        </div>
      )}

      {phase === 'done' && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <FileCode className="h-4 w-4" /> Capability Map
              </CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-sm terminal-font">{capabilityMapText}</pre>
            </CardContent>
          </Card>

          {stage?.validationResult && <ValidationResults result={stage.validationResult} />}

          <ApprovalGate
            approved={stage?.approved ?? false}
            history={stage?.approvalHistory ?? []}
            onApprove={(comment) => activeProjectId && approveStage(activeProjectId, 3, 'approved', undefined, false, comment)}
            onReject={(comment) => { if (activeProjectId) { approveStage(activeProjectId, 3, 'rejected', undefined, false, comment); clearStageDraft(activeProjectId, 3); setPhase('idle'); } }}
            stageIndex={3}
            onRerun={() => { if (activeProjectId) { clearStageDraft(activeProjectId, 3); rerunStage(activeProjectId, 3); setPhase('idle'); } }}
            onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 3); }}
          />
        </>
      )}
    </div>
  );
};
