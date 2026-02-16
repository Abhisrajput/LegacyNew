import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { AuthUser, useAuthStore } from '@/store/useAuthStore';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Plus, FolderGit2, Clock, CheckCircle2, Code2, FileText, TrendingDown, Cpu,
  Users, X, Settings, ClipboardList, BarChart3, UserPlus, Mail, Trash2, Shield, Pencil,
} from 'lucide-react';
import { STAGE_NAMES, ProjectRole, ROLE_LABELS, DEFAULT_STAGE_PROMPTS } from '@/types/project';
import { PROMPT_TEMPLATES } from '@/data/promptTemplates';
import { toast } from 'sonner';
import LLMProviderSettings from '@/components/settings/LLMProviderSettings';

const AdminDashboard: React.FC = () => {
  const { projects, createProject, setActiveProject, getPlatformMetrics, addMember, removeMember, updateStagePrompts, deleteProject } = useProjectStore();
  const { user, listUsers, inviteUser, updateUser } = useAuthStore();
  const { addNotification } = useNotificationStore();
  const navigate = useNavigate();
  const metrics = getPlatformMetrics();

  // Project creation
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [members, setMembers] = useState<{ name: string; email: string; role: ProjectRole }[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<ProjectRole>('developer');
  const [stagePrompts, setStagePrompts] = useState<Record<number, string>>({ ...DEFAULT_STAGE_PROMPTS });

  // User invite
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<AuthUser['role']>('developer');
  const [inviteProjectId, setInviteProjectId] = useState('');
  const [inviteProjectRole, setInviteProjectRole] = useState<ProjectRole>('developer');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [editUserDialogOpen, setEditUserDialogOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState('');
  const [editUserName, setEditUserName] = useState('');
  const [editUserRole, setEditUserRole] = useState<AuthUser['role']>('developer');
  const [editProjectId, setEditProjectId] = useState('');
  const [editProjectRole, setEditProjectRole] = useState<ProjectRole>('developer');
  const [editUserLoading, setEditUserLoading] = useState(false);
  const [deleteUserDialogOpen, setDeleteUserDialogOpen] = useState(false);
  const [userPendingDelete, setUserPendingDelete] = useState<AuthUser | null>(null);
  const [deleteUserConfirmEmail, setDeleteUserConfirmEmail] = useState('');
  const [deleteUserLoading, setDeleteUserLoading] = useState(false);

  // Selected project for LLM config
  const [selectedLLMProject, setSelectedLLMProject] = useState<string>('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [projectPendingDelete, setProjectPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  const platformUsers = listUsers().sort((a, b) => a.email.localeCompare(b.email));

  const handleAddMember = () => {
    if (!memberName.trim() || !memberEmail.trim()) return;
    setMembers(prev => [...prev, { name: memberName.trim(), email: memberEmail.trim(), role: memberRole }]);
    setMemberName('');
    setMemberEmail('');
    setMemberRole('developer');
  };

  const handleCreate = () => {
    if (!name.trim()) return;
    const projectName = name.trim();
    const id = createProject(projectName, description.trim(), user?.username);
    members.forEach(m => {
      addMember(id, m);
      addNotification({ type: 'member_added', title: `${m.name} added`, message: `Added as ${ROLE_LABELS[m.role]} to "${projectName}"`, projectId: id, projectName });
    });
    const nonEmpty = Object.fromEntries(Object.entries(stagePrompts).filter(([, v]) => v.trim()));
    if (Object.keys(nonEmpty).length > 0) updateStagePrompts(id, stagePrompts);
    setName('');
    setDescription('');
    setMembers([]);
    setStagePrompts({ ...DEFAULT_STAGE_PROMPTS });
    setDialogOpen(false);
    setActiveProject(id);
    navigate(`/project/${id}`);
  };

  const getProjectAssignment = (email: string): { projectId: string; projectName: string; role: ProjectRole } | null => {
    const normalizedEmail = email.trim().toLowerCase();
    for (const project of projects) {
      const member = (project.members || []).find((entry) => entry.email.toLowerCase() === normalizedEmail);
      if (member) {
        return { projectId: project.id, projectName: project.name, role: member.role };
      }
    }
    return null;
  };

  const removeUserFromAllProjects = (email: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    projects.forEach((project) => {
      (project.members || [])
        .filter((member) => member.email.toLowerCase() === normalizedEmail)
        .forEach((member) => removeMember(project.id, member.id));
    });
  };

  const handleInviteUser = async () => {
    if (!inviteEmail.trim()) return;
    if (inviteRole !== 'admin' && !inviteProjectId) {
      toast.error('Project assignment required', {
        description: 'Select a project when inviting non-admin users.',
      });
      return;
    }

    setInviteLoading(true);
    const normalizedEmail = inviteEmail.trim().toLowerCase();
    const displayName = inviteName.trim() || normalizedEmail.split('@')[0] || 'Invited User';
    const enforcedInviteAuthMode: NonNullable<AuthUser['authMode']> = inviteRole === 'admin' ? 'both' : 'otp';
    const { error, tempPassword } = await inviteUser({
      email: normalizedEmail,
      role: inviteRole,
      authMode: enforcedInviteAuthMode,
      username: displayName,
    });
    if (error) {
      toast.error('Invite failed', { description: error });
    } else {
      if (inviteProjectId) {
        addMember(inviteProjectId, { name: displayName, email: normalizedEmail, role: inviteProjectRole });
        const projectName = projects.find((project) => project.id === inviteProjectId)?.name;
        if (projectName) {
          addNotification({
            type: 'member_added',
            title: `${displayName} added`,
            message: `Added as ${ROLE_LABELS[inviteProjectRole]} to "${projectName}"`,
            projectId: inviteProjectId,
            projectName,
          });
        }
      }
      toast.success('User added', {
        description:
          enforcedInviteAuthMode === 'otp'
            ? `OTP-enabled account created for ${normalizedEmail}.`
            : `Account created for ${normalizedEmail} (temp password: ${tempPassword}).`,
      });
      setInviteName('');
      setInviteEmail('');
      setInviteRole('developer');
      setInviteProjectId('');
      setInviteProjectRole('developer');
      setInviteDialogOpen(false);
    }
    setInviteLoading(false);
  };

  const openEditUserDialog = (target: AuthUser) => {
    const assignment = getProjectAssignment(target.email);
    setEditingUserId(target.id);
    setEditUserName(target.username || target.email.split('@')[0] || 'User');
    setEditUserRole(target.role);
    setEditProjectId(assignment?.projectId || '');
    setEditProjectRole(assignment?.role || 'developer');
    setEditUserDialogOpen(true);
  };

  const handleSaveUserEdit = async () => {
    if (!editingUserId) return;
    const edited = platformUsers.find((entry) => entry.id === editingUserId);
    if (!edited) return;

    if (editUserRole !== 'admin' && !editProjectId) {
      toast.error('Project assignment required', {
        description: 'Select a project for non-admin users.',
      });
      return;
    }

    setEditUserLoading(true);
    const enforcedEditAuthMode: NonNullable<AuthUser['authMode']> = editUserRole === 'admin' ? 'both' : 'otp';
    const updateResult = await updateUser(editingUserId, {
      username: editUserName.trim() || edited.username,
      role: editUserRole,
      authMode: enforcedEditAuthMode,
    });
    if (updateResult.error) {
      toast.error('Failed to update user', { description: updateResult.error });
      setEditUserLoading(false);
      return;
    }

    removeUserFromAllProjects(edited.email);
    if (editProjectId) {
      addMember(editProjectId, {
        name: editUserName.trim() || edited.username || edited.email.split('@')[0],
        email: edited.email,
        role: editProjectRole,
      });
    }

    toast.success('User updated', { description: `Updated ${edited.email}.` });
    setEditUserDialogOpen(false);
    setEditingUserId('');
    setEditUserLoading(false);
  };

  const openDeleteUserDialog = (target: AuthUser) => {
    setUserPendingDelete(target);
    setDeleteUserConfirmEmail('');
    setDeleteUserDialogOpen(true);
  };

  const handleDeleteUser = async () => {
    if (!userPendingDelete) return;
    if (deleteUserConfirmEmail.trim().toLowerCase() !== userPendingDelete.email.toLowerCase()) {
      toast.error('Email mismatch', {
        description: `Type "${userPendingDelete.email}" exactly to confirm.`,
      });
      return;
    }
    setDeleteUserLoading(true);
    const { error, removedEmail } = await deleteUser(userPendingDelete.id);
    if (error) {
      toast.error('Delete user failed', { description: error });
      setDeleteUserLoading(false);
      return;
    }
    if (removedEmail) {
      removeUserFromAllProjects(removedEmail);
    }
    toast.success('User deleted', { description: `${userPendingDelete.email} was removed.` });
    setDeleteUserLoading(false);
    setDeleteUserDialogOpen(false);
    setUserPendingDelete(null);
    setDeleteUserConfirmEmail('');
  };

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
    if (selectedLLMProject === projectPendingDelete.id) {
      setSelectedLLMProject('');
    }
    toast.success('Project deleted', {
      description: `"${projectPendingDelete.name}" and related artifacts were removed.`,
    });
    setDeleteDialogOpen(false);
    setProjectPendingDelete(null);
    setDeleteConfirmName('');
  };

  const getOverallProgress = (stages: { status: string; approved: boolean; progress: number }[]) => {
    const trackableStages = stages.slice(0, 7);
    const completedCount = trackableStages.filter(s => s.status === 'completed' && s.approved).length;
    const inProgressCount = trackableStages.filter(s => s.status === 'in-progress').length;
    const total = trackableStages.length;
    if (total === 0) return 0;
    return Math.round(((completedCount + inProgressCount * 0.5) / total) * 100);
  };

  const formatNumber = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  const sortedProjects = [...projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  // Collect all audit entries across all projects
  const allAuditEntries = projects.flatMap(p =>
    p.stages.flatMap((stage, i) =>
      stage.approvalHistory.map(entry => ({
        ...entry,
        stageName: STAGE_NAMES[i],
        projectName: p.name,
        projectId: p.id,
      }))
    )
  ).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Admin Console</h1>
          <p className="text-sm text-muted-foreground">Manage projects, users, and platform configuration</p>
        </div>
      </div>

      <Tabs defaultValue="projects" className="space-y-4">
        <TabsList>
          <TabsTrigger value="projects"><FolderGit2 className="h-3.5 w-3.5 mr-1.5" /> Projects</TabsTrigger>
          <TabsTrigger value="users"><Users className="h-3.5 w-3.5 mr-1.5" /> Users</TabsTrigger>
          <TabsTrigger value="llm"><Settings className="h-3.5 w-3.5 mr-1.5" /> LLM Config</TabsTrigger>
          <TabsTrigger value="audit"><ClipboardList className="h-3.5 w-3.5 mr-1.5" /> Audit Log</TabsTrigger>
          <TabsTrigger value="metrics"><BarChart3 className="h-3.5 w-3.5 mr-1.5" /> System Metrics</TabsTrigger>
        </TabsList>

        {/* ========== PROJECTS TAB ========== */}
        <TabsContent value="projects" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">All Projects ({projects.length})</h2>
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> New Project
            </Button>
          </div>

          {sortedProjects.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="p-12 text-center space-y-4">
                <div className="mx-auto h-12 w-12 rounded-full bg-muted flex items-center justify-center">
                  <Code2 className="h-6 w-6 text-muted-foreground" />
                </div>
                <div>
                  <h3 className="font-medium">No projects yet</h3>
                  <p className="text-sm text-muted-foreground mt-1">Create your first modernization project to get started.</p>
                </div>
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" /> Create Project
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {sortedProjects.map(project => {
                const progress = getOverallProgress(project.stages);
                return (
                  <Card key={project.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => { setActiveProject(project.id); navigate(`/project/${project.id}`); }}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-base flex items-center gap-2">
                          <FolderGit2 className="h-4 w-4 text-primary" />
                          {project.name}
                        </CardTitle>
                        <div className="flex items-center gap-1">
                          {project.completed ? (
                            <Badge className="bg-success text-success-foreground"><CheckCircle2 className="h-3 w-3 mr-1" /> Complete</Badge>
                          ) : (
                            <Badge variant="secondary">{STAGE_NAMES[project.currentStage]}</Badge>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={(event) => {
                              event.stopPropagation();
                              openDeleteProjectDialog(project.id, project.name);
                            }}
                            aria-label={`Delete ${project.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>
                      {project.description && <CardDescription className="text-xs mt-1">{project.description}</CardDescription>}
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Progress</span>
                        <span>{progress}%</span>
                      </div>
                      <Progress value={progress} className="h-1.5" />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {new Date(project.updatedAt).toLocaleDateString()}</span>
                        <span className="flex items-center gap-1"><Users className="h-3 w-3" /> {project.members.length} members</span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ========== USERS TAB ========== */}
        <TabsContent value="users" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Platform Users ({platformUsers.length})</h2>
            <Button onClick={() => setInviteDialogOpen(true)}>
              <UserPlus className="h-4 w-4 mr-1" /> Invite User
            </Button>
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Auth</TableHead>
                    <TableHead>Assigned Project</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {platformUsers.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">No users found.</TableCell></TableRow>
                  ) : platformUsers.map(u => {
                    const assignment = getProjectAssignment(u.email);
                    return (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div>
                          <p className="font-medium text-sm">{u.username || 'Unnamed'}</p>
                          <p className="text-xs text-muted-foreground">{u.email}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1 flex-wrap">
                          <Badge variant="outline" className="text-[10px]">
                            <Shield className="h-2.5 w-2.5 mr-0.5" /> {u.role}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="secondary">{u.role === 'admin' ? 'both' : 'otp'}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {assignment ? `${assignment.projectName} (${ROLE_LABELS[assignment.role]})` : 'Unassigned'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{new Date(u.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button size="sm" variant="outline" onClick={() => openEditUserDialog(u)}>
                            <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => openDeleteUserDialog(u)}>
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========== LLM CONFIG TAB ========== */}
        <TabsContent value="llm" className="space-y-4">
          <h2 className="text-lg font-semibold">LLM Provider Configuration</h2>
          <p className="text-sm text-muted-foreground">Select a project to configure its LLM providers and per-stage model overrides.</p>

          <div className="max-w-sm">
            <Label className="text-xs">Select Project</Label>
            <Select value={selectedLLMProject} onValueChange={setSelectedLLMProject}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Choose a project..." /></SelectTrigger>
              <SelectContent>
                {sortedProjects.map(p => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedLLMProject ? (
            <LLMProviderSettings projectId={selectedLLMProject} />
          ) : (
            <Card className="border-dashed">
              <CardContent className="p-8 text-center text-muted-foreground">
                <Settings className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm">Select a project above to configure LLM providers.</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ========== AUDIT LOG TAB ========== */}
        <TabsContent value="audit" className="space-y-4">
          <h2 className="text-lg font-semibold">Global Audit Log</h2>
          <p className="text-sm text-muted-foreground">All approval actions across all projects.</p>

          <Card>
            <CardContent className="p-0">
              {allAuditEntries.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  <ClipboardList className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">No audit entries yet.</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Project</TableHead>
                      <TableHead>Stage</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allAuditEntries.slice(0, 50).map((entry, i) => (
                      <TableRow key={i}>
                        <TableCell>
                          <Badge variant={entry.action === 'approved' ? 'default' : entry.action === 'rejected' ? 'destructive' : 'secondary'} className="text-[10px]">
                            {entry.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">{entry.projectName}</TableCell>
                        <TableCell className="text-sm">{entry.stageName}</TableCell>
                        <TableCell className="text-sm">{entry.user}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{new Date(entry.timestamp).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========== SYSTEM METRICS TAB ========== */}
        <TabsContent value="metrics" className="space-y-4">
          <h2 className="text-lg font-semibold">System Metrics</h2>

          <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-muted-foreground mb-1">
                  <FolderGit2 className="h-4 w-4" />
                  <span className="text-xs font-medium">Total Projects</span>
                </div>
                <p className="text-2xl font-bold">{metrics.totalProjects}</p>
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
                  <span className="text-xs font-medium">Avg Reduction</span>
                </div>
                <p className="text-2xl font-bold">{metrics.avgReduction > 0 ? `${metrics.avgReduction}%` : '—'}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-muted-foreground mb-1">
                  <Cpu className="h-4 w-4" />
                  <span className="text-xs font-medium">Total Tokens</span>
                </div>
                <p className="text-2xl font-bold">{formatNumber(metrics.totalTokens)}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Platform Users</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{platformUsers.length}</p>
              <p className="text-xs text-muted-foreground mt-1">registered users</p>
            </CardContent>
          </Card>

          {/* Per-project breakdown */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Project Breakdown</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead>Files</TableHead>
                    <TableHead>Lines</TableHead>
                    <TableHead>Tokens</TableHead>
                    <TableHead>Members</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map(p => (
                    <TableRow key={p.id} className="cursor-pointer hover:bg-muted/50" onClick={() => { setActiveProject(p.id); navigate(`/project/${p.id}`); }}>
                      <TableCell className="font-medium text-sm">{p.name}</TableCell>
                      <TableCell><Badge variant="secondary" className="text-[10px]">{STAGE_NAMES[p.currentStage]}</Badge></TableCell>
                      <TableCell className="text-sm">{p.metrics.filesProcessed}</TableCell>
                      <TableCell className="text-sm">{formatNumber(p.metrics.linesAnalyzed)}</TableCell>
                      <TableCell className="text-sm">{formatNumber(p.metrics.tokensUsed)}</TableCell>
                      <TableCell className="text-sm">{p.members.length}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ========== CREATE PROJECT DIALOG ========== */}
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
            </TabsList>

            <TabsContent value="details" className="space-y-4 mt-4">
              <div><Label>Project Name</Label><Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g., Order Management System" className="mt-1" /></div>
              <div><Label>Description (optional)</Label><Textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Brief description..." className="mt-1" /></div>
            </TabsContent>

            <TabsContent value="team" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">Add team members with roles.</p>
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-4"><Label className="text-xs">Name</Label><Input value={memberName} onChange={e => setMemberName(e.target.value)} placeholder="John Doe" className="mt-1" /></div>
                <div className="col-span-4"><Label className="text-xs">Email</Label><Input value={memberEmail} onChange={e => setMemberEmail(e.target.value)} placeholder="john@company.com" className="mt-1" /></div>
                <div className="col-span-3"><Label className="text-xs">Role</Label>
                  <Select value={memberRole} onValueChange={v => setMemberRole(v as ProjectRole)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sme">SME</SelectItem>
                      <SelectItem value="developer">Developer</SelectItem>
                      <SelectItem value="architect">Architect</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-1"><Button size="sm" onClick={handleAddMember} disabled={!memberName.trim() || !memberEmail.trim()}><Plus className="h-4 w-4" /></Button></div>
              </div>
              {members.length > 0 && (
                <div className="space-y-1">
                  {members.map((m, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded bg-muted/50 text-sm">
                      <div className="flex items-center gap-2"><Users className="h-3.5 w-3.5 text-muted-foreground" /><span>{m.name}</span><span className="text-muted-foreground">({m.email})</span></div>
                      <div className="flex items-center gap-2"><Badge variant="outline">{ROLE_LABELS[m.role]}</Badge><button onClick={() => setMembers(prev => prev.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button></div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="prompts" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">Select a template or write custom prompts.</p>
              <div className="grid grid-cols-2 gap-2">
                {PROMPT_TEMPLATES.map(tpl => (
                  <div key={tpl.id} className={`p-3 rounded-md border cursor-pointer transition-colors hover:border-primary/50 ${stagePrompts[0] === tpl.prompts[0] ? 'border-primary bg-primary/5' : ''}`} onClick={() => setStagePrompts({ ...tpl.prompts })}>
                    <div className="flex items-center gap-2"><Badge variant="outline" className="text-[10px]">{tpl.category}</Badge><span className="text-sm font-medium">{tpl.name}</span></div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{tpl.description}</p>
                  </div>
                ))}
              </div>
              {STAGE_NAMES.map((stageName, i) => (
                <div key={i}><Label className="text-xs">{stageName}</Label><Textarea value={stagePrompts[i] || ''} onChange={e => setStagePrompts(prev => ({ ...prev, [i]: e.target.value }))} placeholder={`Prompt for ${stageName}...`} className="mt-1 text-sm" rows={2} /></div>
              ))}
            </TabsContent>
          </Tabs>
          <DialogFooter><Button onClick={handleCreate} disabled={!name.trim()}>Create Project</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========== INVITE USER DIALOG ========== */}
      <Dialog
        open={inviteDialogOpen}
        onOpenChange={(open) => {
          setInviteDialogOpen(open);
          if (!open) {
            setInviteName('');
            setInviteEmail('');
            setInviteRole('developer');
            setInviteProjectId('');
            setInviteProjectRole('developer');
            setInviteLoading(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Invite User</DialogTitle>
            <DialogDescription>Create a user, choose auth mode, and assign a project.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Display Name</Label>
              <Input value={inviteName} onChange={e => setInviteName(e.target.value)} placeholder="Jane Doe" className="mt-1" />
            </div>
            <div>
              <Label>Email Address</Label>
              <Input value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} placeholder="user@company.com" className="mt-1" type="email" />
            </div>
            <div>
              <Label>Platform Role</Label>
              <Select
                value={inviteRole}
                onValueChange={(value) => {
                  setInviteRole(value as AuthUser['role']);
                }}
              >
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="developer">Developer</SelectItem>
                  <SelectItem value="sme">SME</SelectItem>
                  <SelectItem value="architect">Architect</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Login Method</Label>
              <Input value={inviteRole === 'admin' ? 'Password + OTP' : 'OTP only'} className="mt-1" disabled />
            </div>
            <div>
              <Label>Assign Project</Label>
              <Select value={inviteProjectId || '__none__'} onValueChange={(value) => setInviteProjectId(value === '__none__' ? '' : value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select project" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No project assignment</SelectItem>
                  {sortedProjects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {inviteProjectId && (
              <div>
                <Label>Project Role</Label>
                <Select value={inviteProjectRole} onValueChange={(value) => setInviteProjectRole(value as ProjectRole)}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="developer">Developer</SelectItem>
                    <SelectItem value="sme">SME</SelectItem>
                    <SelectItem value="architect">Architect</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              OTP accounts sign in from Login with "Sign in with OTP".
            </p>
          </div>
          <DialogFooter>
            <Button onClick={handleInviteUser} disabled={inviteLoading || !inviteEmail.trim()}>
              {inviteLoading ? 'Creating...' : 'Create User'}
              <Mail className="h-4 w-4 ml-1.5" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editUserDialogOpen}
        onOpenChange={(open) => {
          setEditUserDialogOpen(open);
          if (!open) {
            setEditingUserId('');
            setEditUserLoading(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>Update role, auth mode, and assigned project.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Display Name</Label>
              <Input value={editUserName} onChange={(e) => setEditUserName(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label>Platform Role</Label>
              <Select
                value={editUserRole}
                onValueChange={(value) => {
                  setEditUserRole(value as AuthUser['role']);
                }}
              >
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="developer">Developer</SelectItem>
                  <SelectItem value="sme">SME</SelectItem>
                  <SelectItem value="architect">Architect</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Login Method</Label>
              <Input value={editUserRole === 'admin' ? 'Password + OTP' : 'OTP only'} className="mt-1" disabled />
            </div>
            <div>
              <Label>Assign Project</Label>
              <Select value={editProjectId || '__none__'} onValueChange={(value) => setEditProjectId(value === '__none__' ? '' : value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select project" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No project assignment</SelectItem>
                  {sortedProjects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {editProjectId && (
              <div>
                <Label>Project Role</Label>
                <Select value={editProjectRole} onValueChange={(value) => setEditProjectRole(value as ProjectRole)}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="developer">Developer</SelectItem>
                    <SelectItem value="sme">SME</SelectItem>
                    <SelectItem value="architect">Architect</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUserDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveUserEdit} disabled={editUserLoading || !editingUserId}>
              {editUserLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteUserDialogOpen}
        onOpenChange={(open) => {
          setDeleteUserDialogOpen(open);
          if (!open) {
            setUserPendingDelete(null);
            setDeleteUserConfirmEmail('');
            setDeleteUserLoading(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete User</DialogTitle>
            <DialogDescription>
              This removes the user and unassigns them from all projects. Type the user email to confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">
              Confirm user email: <span className="font-medium">{userPendingDelete?.email || '-'}</span>
            </Label>
            <Input
              value={deleteUserConfirmEmail}
              onChange={(event) => setDeleteUserConfirmEmail(event.target.value)}
              placeholder={userPendingDelete?.email || 'user@company.com'}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteUserDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteUser}
              disabled={
                deleteUserLoading ||
                !userPendingDelete ||
                deleteUserConfirmEmail.trim().toLowerCase() !== userPendingDelete.email.toLowerCase()
              }
            >
              {deleteUserLoading ? 'Deleting...' : 'Delete User'}
            </Button>
          </DialogFooter>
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
    </div>
  );
};

export default AdminDashboard;
