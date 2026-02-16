import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { ApprovalEntry, ROLE_LABELS, STAGE_APPROVER, ApproverRole } from '@/types/project';
import { CheckCircle2, XCircle, Clock, ShieldCheck, AlertTriangle, Timer, RotateCcw, MessageSquare } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useProjectStore } from '@/store/useProjectStore';

interface ApprovalGateProps {
  approved: boolean;
  history: ApprovalEntry[];
  onApprove: (comment: string) => void;
  onReject: (comment: string) => void;
  disabled?: boolean;
  stageIndex?: number;
  pendingApprovalSince?: string;
  onAutoApprove?: () => void;
  onRerun?: () => void;
  onSkip?: () => void;
}

const AUTO_APPROVE_MS = 3 * 60 * 60 * 1000; // 3 hours

export const ApprovalGate: React.FC<ApprovalGateProps> = ({
  approved,
  history,
  onApprove,
  onReject,
  disabled,
  stageIndex,
  pendingApprovalSince,
  onAutoApprove,
  onRerun,
  onSkip,
}) => {
  const [timeLeft, setTimeLeft] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [showCommentError, setShowCommentError] = useState(false);
  const approverRole = stageIndex !== undefined ? STAGE_APPROVER[stageIndex] : undefined;
  const wasPreviouslyApproved = history.some((entry) => entry.action === 'approved');
  const showSkipStageButton = !approved && !!onSkip && wasPreviouslyApproved;
  const { getActiveProject } = useProjectStore();
  const project = getActiveProject();
  const confidenceThreshold = project?.settings.confidenceThreshold ?? 75;
  const stageConfidence =
    stageIndex !== undefined ? project?.stages?.[stageIndex]?.validationResult?.confidenceScore : undefined;
  const hasConfidenceValidation = typeof stageConfidence === 'number';
  const belowConfidenceThreshold =
    hasConfidenceValidation && stageConfidence < confidenceThreshold;
  const showRegenerateButton = !approved && !!onRerun && belowConfidenceThreshold;

  useEffect(() => {
    if (!pendingApprovalSince || approved) return;

    const interval = setInterval(() => {
      const elapsed = Date.now() - new Date(pendingApprovalSince).getTime();
      const remaining = AUTO_APPROVE_MS - elapsed;

      if (remaining <= 0) {
        clearInterval(interval);
        setTimeLeft(null);
        if (belowConfidenceThreshold) {
          toast({
            title: 'Auto-approve blocked',
            description: `Stage confidence is ${stageConfidence}%, below required ${confidenceThreshold}%.`,
            variant: 'destructive',
          });
          return;
        }
        toast({
          title: 'Auto-Approved',
          description: `Stage auto-approved after 3 hours without action. Urgent emails were sent to stakeholders.`,
        });
        onAutoApprove?.();
        return;
      }

      const hours = Math.floor(remaining / 3600000);
      const mins = Math.floor((remaining % 3600000) / 60000);
      setTimeLeft(`${hours}h ${mins}m`);
    }, 10000);

    const elapsed = Date.now() - new Date(pendingApprovalSince).getTime();
    const remaining = AUTO_APPROVE_MS - elapsed;
    if (remaining <= 0) {
      if (!belowConfidenceThreshold) {
        onAutoApprove?.();
      }
    } else {
      const hours = Math.floor(remaining / 3600000);
      const mins = Math.floor((remaining % 3600000) / 60000);
      setTimeLeft(`${hours}h ${mins}m`);
    }

    return () => clearInterval(interval);
  }, [pendingApprovalSince, approved, onAutoApprove, belowConfidenceThreshold, stageConfidence, confidenceThreshold]);

  const handleApprove = () => {
    if (belowConfidenceThreshold) {
      toast({
        title: 'Confidence threshold not met',
        description: `Stage confidence is ${stageConfidence}%. Required minimum is ${confidenceThreshold}% in Project Settings.`,
        variant: 'destructive',
      });
      return;
    }
    if (!comment.trim()) {
      setShowCommentError(true);
      return;
    }
    setShowCommentError(false);
    onApprove(comment.trim());
    setComment('');
  };

  const handleReject = () => {
    if (!comment.trim()) {
      setShowCommentError(true);
      return;
    }
    setShowCommentError(false);
    onReject(comment.trim());
    setComment('');
  };

  return (
    <Card className="border-dashed">
      <CardContent className="p-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="h-5 w-5 text-muted-foreground" />
            <span className="text-sm font-medium">Approval Gate</span>
            {approverRole && (
              <Badge variant="outline" className="text-xs">
                Requires: {ROLE_LABELS[approverRole]}
              </Badge>
            )}
            {approved && (
              <span className="flex items-center gap-1 text-xs text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> Approved
              </span>
            )}
          </div>
          {approved && (
            <div className="flex items-center gap-2">
              {onRerun && (
                <Button size="sm" variant="outline" onClick={onRerun}>
                  <RotateCcw className="h-4 w-4 mr-1" /> Re-run with New Prompt
                </Button>
              )}
            </div>
          )}
          {showSkipStageButton && (
            <Button size="sm" variant="ghost" onClick={onSkip} className="text-muted-foreground">
              Skip Stage →
            </Button>
          )}
        </div>

        {!approved && (
          <div className="mt-3 space-y-2">
            <div>
              <Textarea
                placeholder="Add a comment (required)..."
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  if (e.target.value.trim()) setShowCommentError(false);
                }}
                className={`text-sm min-h-[60px] ${showCommentError ? 'border-destructive' : ''}`}
              />
              {showCommentError && (
                <p className="text-xs text-destructive mt-1">A comment is required before approving or rejecting.</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              {timeLeft && (
                <span className="flex items-center gap-1 text-xs text-warning mr-auto">
                  <Timer className="h-3.5 w-3.5" /> Auto-approve in {timeLeft}
                </span>
              )}
              {showRegenerateButton && (
                <Button size="sm" variant="outline" onClick={onRerun} disabled={disabled}>
                  <RotateCcw className="h-4 w-4 mr-1" /> Regenerate
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={handleReject} disabled={disabled}>
                <XCircle className="h-4 w-4 mr-1" /> Reject
              </Button>
              <Button size="sm" onClick={handleApprove} disabled={disabled || belowConfidenceThreshold}>
                <CheckCircle2 className="h-4 w-4 mr-1" /> Approve
              </Button>
            </div>

            {hasConfidenceValidation && (
              <div
                className={`rounded border px-2 py-1 text-xs ${
                  belowConfidenceThreshold
                    ? 'border-warning/40 bg-warning/10 text-warning-foreground'
                    : 'border-success/30 bg-success/10 text-success-foreground'
                }`}
              >
                Confidence Gate: {stageConfidence}% (required: {confidenceThreshold}%)
              </div>
            )}
          </div>
        )}

        {pendingApprovalSince && !approved && (
          <div className="mt-2 flex items-center gap-2 text-xs text-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Urgent email sent to stakeholders. Auto-approves if no action within 3 hours.</span>
          </div>
        )}

        {history.length > 0 && (
          <div className="mt-3 border-t pt-3 space-y-2">
            <span className="text-xs font-medium text-muted-foreground">Approval History</span>
            {history.map((entry, i) => (
              <div key={i} className="border rounded-md p-2 space-y-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                  <Clock className="h-3 w-3" />
                  <span>{new Date(entry.timestamp).toLocaleString()}</span>
                  <span>—</span>
                  <span
                    className={
                      entry.action === 'approved'
                        ? 'text-success'
                        : entry.action === 'rerun'
                          ? 'text-warning'
                          : entry.action === 'prompt_edited'
                            ? 'text-primary'
                            : entry.action === 'skipped'
                              ? 'text-muted-foreground'
                              : 'text-destructive'
                    }
                  >
                    {entry.action === 'approved'
                      ? 'Approved'
                      : entry.action === 'rejected'
                        ? 'Rejected'
                        : entry.action === 'failed'
                          ? 'Failed'
                          : entry.action === 'rerun'
                            ? 'Re-run'
                            : entry.action === 'skipped'
                              ? 'Skipped'
                              : entry.action === 'prompt_edited'
                                ? 'Prompt Edited'
                                : entry.action}
                  </span>
                  <span>by {entry.user}</span>
                  {entry.role && <Badge variant="outline" className="text-[10px]">{ROLE_LABELS[entry.role]}</Badge>}
                  {entry.autoApproved && <Badge variant="secondary" className="text-[10px]">Auto</Badge>}
                </div>
                {entry.comment && (
                  <div className="flex items-start gap-1.5 text-xs text-muted-foreground pl-5">
                    <MessageSquare className="h-3 w-3 mt-0.5 shrink-0" />
                    <span className="italic">"{entry.comment}"</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
