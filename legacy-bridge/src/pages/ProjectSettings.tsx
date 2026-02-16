import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { STAGE_NAMES, ProjectRole, ROLE_LABELS, STAGE_APPROVER } from '@/types/project';
import { Plus, X, Users, ShieldCheck, MessageSquareText, History, Clock, Bot } from 'lucide-react';
import LLMProviderSettings from '@/components/settings/LLMProviderSettings';
import { Textarea } from '@/components/ui/textarea';
import { PROMPT_TEMPLATES } from '@/data/promptTemplates';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { toast } from '@/hooks/use-toast';
import { listLLMProviders } from '@/lib/localPersistence';
import { useNotificationStore } from '@/store/useNotificationStore';

const TASK_MAP: Record<string, string[]> = {
  'Setup': ['Clone Repository', 'Validate Codebase'],
  'Intent Extraction': ['Generate Requirements', 'Validate Requirements'],
  'Behavior Lock-in': ['Generate BDD Files', 'Validate BDD Files', 'Execute BDD Tests'],
  'Business Capability Map': ['Generate Map', 'Validate Map'],
  'Modernization Approach': ['Generate Approach', 'Generate Architecture Diagram', 'Generate Infra Diagram', 'Generate Deploy Diagram'],
  'CoCreate': ['Generate Code', 'Validate Code', 'Generate Traceability'],
  'Parallel Run': ['Execute Tests', 'Compare Results', 'AI Assessment'],
};

const ProjectSettings: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { projects, updateSettings, setTaskConfig, addMember, removeMember, updateStagePrompt, applyTemplate, getPromptHistory } = useProjectStore();
  const { addNotification } = useNotificationStore();
  const project = projects.find((p) => p.id === id);

  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<ProjectRole>('developer');

  if (!project) { navigate('/'); return null; }

  const handleAddMember = () => {
    if (!memberName.trim() || !memberEmail.trim()) return;
    const normalizedName = memberName.trim();
    const normalizedEmail = memberEmail.trim().toLowerCase();
    addMember(project.id, { name: normalizedName, email: normalizedEmail, role: memberRole });
    addNotification({
      type: 'member_added',
      title: `${normalizedName} added to project`,
      message: `Added as ${ROLE_LABELS[memberRole]} to "${project.name}"`,
      projectId: project.id,
      projectName: project.name,
    });
    setMemberName('');
    setMemberEmail('');
    setMemberRole('developer');
  };

  const providerModelOptions = listLLMProviders(project.id).flatMap((provider) =>
    provider.available_models.map((modelName) => ({
      value: `${provider.id}::${modelName}`,
      modelName,
      providerName: provider.name,
    })),
  );
  const providerModelValues = new Set(providerModelOptions.map((option) => option.value));
  const selectedPrimaryModel = providerModelValues.has(project.settings.primaryAiModel)
    ? project.settings.primaryAiModel
    : '';
  const selectedValidationModel = providerModelValues.has(project.settings.validationAiModel)
    ? project.settings.validationAiModel
    : '';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h2 className="text-lg font-semibold">Project Settings</h2>

      {/* Execution & Validation LLM */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Bot className="h-4 w-4" /> Execution & Validation LLM
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label className="text-xs">Primary (Execution) Model</Label>
              <Select
                value={selectedPrimaryModel}
                disabled={providerModelOptions.length === 0}
                onValueChange={(v) => {
                  if (v === selectedValidationModel) {
                    const nextValidationModel =
                      (selectedPrimaryModel && selectedPrimaryModel !== v
                        ? selectedPrimaryModel
                        : providerModelOptions.find((option) => option.value !== v)?.value) || '';
                    if (!nextValidationModel) {
                      toast({
                        title: 'Need one more model',
                        description:
                          'Add at least two models so execution and validation can stay different.',
                        variant: 'destructive',
                      });
                      return;
                    }
                    updateSettings(project.id, { primaryAiModel: v, validationAiModel: nextValidationModel });
                    toast({
                      title: 'Models updated',
                      description: 'Validation model was auto-adjusted to remain different.',
                    });
                    return;
                  }
                  updateSettings(project.id, { primaryAiModel: v });
                }}
              >
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select execution model" /></SelectTrigger>
                <SelectContent>
                  {providerModelOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[9px] px-1">{option.providerName}</Badge>
                        {option.modelName}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Validation Model</Label>
              <Select
                value={selectedValidationModel}
                disabled={providerModelOptions.length === 0}
                onValueChange={(v) => {
                  if (v === selectedPrimaryModel) {
                    const nextPrimaryModel =
                      (selectedValidationModel && selectedValidationModel !== v
                        ? selectedValidationModel
                        : providerModelOptions.find((option) => option.value !== v)?.value) || '';
                    if (!nextPrimaryModel) {
                      toast({
                        title: 'Need one more model',
                        description:
                          'Add at least two models so execution and validation can stay different.',
                        variant: 'destructive',
                      });
                      return;
                    }
                    updateSettings(project.id, { validationAiModel: v, primaryAiModel: nextPrimaryModel });
                    toast({
                      title: 'Models updated',
                      description: 'Execution model was auto-adjusted to remain different.',
                    });
                    return;
                  }
                  updateSettings(project.id, { validationAiModel: v });
                }}
              >
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select validation model" /></SelectTrigger>
                <SelectContent>
                  {providerModelOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[9px] px-1">{option.providerName}</Badge>
                        {option.modelName}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Primary (execution) and validation must use different models.
          </p>
          {providerModelOptions.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No provider models available. Add an LLM provider in the section below first.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Team Members */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Users className="h-4 w-4" /> Team Members & Roles</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Assign roles to control stage approvals. <strong>SME</strong> approves documentation stages, <strong>Architect</strong> approves design/code stages. If not approved within 3 hours, stages auto-approve.
          </p>

          {/* Approval Matrix */}
          <div className="rounded border p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4" /> Approval Matrix</div>
            <div className="grid grid-cols-2 gap-1 text-xs">
              {STAGE_NAMES.map((name, i) => (
                <div key={i} className="flex items-center justify-between p-1.5 rounded bg-muted/50">
                  <span>{name}</span>
                  <Badge variant="outline" className="text-[10px]">{ROLE_LABELS[STAGE_APPROVER[i]]}</Badge>
                </div>
              ))}
            </div>
          </div>

          {/* Add member form */}
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-4">
              <Label className="text-xs">Name</Label>
              <Input value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Jane Smith" className="mt-1" />
            </div>
            <div className="col-span-4">
              <Label className="text-xs">Email</Label>
              <Input value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="jane@company.com" className="mt-1" />
            </div>
            <div className="col-span-3">
              <Label className="text-xs">Role</Label>
              <Select value={memberRole} onValueChange={(v) => setMemberRole(v as ProjectRole)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="sme">SME</SelectItem>
                  <SelectItem value="developer">Developer</SelectItem>
                  <SelectItem value="architect">Architect</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-1">
              <Button size="sm" onClick={handleAddMember} disabled={!memberName.trim() || !memberEmail.trim()}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {project.members.length > 0 ? (
            <div className="space-y-1">
              {project.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2 rounded bg-muted/50 text-sm">
                  <div className="flex items-center gap-2">
                    <Users className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{m.name}</span>
                    <span className="text-muted-foreground text-xs">({m.email})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                    <button onClick={() => removeMember(project.id, m.id)}>
                      <X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic">No members added yet.</p>
          )}
        </CardContent>
      </Card>

      {/* LLM Provider Configuration (Local storage) */}
      <LLMProviderSettings projectId={project.id} />

      {/* BDD Framework */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">BDD Framework</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label className="text-xs">Framework</Label>
              <Select value={project.settings.bddFramework} onValueChange={(v) => updateSettings(project.id, { bddFramework: v })}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cucumber">Cucumber</SelectItem>
                  <SelectItem value="behave">Behave</SelectItem>
                  <SelectItem value="specflow">SpecFlow</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Test Timeout (seconds)</Label>
              <Input
                type="number"
                value={project.settings.testTimeout}
                onChange={(e) => updateSettings(project.id, { testTimeout: Number(e.target.value) })}
                className="mt-1"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Validation Threshold */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Validation Threshold</CardTitle></CardHeader>
        <CardContent>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <Label>Confidence Score Threshold</Label>
              <span className="font-medium">{project.settings.confidenceThreshold}%</span>
            </div>
            <Slider
              value={[project.settings.confidenceThreshold]}
              onValueChange={([v]) => updateSettings(project.id, { confidenceThreshold: v })}
              min={50}
              max={100}
              step={5}
            />
          </div>
        </CardContent>
      </Card>

      {/* Stage Prompts */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <MessageSquareText className="h-4 w-4" /> Stage Prompts
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Select a template or provide custom prompts. If left empty, the default behavior is used.
          </p>

          {/* Template Presets */}
          <div className="space-y-2">
            <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Apply Template</Label>
            <div className="grid grid-cols-2 gap-2">
              {PROMPT_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className={`p-3 rounded-md border cursor-pointer transition-colors hover:border-primary/50 ${
                    project.appliedTemplate === tpl.id ? 'border-primary bg-primary/5' : ''
                  }`}
                  onClick={() => applyTemplate(project.id, tpl.id, tpl.prompts)}
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">{tpl.category}</Badge>
                    <span className="text-sm font-medium">{tpl.name}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{tpl.description}</p>
                </div>
              ))}
            </div>
          </div>

          {STAGE_NAMES.map((stageName, i) => {
            const history = getPromptHistory(project.id, i);
            return (
              <div key={i} className="space-y-1">
                <Label className="text-xs font-medium">{stageName}</Label>
                <Textarea
                  value={project.stagePrompts?.[i] || ''}
                  onChange={(e) => updateStagePrompt(project.id, i, e.target.value)}
                  placeholder={`Default prompt for ${stageName}...`}
                  className="mt-1 text-sm"
                  rows={2}
                />
                {history.length > 0 && (
                  <Collapsible>
                    <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
                      <History className="h-3 w-3" />
                      {history.length} change{history.length !== 1 ? 's' : ''}
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="mt-1 space-y-1 max-h-32 overflow-auto border rounded p-2 bg-muted/30">
                        {[...history].reverse().map((entry, idx) => (
                          <div key={idx} className="text-xs border-b last:border-0 pb-1 last:pb-0">
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              <span>{new Date(entry.timestamp).toLocaleString()}</span>
                              <span>by {entry.changedBy}</span>
                            </div>
                            <p className="text-foreground mt-0.5 line-clamp-2">{entry.prompt || '(cleared)'}</p>
                          </div>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Task Configuration */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Task Configuration</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {STAGE_NAMES.map((stageName) => (
            <div key={stageName}>
              <h4 className="text-sm font-medium mb-2">{stageName}</h4>
              <div className="space-y-2 ml-2">
                {TASK_MAP[stageName]?.map((task) => {
                  const key = `${stageName}:${task}`;
                  const enabled = project.taskConfig[key] !== false;
                  return (
                    <div key={key} className="flex items-center justify-between">
                      <span className="text-sm">{task}</span>
                      <Switch
                        checked={enabled}
                        onCheckedChange={(v) => setTaskConfig(project.id, key, v)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

export default ProjectSettings;
