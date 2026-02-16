import React from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, XCircle, Clock, ShieldCheck, RotateCcw, SkipForward, Edit3, AlertTriangle } from 'lucide-react';
import { STAGE_NAMES, ROLE_LABELS } from '@/types/project';

const AuditLog: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { projects, setActiveProject } = useProjectStore();
  const project = projects.find((p) => p.id === id);

  React.useEffect(() => {
    if (id) setActiveProject(id);
  }, [id]);

  if (!project) {
    navigate('/');
    return null;
  }

  // Collect all approval entries across stages with stage info
  const allEntries = project.stages.flatMap((stage, i) =>
    stage.approvalHistory.map((entry) => ({
      ...entry,
      stageName: STAGE_NAMES[i],
      stageIndex: i,
    }))
  );

  // Sort by timestamp descending (most recent first)
  const sorted = [...allEntries].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-lg font-semibold">Audit Log</h2>
        <p className="text-sm text-muted-foreground">
          Complete approval and rejection history for {project.name}.
        </p>
      </div>

      {sorted.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <ShieldCheck className="h-8 w-8 mb-3 opacity-40" />
            <p className="text-sm">No approval actions recorded yet.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              {sorted.length} action{sorted.length !== 1 ? 's' : ''} recorded
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-0 divide-y">
            {sorted.map((entry, i) => (
              <div key={i} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                {entry.action === 'approved' ? (
                  <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                ) : entry.action === 'rejected' ? (
                  <XCircle className="h-5 w-5 text-destructive shrink-0" />
                ) : entry.action === 'rerun' ? (
                  <RotateCcw className="h-5 w-5 text-warning shrink-0" />
                ) : entry.action === 'skipped' ? (
                  <SkipForward className="h-5 w-5 text-muted-foreground shrink-0" />
                ) : entry.action === 'prompt_edited' ? (
                  <Edit3 className="h-5 w-5 text-primary shrink-0" />
                ) : entry.action === 'failed' ? (
                  <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
                ) : (
                  <ShieldCheck className="h-5 w-5 text-muted-foreground shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-xs font-normal">
                      {entry.stageName}
                    </Badge>
                    <span
                      className={`text-sm font-medium ${
                        entry.action === 'approved' ? 'text-success' 
                        : entry.action === 'rejected' ? 'text-destructive'
                        : entry.action === 'rerun' ? 'text-warning'
                        : entry.action === 'prompt_edited' ? 'text-primary'
                        : entry.action === 'failed' ? 'text-destructive'
                        : 'text-muted-foreground'
                      }`}
                    >
                      {entry.action === 'approved' ? 'Approved' 
                        : entry.action === 'rejected' ? 'Rejected'
                        : entry.action === 'rerun' ? 'Re-run'
                        : entry.action === 'skipped' ? 'Skipped'
                        : entry.action === 'prompt_edited' ? 'Prompt Edited'
                        : entry.action === 'failed' ? 'Failed'
                        : entry.action}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 text-xs text-muted-foreground flex-wrap">
                    <Clock className="h-3 w-3" />
                    <span>{new Date(entry.timestamp).toLocaleString()}</span>
                    <span>—</span>
                    <span>by {entry.user}</span>
                    {entry.role && (
                      <Badge variant="secondary" className="text-[10px]">{ROLE_LABELS[entry.role]}</Badge>
                    )}
                    {entry.autoApproved && (
                      <Badge variant="outline" className="text-[10px] text-warning">Auto-Approved</Badge>
                    )}
                  </div>
                  {entry.comment?.trim() && (
                    <div
                      className={`mt-2 rounded border p-2 text-xs whitespace-pre-wrap break-words ${
                        entry.action === 'failed'
                          ? 'border-destructive/30 bg-destructive/5 text-destructive'
                          : 'border-border bg-muted/30 text-muted-foreground'
                      }`}
                    >
                      <span className="font-medium mr-1">
                        {entry.action === 'failed' ? 'Failure Log:' : 'Comment:'}
                      </span>
                      <span className="terminal-font">{entry.comment}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default AuditLog;
