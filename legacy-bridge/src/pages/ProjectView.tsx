import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useParams, useNavigate } from 'react-router-dom';
import { SetupStage } from '@/components/stages/SetupStage';
import { IntentExtractionStage } from '@/components/stages/IntentExtractionStage';
import { BehaviorLockinStage } from '@/components/stages/BehaviorLockinStage';
import { BusinessCapabilityStage } from '@/components/stages/BusinessCapabilityStage';
import { ModernizationApproachStage } from '@/components/stages/ModernizationApproachStage';
import { CoCreateStage } from '@/components/stages/CoCreateStage';
import { ParallelRunStage } from '@/components/stages/ParallelRunStage';
import { ContinuousModernizationStage } from '@/components/stages/ContinuousModernizationStage';
import { Lock, SkipForward, AlertTriangle, Edit3, Cpu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { STAGE_NAMES } from '@/types/project';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const stageComponents = [
  SetupStage,
  IntentExtractionStage,
  BehaviorLockinStage,
  BusinessCapabilityStage,
  ModernizationApproachStage,
  CoCreateStage,
  ParallelRunStage,
  ContinuousModernizationStage,
];

const ProjectView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { projects, setActiveProject, activeStageIndex, skipStage, updateStagePrompt } = useProjectStore();
  const project = projects.find((p) => p.id === id);
  const [showSkipDialog, setShowSkipDialog] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [promptValue, setPromptValue] = useState('');

  React.useEffect(() => {
    if (id) setActiveProject(id);
  }, [id]);

  React.useEffect(() => {
    if (project && activeStageIndex !== undefined) {
      setPromptValue(project.stagePrompts?.[activeStageIndex] || '');
      setEditingPrompt(false);
    }
  }, [activeStageIndex, project?.id]);

  if (!project) {
    navigate('/');
    return null;
  }

  const stage = project.stages[activeStageIndex];

  if (stage.status === 'locked') {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
        <Lock className="h-8 w-8 mb-3" />
        <p className="text-sm">This stage is locked. Complete the previous stage to continue.</p>
      </div>
    );
  }

  // Only show skip/re-run banner if this stage has been run before (has approval history = was previously completed then re-opened)
  const wasUnlockedForRerun = activeStageIndex > 0 && stage.status === 'pending' && !stage.approved && 
    stage.approvalHistory.length > 0;
  const showSkipBanner = wasUnlockedForRerun;

  const handleSkipConfirm = () => {
    if (id) skipStage(id, activeStageIndex);
    setShowSkipDialog(false);
  };

  const handlePromptSave = () => {
    if (id) {
      updateStagePrompt(id, activeStageIndex, promptValue);
      setEditingPrompt(false);
    }
  };

  const StageComponent = stageComponents[activeStageIndex];
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 flex items-center justify-between">
          <span className="text-sm text-muted-foreground flex items-center gap-2">
            <Cpu className="h-4 w-4" />
            Total Tokens Consumed (all stages + continuous chat)
          </span>
          <span className="text-base font-semibold">{project.metrics.tokensUsed.toLocaleString()}</span>
        </CardContent>
      </Card>
      {showSkipBanner && (
        <>
          <Card className="border-dashed border-muted-foreground/30 bg-muted/30">
            <CardContent className="p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  This stage was unlocked for re-run. You can skip it or edit the prompt before re-running.
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowSkipDialog(true)}
                  className="text-muted-foreground"
                >
                  <SkipForward className="h-4 w-4 mr-1" /> Skip Stage
                </Button>
              </div>

              {/* Editable prompt for re-run */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                    <Edit3 className="h-3 w-3" /> Stage Prompt for {STAGE_NAMES[activeStageIndex]}
                  </span>
                  {!editingPrompt && (
                    <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => setEditingPrompt(true)}>
                      Edit Prompt
                    </Button>
                  )}
                </div>
                {editingPrompt ? (
                  <div className="space-y-2">
                    <Textarea
                      value={promptValue}
                      onChange={(e) => setPromptValue(e.target.value)}
                      placeholder={`Custom prompt for ${STAGE_NAMES[activeStageIndex]}...`}
                      className="text-sm min-h-[80px]"
                      rows={3}
                    />
                    <div className="flex gap-2 justify-end">
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setEditingPrompt(false); setPromptValue(project.stagePrompts?.[activeStageIndex] || ''); }}>
                        Cancel
                      </Button>
                      <Button size="sm" className="h-7 text-xs" onClick={handlePromptSave}>
                        Save Prompt
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    {project.stagePrompts?.[activeStageIndex] || 'No custom prompt set. Click "Edit Prompt" to customize.'}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Skip Confirmation Dialog */}
          <AlertDialog open={showSkipDialog} onOpenChange={setShowSkipDialog}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-warning" />
                  Skip {STAGE_NAMES[activeStageIndex]}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Are you sure you want to skip this stage? It will be marked as completed without re-running.
                  Any previous results will remain unchanged. This action is recorded in the audit log.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleSkipConfirm}>Yes, Skip Stage</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
      <StageComponent />
    </div>
  );
};

export default ProjectView;
