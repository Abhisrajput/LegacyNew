import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, FolderGit2, Clock, CheckCircle2, Code2, FileText, TrendingDown, Cpu, Users, X, FolderTree, Trash2 } from 'lucide-react';
import { STAGE_NAMES, ProjectRole, ROLE_LABELS, DEFAULT_FOLDER_STRUCTURE, FolderNode, DEFAULT_STAGE_PROMPTS } from '@/types/project';
import { PROMPT_TEMPLATES, TEMPLATE_CATEGORIES } from '@/data/promptTemplates';
import { FileTree } from '@/components/shared/FileTree';
import { toast } from 'sonner';

const Dashboard: React.FC = () => {
  const { projects, createProject, deleteProject, setActiveProject, addMember, updateStagePrompts } = useProjectStore();
  const { user, isAdmin } = useAuthStore();
  const { addNotification } = useNotificationStore();
  const navigate = useNavigate();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [projectListOpen, setProjectListOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [projectPendingDelete, setProjectPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  // Member form
  const [members, setMembers] = useState<{ name: string; email: string; role: ProjectRole }[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<ProjectRole>('developer');
  const [stagePrompts, setStagePrompts] = useState<Record<number, string>>({ ...DEFAULT_STAGE_PROMPTS });

  const handleAddMember = () => {
    if (!memberName.trim() || !memberEmail.trim()) return;
    setMembers((prev) => [...prev, { name: memberName.trim(), email: memberEmail.trim(), role: memberRole }]);
    setMemberName('');
    setMemberEmail('');
    setMemberRole('developer');
  };

  const handleCreate = () => {
    if (!name.trim()) return;
    const projectName = name.trim();
    const id = createProject(projectName, description.trim());
    members.forEach((m) => {
      addMember(id, m);
      addNotification({
        type: 'member_added',
        title: `${m.name} added to project`,
        message: `Added as ${ROLE_LABELS[m.role]} to "${projectName}"`,
        projectId: id,
        projectName,
      });
    });
    // Save any custom stage prompts
    const nonEmpty = Object.fromEntries(Object.entries(stagePrompts).filter(([, v]) => v.trim()));
    if (Object.keys(nonEmpty).length > 0) {
      updateStagePrompts(id, stagePrompts);
    }
    setName('');
    setDescription('');
    setMembers([]);
    setStagePrompts({ ...DEFAULT_STAGE_PROMPTS });
    setDialogOpen(false);
    setActiveProject(id);
    navigate(`/project/${id}`);
  };

  const getOverallProgress = (stages: { status: string; approved: boolean; progress: number }[]) => {
    // Exclude the last stage (Continuous Modernization) from progress calculation
    const trackableStages = stages.slice(0, 7);
    const completedCount = trackableStages.filter(s => s.status === 'completed' && s.approved).length;
    const inProgressCount = trackableStages.filter(s => s.status === 'in-progress').length;
    const total = trackableStages.length;
    if (total === 0) return 0;
    return Math.round(((completedCount + inProgressCount * 0.5) / total) * 100);
  };

  const formatNumber = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

  const openDeleteProjectDialog = (projectId: string, projectName: string) => {
    setProjectPendingDelete({ id: projectId, name: projectName });
    setDeleteConfirmName('');
    setDeleteDialogOpen(true);
  };

  const handleDeleteProject = () => {
    if (!projectPendingDelete) return;
    if (deleteConfirmName.trim() !== projectPendingDelete.name) {
      toast.error('Project name mismatch', {
        description: `Type "${projectPendingDelete.name}" exactly to confirm deletion.`,
      });
      return;
    }

    deleteProject(projectPendingDelete.id);
    toast.success('Project deleted', {
      description: `"${projectPendingDelete.name}" and related artifacts were removed.`,
    });
    setDeleteDialogOpen(false);
    setProjectPendingDelete(null);
    setDeleteConfirmName('');
  };

  // Filter projects for non-admin users
  const sortedProjects = [...projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  const visibleProjects = isAdmin()
    ? sortedProjects
    : sortedProjects.filter((p) =>
        (Array.isArray(p.members) ? p.members : []).some(
          (m) => (m.email || '').toLowerCase() === (user?.email || '').toLowerCase(),
        ),
      );
  const metricsProjects = isAdmin() ? sortedProjects : visibleProjects;
  const metrics = {
    totalProjects: metricsProjects.length,
    totalFiles: metricsProjects.reduce((sum, project) => sum + project.metrics.filesProcessed, 0),
    totalLines: metricsProjects.reduce((sum, project) => sum + project.metrics.linesAnalyzed, 0),
    totalTokens: metricsProjects.reduce((sum, project) => sum + project.metrics.tokensUsed, 0),
    avgReduction: (() => {
      const migrated = metricsProjects.filter((project) => project.metrics.linesAfterMigration > 0 && project.metrics.linesAnalyzed > 0);
      if (migrated.length === 0) return 0;
      return Math.round(
        migrated.reduce(
          (sum, project) => sum + ((1 - project.metrics.linesAfterMigration / project.metrics.linesAnalyzed) * 100),
          0,
        ) / migrated.length,
      );
    })(),
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Platform overview and project management</p>
        </div>
        {isAdmin() && (
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New Project
          </Button>
        )}
      </div>

      {/* Metrics Cards */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
        <Card
          className="cursor-pointer hover:shadow-md transition-shadow"
          onClick={() => setProjectListOpen(true)}
        >
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <FolderGit2 className="h-4 w-4" />
              <span className="text-xs font-medium">Projects</span>
            </div>
            <p className="text-2xl font-bold">{metrics.totalProjects}</p>
            <p className="text-xs text-muted-foreground mt-1">Click to view list</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <FileText className="h-4 w-4" />
              <span className="text-xs font-medium">Files Processed</span>
            </div>
            <p className="text-2xl font-bold">{formatNumber(metrics.totalFiles)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Code2 className="h-4 w-4" />
              <span className="text-xs font-medium">Lines Analyzed</span>
            </div>
            <p className="text-2xl font-bold">{formatNumber(metrics.totalLines)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <TrendingDown className="h-4 w-4" />
              <span className="text-xs font-medium">Code Reduction</span>
            </div>
            <p className="text-2xl font-bold">{metrics.avgReduction > 0 ? `${metrics.avgReduction}%` : '—'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Cpu className="h-4 w-4" />
              <span className="text-xs font-medium">Tokens Used</span>
            </div>
            <p className="text-2xl font-bold">{formatNumber(metrics.totalTokens)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Recent Projects */}
      <div>
        <h2 className="text-lg font-semibold mb-3">{isAdmin() ? 'Recent Projects' : 'My Projects'}</h2>
        {visibleProjects.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-12 text-center space-y-4">
              <div className="mx-auto h-12 w-12 rounded-full bg-muted flex items-center justify-center">
                <Code2 className="h-6 w-6 text-muted-foreground" />
              </div>
              <div>
                <h3 className="font-medium">{isAdmin() ? 'No projects yet' : 'No projects assigned'}</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {isAdmin() ? 'Create your first modernization project to get started.' : 'Ask your admin to add you to a project.'}
                </p>
              </div>
              {isAdmin() && (
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" /> Create Project
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleProjects.slice(0, 6).map((project) => {
              const progress = getOverallProgress(project.stages);
              return (
                <Card
                  key={project.id}
                  className="cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => { setActiveProject(project.id); navigate(`/project/${project.id}`); }}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base flex items-center gap-2">
                        <FolderGit2 className="h-4 w-4 text-primary" />
                        {project.name}
                      </CardTitle>
                      {project.completed ? (
                        <Badge className="bg-success text-success-foreground"><CheckCircle2 className="h-3 w-3 mr-1" /> Complete</Badge>
                      ) : (
                        <Badge variant="secondary">{STAGE_NAMES[project.currentStage]}</Badge>
                      )}
                    </div>
                    {project.description && <CardDescription className="text-xs mt-1">{project.description}</CardDescription>}
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Overall Progress</span>
                      <span>{progress}%</span>
                    </div>
                    <Progress value={progress} className="h-1.5" />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {new Date(project.updatedAt).toLocaleDateString()}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" /> {project.members.length} members
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Project List Dialog */}
      <Dialog open={projectListOpen} onOpenChange={setProjectListOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>All Projects</DialogTitle>
            <DialogDescription>Complete list of modernization projects</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-96 overflow-auto">
            {visibleProjects.map((project) => (
              <div
                key={project.id}
                className="flex items-center justify-between p-3 rounded border hover:bg-muted/50 cursor-pointer transition-colors"
                onClick={() => { setProjectListOpen(false); setActiveProject(project.id); navigate(`/project/${project.id}`); }}
              >
                <div>
                  <p className="text-sm font-medium">{project.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Created {new Date(project.createdAt).toLocaleDateString()} by {project.createdBy}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Badge variant="secondary">{STAGE_NAMES[project.currentStage]}</Badge>
                  {isAdmin() && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={(event) => {
                        event.stopPropagation();
                        openDeleteProjectDialog(project.id, project.name);
                      }}
                      aria-label={`Delete ${project.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {projects.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">No projects yet.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) {
            setProjectPendingDelete(null);
            setDeleteConfirmName('');
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Project</DialogTitle>
            <DialogDescription>
              This permanently deletes the project and all related artifacts. Type the project name to confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">
              Confirm project name: <span className="font-medium">{projectPendingDelete?.name || '-'}</span>
            </Label>
            <Input
              value={deleteConfirmName}
              onChange={(event) => setDeleteConfirmName(event.target.value)}
              placeholder={projectPendingDelete?.name || 'Project name'}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteProject}
              disabled={!projectPendingDelete || deleteConfirmName.trim() !== projectPendingDelete.name}
            >
              Delete Project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Project Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New Project</DialogTitle>
            <DialogDescription>Set up a new legacy modernization project.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="details">
            <TabsList className="w-full">
              <TabsTrigger value="details" className="flex-1">Details</TabsTrigger>
              <TabsTrigger value="team" className="flex-1">Team</TabsTrigger>
              <TabsTrigger value="prompts" className="flex-1">Stage Prompts</TabsTrigger>
              <TabsTrigger value="folders" className="flex-1">Folders</TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="space-y-4 mt-4">
              <div>
                <Label>Project Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Order Management System" className="mt-1" />
              </div>
              <div>
                <Label>Description (optional)</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Brief description of the legacy system..." className="mt-1" />
              </div>
            </TabsContent>

            <TabsContent value="team" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">
                Add team members with roles. <strong>SME</strong> approves documentation stages, <strong>Architect</strong> approves design stages. Stakeholders receive urgent email notifications if approval is pending beyond 3 hours — auto-approval applies after that window.
              </p>
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-4">
                  <Label className="text-xs">Name</Label>
                  <Input value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="John Doe" className="mt-1" />
                </div>
                <div className="col-span-4">
                  <Label className="text-xs">Email</Label>
                  <Input value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="john@company.com" className="mt-1" />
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
              {members.length > 0 && (
                <div className="space-y-1">
                  {members.map((m, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded bg-muted/50 text-sm">
                      <div className="flex items-center gap-2">
                        <Users className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{m.name}</span>
                        <span className="text-muted-foreground">({m.email})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                        <button onClick={() => setMembers((prev) => prev.filter((_, j) => j !== i))}>
                          <X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="prompts" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">
                Select a template or write custom prompts. If left empty, the default behavior is used.
              </p>

              {/* Template Presets */}
              <div className="space-y-2">
                <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Quick-Start Templates</Label>
                <div className="grid grid-cols-2 gap-2">
                  {PROMPT_TEMPLATES.map((tpl) => (
                    <div
                      key={tpl.id}
                      className={`p-3 rounded-md border cursor-pointer transition-colors hover:border-primary/50 ${
                        stagePrompts[0] === tpl.prompts[0] ? 'border-primary bg-primary/5' : ''
                      }`}
                      onClick={() => setStagePrompts({ ...tpl.prompts })}
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">{tpl.category}</Badge>
                        <span className="text-sm font-medium">{tpl.name}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{tpl.description}</p>
                    </div>
                  ))}
                </div>
                <Button variant="ghost" size="sm" className="text-xs" onClick={() => setStagePrompts({ ...DEFAULT_STAGE_PROMPTS })}>
                  Clear all prompts
                </Button>
              </div>

              <div className="space-y-3">
                {STAGE_NAMES.map((stageName, i) => (
                  <div key={i}>
                    <Label className="text-xs font-medium">{stageName}</Label>
                    <Textarea
                      value={stagePrompts[i] || ''}
                      onChange={(e) => setStagePrompts((prev) => ({ ...prev, [i]: e.target.value }))}
                      placeholder={`Default prompt will be used for ${stageName}...`}
                      className="mt-1 text-sm"
                      rows={2}
                    />
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="folders" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">
                Default modernization folder structure. This will be created when the project is set up.
              </p>
              <Card>
                <CardContent className="p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <FolderTree className="h-4 w-4 text-primary" />
                    <span className="text-sm font-medium">Project Folder Structure</span>
                  </div>
                  <FileTree nodes={DEFAULT_FOLDER_STRUCTURE as any} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!name.trim()}>Create Project</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Dashboard;
