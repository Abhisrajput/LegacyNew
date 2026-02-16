import React, { useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { Sparkles, Loader2, FileText, Network, Server, Rocket, AlertTriangle } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { ValidationResults } from '@/components/shared/ValidationResults';

import { useStageNotifications } from '@/hooks/useStageNotifications';
import { MermaidDiagram } from '@/components/shared/MermaidDiagram';
import { flattenFiles } from '@/data/mockFiles';
import { Badge } from '@/components/ui/badge';
import { buildProjectContext, extractJsonObject, generateValidationResult, runAIText } from '@/lib/stageAI';
import { toast } from '@/hooks/use-toast';
import type { Project } from '@/types/project';

function fallbackApproachDoc(project: Project): string {
  const source = project.codebaseSource
    ? `${project.codebaseSource.type}: ${project.codebaseSource.path}`
    : 'not provided';
  return [
    `# Modernization Approach: ${project.name}`,
    '',
    '## Target Outcomes',
    '- Improve maintainability and deployment reliability.',
    '- Preserve current business behavior during migration.',
    '- Enable incremental modernization with measurable confidence gates.',
    '',
    '## Current Context',
    `- Legacy source: ${source}`,
    `- Project description: ${project.description || 'N/A'}`,
    '',
    '## Proposed Target Architecture',
    '- Domain-oriented modular services with clear API boundaries.',
    '- Externalized configuration and centralized observability.',
    '- Automated tests and CI/CD quality gates per stage.',
    '',
    '## Migration Waves',
    '1. Baseline and behavior lock-in (tests, risk controls).',
    '2. Introduce target modules and adapters in parallel.',
    '3. Cut over bounded capabilities incrementally with rollback checkpoints.',
    '',
    '## Risk & Rollback',
    '- Keep legacy and modernized paths runnable in parallel until confidence threshold is met.',
    '- Use canary traffic and staged rollouts for production cutover.',
    '- Maintain rollback scripts and data compatibility checks.',
    '',
    '## Success Criteria',
    '- Validation confidence >= project threshold.',
    '- No critical behavior regressions in parallel run.',
    '- Deployment and runtime SLOs meet agreed targets.',
  ].join('\n');
}

const FALLBACK_ARCHITECTURE_MERMAID = [
  'flowchart LR',
  '  Legacy[Legacy Monolith] --> Adapter[Compatibility Adapter]',
  '  Adapter --> DomainSvc[Modern Domain Services]',
  '  DomainSvc --> Data[(Managed Database)]',
  '  DomainSvc --> Events[(Event Bus)]',
  '  Events --> Observability[Observability Stack]',
].join('\n');

const FALLBACK_INFRA_MERMAID = [
  'flowchart TB',
  '  Dev[Dev Environment] --> CI[CI Pipeline]',
  '  CI --> Registry[Artifact Registry]',
  '  Registry --> K8s[Kubernetes Cluster]',
  '  K8s --> DB[(PostgreSQL)]',
  '  K8s --> Cache[(Redis)]',
  '  K8s --> Monitor[Monitoring & Logs]',
].join('\n');

const FALLBACK_DEPLOY_MERMAID = [
  'flowchart LR',
  '  Build[Build] --> Test[Test & Validation]',
  '  Test --> Canary[Canary Deploy]',
  '  Canary --> Verify[Behavior Verification]',
  '  Verify --> Promote[Promote to Production]',
  '  Verify --> Rollback[Rollback]',
].join('\n');

function parseApproachPayload(raw: string): {
  approachDoc: string;
  architectureMermaid: string;
  infraMermaid: string;
  deployMermaid: string;
} {
  const jsonText = extractJsonObject(raw);
  if (!jsonText) {
    return {
      approachDoc: raw.trim(),
      architectureMermaid: '',
      infraMermaid: '',
      deployMermaid: '',
    };
  }

  try {
    const parsed = JSON.parse(jsonText) as {
      approachDoc?: string;
      architectureMermaid?: string;
      infraMermaid?: string;
      deployMermaid?: string;
    };
    return {
      approachDoc: (parsed.approachDoc || raw).trim(),
      architectureMermaid: (parsed.architectureMermaid || '').trim(),
      infraMermaid: (parsed.infraMermaid || '').trim(),
      deployMermaid: (parsed.deployMermaid || '').trim(),
    };
  } catch {
    return {
      approachDoc: raw.trim(),
      architectureMermaid: '',
      infraMermaid: '',
      deployMermaid: '',
    };
  }
}

export const ModernizationApproachStage: React.FC = () => {
  const { activeProjectId, setStageStatus, setStageProgress, setValidationResult, setStageDraft, clearStageDraft, approveStage, getActiveProject, rerunStage, skipStage, logStageFailure } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[4];
  const stageDraft = (stage?.draftData || {}) as {
    approachDoc?: string;
    architectureMermaid?: string;
    infraMermaid?: string;
    deployMermaid?: string;
  };
  const { notifyStageStarted, notifyStageCompleted, notifyStageFailed } = useStageNotifications();

  const [phase, setPhase] = useState<'idle' | 'generating' | 'done'>(
    stage?.approved ||
      !!stageDraft.approachDoc ||
      !!stageDraft.architectureMermaid ||
      !!stageDraft.infraMermaid ||
      !!stageDraft.deployMermaid
      ? 'done'
      : 'idle'
  );
  const [progress, setProgress] = useState(0);
  const [currentArtifact, setCurrentArtifact] = useState(0);
  const [approachDoc, setApproachDoc] = useState(stageDraft.approachDoc || '');
  const [architectureMermaid, setArchitectureMermaid] = useState(stageDraft.architectureMermaid || '');
  const [infraMermaid, setInfraMermaid] = useState(stageDraft.infraMermaid || '');
  const [deployMermaid, setDeployMermaid] = useState(stageDraft.deployMermaid || '');
  const targetConfidence = project?.settings.confidenceThreshold ?? 75;
  const latestConfidence = stage?.validationResult?.confidenceScore ?? 0;
  const confidenceMet = latestConfidence >= targetConfidence;

  const artifacts = [
    { name: 'Approach Document', icon: FileText },
    { name: 'Architecture Diagram', icon: Network },
    { name: 'Infrastructure Diagram', icon: Server },
    { name: 'Deployment Diagram', icon: Rocket },
  ];

  const handleGenerate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('generating');
    setStageStatus(activeProjectId, 4, 'in-progress');
    setCurrentArtifact(0);
    setProgress(5);
    setApproachDoc('');
    setArchitectureMermaid('');
    setInfraMermaid('');
    setDeployMermaid('');
    setStageDraft(activeProjectId, 4, {
      approachDoc: '',
      architectureMermaid: '',
      infraMermaid: '',
      deployMermaid: '',
    });

    try {
      const prompt = [
        'You are performing Stage 4: Modernization Approach.',
        'Return STRICT JSON object only with keys:',
        '{"approachDoc":"markdown string","architectureMermaid":"mermaid graph string","infraMermaid":"mermaid graph string","deployMermaid":"mermaid graph string"}',
        'Mermaid diagrams must be valid and concise.',
        '',
        buildProjectContext(project, 4),
      ].join('\n');

      const raw = await runAIText({
        project,
        stageIndex: 4,
        action: 'generate',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          const pct = Math.min(95, Math.max(5, Math.floor(text.length / 40)));
          setProgress(pct);
          setStageProgress(activeProjectId, 4, pct);
          setCurrentArtifact(Math.min(3, Math.floor(pct / 25)));
        },
      });

      let payload = parseApproachPayload(raw);

      if (!payload.approachDoc.trim()) {
        const retryPrompt = [
          'Stage 4 retry: Return a concise modernization approach in markdown only.',
          'Do not return JSON.',
          'Include sections: target architecture, migration waves, risks/rollback, success criteria.',
          '',
          buildProjectContext(project, 4),
        ].join('\n');

        const retryRaw = await runAIText({
          project,
          stageIndex: 4,
          action: 'generate',
          llmRole: 'primary',
          prompt: retryPrompt,
        });
        payload = parseApproachPayload(retryRaw);
      }

      let nextApproachDoc = payload.approachDoc;
      let nextArchitecture = payload.architectureMermaid;
      let nextInfra = payload.infraMermaid;
      let nextDeploy = payload.deployMermaid;

      if (!nextApproachDoc.trim()) {
        nextApproachDoc = fallbackApproachDoc(project);
        nextArchitecture = nextArchitecture || FALLBACK_ARCHITECTURE_MERMAID;
        nextInfra = nextInfra || FALLBACK_INFRA_MERMAID;
        nextDeploy = nextDeploy || FALLBACK_DEPLOY_MERMAID;
        toast({
          title: 'Used fallback modernization template',
          description: 'Model returned empty output. Generated a starter approach so you can continue.',
        });
      }

      setApproachDoc(nextApproachDoc);
      setArchitectureMermaid(nextArchitecture);
      setInfraMermaid(nextInfra);
      setDeployMermaid(nextDeploy);
      setStageDraft(activeProjectId, 4, {
        approachDoc: nextApproachDoc,
        architectureMermaid: nextArchitecture,
        infraMermaid: nextInfra,
        deployMermaid: nextDeploy,
      });

      const validationOutput = [
        'Approach Document:',
        nextApproachDoc,
        '',
        'Architecture Diagram:',
        nextArchitecture,
        '',
        'Infrastructure Diagram:',
        nextInfra,
        '',
        'Deployment Diagram:',
        nextDeploy,
      ]
        .filter(Boolean)
        .join('\n');

      const validation = await generateValidationResult({
        project,
        stageIndex: 4,
        stageOutput: validationOutput,
      });
      setValidationResult(activeProjectId, 4, validation);

      setCurrentArtifact(4);
      setProgress(100);
      setStageProgress(activeProjectId, 4, 100);
      setPhase('done');

      if (validation.confidenceScore < targetConfidence) {
        toast({
          title: 'Confidence threshold not met',
          description: `Modernization approach confidence ${validation.confidenceScore}% is below required ${targetConfidence}%. Regenerate/refine before approval.`,
          variant: 'destructive',
        });
      }
    } catch (error) {
      setPhase('idle');
      setProgress(0);
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 4, message);
      notifyStageFailed(4, message);
      toast({
        title: 'Modernization approach failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [activeProjectId, project, setStageStatus, setStageProgress, setValidationResult, setStageDraft, logStageFailure, notifyStageFailed, targetConfidence]);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold">Modernization Approach</h2>
        <p className="text-sm text-muted-foreground">Define the architecture and modernization strategy.</p>
      </div>
      <StagePromptBanner stageIndex={4} />

      {/* Validation gate: check modernizedFiles consistency before CoCreate */}
      {(() => {
        const files = project?.modernizedFiles || [];
        const flat = flattenFiles(files);
        const hasModernizedFiles = flat.length > 0;
        const hasEmptyContent = flat.some((f) => !f.content || f.content.length === 0);
        const hasEmptyPaths = flat.some((f) => !f.path || f.path.length === 0);
        const hasIssues = hasModernizedFiles && (hasEmptyContent || hasEmptyPaths);

        if (phase === 'done' && !hasModernizedFiles) {
          return (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="p-4 flex items-center gap-3">
                <Sparkles className="h-4 w-4 text-primary shrink-0" />
                <p className="text-sm text-muted-foreground">
                  Modernization approach is ready. CoCreate will generate modernized files in the next stage.
                </p>
              </CardContent>
            </Card>
          );
        }

        if (phase === 'done' && hasIssues) {
          return (
            <Card className="border-warning bg-warning/5">
              <CardContent className="p-4 flex items-center gap-3">
                <AlertTriangle className="h-5 w-5 text-warning shrink-0" />
                <div>
                  <p className="text-sm font-medium">File Consistency Check Failed</p>
                  <p className="text-xs text-muted-foreground">
                    {hasEmptyContent && 'Some files have empty content. '}
                    {hasEmptyPaths && 'Some files have missing paths. '}
                    Resolve these issues before proceeding to CoCreate.
                  </p>
                </div>
                <Badge variant="outline" className="text-warning border-warning/30 shrink-0">
                  Pre-CoCreate Gate
                </Badge>
              </CardContent>
            </Card>
          );
        }

        if (phase === 'done' && !hasIssues) {
          return (
            <Card className="border-success/30 bg-success/5">
              <CardContent className="p-4 flex items-center gap-3">
                <Sparkles className="h-4 w-4 text-success shrink-0" />
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-success">Ready for CoCreate</span> — {flat.length} files validated, all paths and content intact.
                </p>
              </CardContent>
            </Card>
          );
        }
        return null;
      })()}

      {phase === 'idle' && (
        <Button onClick={handleGenerate}><Sparkles className="h-4 w-4 mr-1" /> Generate Approach</Button>
      )}

      {phase === 'generating' && (
        <div className="space-y-3">
          <Progress value={progress} className="h-2" />
          <div className="space-y-1">
            {artifacts.map((a, i) => {
              const Icon = a.icon;
              return (
                <div key={i} className={`flex items-center gap-2 text-sm p-2 rounded ${
                  i < currentArtifact ? 'text-success' : i === currentArtifact ? 'text-primary' : 'text-muted-foreground'
                }`}>
                  {i === currentArtifact ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                  {a.name}
                  {i < currentArtifact && ' ✓'}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {phase === 'done' && (
        <>
          <Tabs defaultValue="approach">
            <TabsList>
              <TabsTrigger value="approach">Approach</TabsTrigger>
              <TabsTrigger value="architecture">Architecture</TabsTrigger>
              <TabsTrigger value="infrastructure">Infrastructure</TabsTrigger>
              <TabsTrigger value="deployment">Deployment</TabsTrigger>
            </TabsList>
            <TabsContent value="approach">
              <Card>
                <CardContent className="p-4">
                  <pre className="whitespace-pre-wrap text-sm">{approachDoc}</pre>
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="architecture">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Architecture Diagram</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {architectureMermaid ? (
                    <>
                      <MermaidDiagram chart={architectureMermaid} className="flex justify-center p-4 bg-muted/30 rounded-lg" />
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground transition-colors">View source</summary>
                        <pre className="terminal-font whitespace-pre-wrap bg-muted p-3 rounded mt-2">{architectureMermaid}</pre>
                      </details>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No architecture diagram generated.</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="infrastructure">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Infrastructure Diagram</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {infraMermaid ? (
                    <>
                      <MermaidDiagram chart={infraMermaid} className="flex justify-center p-4 bg-muted/30 rounded-lg" />
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground transition-colors">View source</summary>
                        <pre className="terminal-font whitespace-pre-wrap bg-muted p-3 rounded mt-2">{infraMermaid}</pre>
                      </details>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No infrastructure diagram generated.</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="deployment">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Deployment Diagram</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {deployMermaid ? (
                    <>
                      <MermaidDiagram chart={deployMermaid} className="flex justify-center p-4 bg-muted/30 rounded-lg" />
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground transition-colors">View source</summary>
                        <pre className="terminal-font whitespace-pre-wrap bg-muted p-3 rounded mt-2">{deployMermaid}</pre>
                      </details>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No deployment diagram generated.</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          <ApprovalGate
            approved={stage?.approved ?? false}
            history={stage?.approvalHistory ?? []}
            onApprove={(comment) => activeProjectId && approveStage(activeProjectId, 4, 'approved', undefined, false, comment)}
            onReject={(comment) => { if (activeProjectId) { approveStage(activeProjectId, 4, 'rejected', undefined, false, comment); clearStageDraft(activeProjectId, 4); setPhase('idle'); } }}
            stageIndex={4}
            onRerun={() => { if (activeProjectId) { clearStageDraft(activeProjectId, 4); rerunStage(activeProjectId, 4); setPhase('idle'); } }}
            onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 4); }}
          />

          {stage?.validationResult && <ValidationResults result={stage.validationResult} />}

          {!confidenceMet && (
            <Card className="border-warning/40 bg-warning/10">
              <CardContent className="p-4 text-sm text-warning-foreground">
                Confidence is {latestConfidence}% and required minimum is {targetConfidence}%. Approval is blocked until threshold is met.
              </CardContent>
            </Card>
          )}

          {!confidenceMet && (
            <Button variant="outline" onClick={handleGenerate}>
              <Sparkles className="h-4 w-4 mr-1" /> Regenerate for Higher Confidence
            </Button>
          )}
        </>
      )}
    </div>
  );
};
