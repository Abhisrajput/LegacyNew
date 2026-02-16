import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  Project,
  StageStatus,
  ApprovalAction,
  ValidationResult,
  ProjectMember,
  ProjectRole,
  FolderNode,
  PromptHistoryEntry,
  CustomLLMModel,
  SupportingDocument,
  STAGE_NAMES,
  STAGE_KEYS,
  createDefaultStages,
  createDefaultSettings,
  DEFAULT_FOLDER_STRUCTURE,
  DEFAULT_STAGE_PROMPTS,
} from '@/types/project';
import { useAuthStore } from '@/store/useAuthStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { CodeFile } from '@/data/mockFiles';
import { purgeProjectArtifacts } from '@/lib/localPersistence';
import {
  platformDeleteProject,
  platformListProjects,
  platformUpsertProjectState,
} from '@/lib/platformApi';

interface ProjectStore {
  projects: Project[];
  activeProjectId: string | null;
  activeStageIndex: number;

  // Actions
  createProject: (name: string, description: string, createdBy?: string) => string;
  deleteProject: (id: string) => void;
  setActiveProject: (id: string | null) => void;
  setActiveStage: (index: number) => void;
  loadProjectsFromApi: (memberEmail?: string) => Promise<void>;

  setCodebaseSource: (projectId: string, type: 'git' | 'local', path: string) => void;
  addSupportingDocument: (projectId: string, document: Omit<SupportingDocument, 'id' | 'uploadedAt'>) => void;
  removeSupportingDocument: (projectId: string, documentId: string) => void;
  setStageStatus: (projectId: string, stageIndex: number, status: StageStatus) => void;
  setStageProgress: (projectId: string, stageIndex: number, progress: number) => void;
  setStageDraft: (projectId: string, stageIndex: number, data: Record<string, unknown>) => void;
  clearStageDraft: (projectId: string, stageIndex: number) => void;
  approveStage: (projectId: string, stageIndex: number, action: ApprovalAction, role?: ProjectRole, autoApproved?: boolean, comment?: string) => void;
  rerunStage: (projectId: string, stageIndex: number) => void;
  skipStage: (projectId: string, stageIndex: number) => void;
  setValidationResult: (projectId: string, stageIndex: number, result: ValidationResult) => void;
  addArtifact: (projectId: string, stageIndex: number, artifact: string) => void;
  updateSettings: (projectId: string, settings: Partial<Project['settings']>) => void;
  setTaskConfig: (projectId: string, taskKey: string, enabled: boolean) => void;
  completeProject: (projectId: string) => void;

  // Members
  addMember: (projectId: string, member: Omit<ProjectMember, 'id' | 'addedAt'>) => void;
  removeMember: (projectId: string, memberId: string) => void;

  // Metrics
  updateMetrics: (projectId: string, metrics: Partial<Project['metrics']>) => void;
  addTokenUsage: (projectId: string, tokens: number) => void;

  // Folder structure
  setFolderStructure: (projectId: string, folders: FolderNode[]) => void;

  // Pending approval
  setPendingApproval: (projectId: string, stageIndex: number) => void;
  logStageFailure: (projectId: string, stageIndex: number, message: string) => void;
  updateStagePrompt: (projectId: string, stageIndex: number, prompt: string, changedBy?: string) => void;
  updateStagePrompts: (projectId: string, prompts: Record<number, string>, changedBy?: string) => void;
  applyTemplate: (projectId: string, templateId: string, prompts: Record<number, string>, changedBy?: string) => void;
  getPromptHistory: (projectId: string, stageIndex: number) => PromptHistoryEntry[];

  // Custom LLM models
  addCustomModel: (projectId: string, model: Omit<CustomLLMModel, 'id' | 'addedAt'>) => void;
  removeCustomModel: (projectId: string, modelId: string) => void;

  // Modernized files
  setModernizedFiles: (projectId: string, files: CodeFile[]) => void;

  // Selectors
  getActiveProject: () => Project | undefined;
  getPlatformMetrics: () => { totalProjects: number; totalFiles: number; totalLines: number; avgReduction: number; totalTokens: number };
}

const getAuthUsername = () => useAuthStore.getState().user?.username || 'Current User';

function normalizeMemberEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeMemberRole(role: unknown): ProjectRole {
  if (role === 'sme' || role === 'architect' || role === 'developer') return role;
  return 'developer';
}

function normalizeProjectMembers(project: Project): Project {
  const rawMembers = Array.isArray((project as { members?: unknown }).members)
    ? ((project as { members?: ProjectMember[] }).members as ProjectMember[])
    : [];

  const dedupedByEmail = new Map<string, ProjectMember>();
  rawMembers.forEach((member) => {
    if (!member || typeof member !== 'object') return;
    const email = normalizeMemberEmail(String(member.email || ''));
    if (!email) return;
    const name = String(member.name || '').trim() || email.split('@')[0] || 'Member';
    const existing = dedupedByEmail.get(email);
    dedupedByEmail.set(email, {
      id: (member.id || existing?.id || crypto.randomUUID()) as string,
      name,
      email,
      role: normalizeMemberRole(member.role || existing?.role),
      addedAt: (member.addedAt || existing?.addedAt || new Date().toISOString()) as string,
    });
  });

  return {
    ...project,
    members: [...dedupedByEmail.values()],
  };
}

function normalizeProjectShape(project: Project): Project {
  const normalizedProject = normalizeProjectMembers(project);
  const settings = {
    ...createDefaultSettings(),
    ...(normalizedProject.settings || {}),
  };

  let stages = Array.isArray(normalizedProject.stages) ? normalizedProject.stages : [];
  if (stages.length < 8) {
    const missing = [];
    for (let i = stages.length; i < 8; i++) {
      missing.push({
        id: i,
        name: STAGE_NAMES[i],
        key: STAGE_KEYS[i],
        status: 'locked' as const,
        progress: 0,
        approved: false,
        approvalHistory: [],
        artifacts: [],
      });
    }
    stages = [...stages, ...missing];
  }
  if (stages.length > 8) {
    stages = stages.slice(0, 8);
  }
  stages = stages.map((stage, index) => ({
    ...stage,
    id: index,
    name: STAGE_NAMES[index],
    key: STAGE_KEYS[index],
    approvalHistory: Array.isArray(stage.approvalHistory) ? stage.approvalHistory : [],
    artifacts: Array.isArray(stage.artifacts) ? stage.artifacts : [],
  }));

  return {
    ...normalizedProject,
    settings,
    stages,
    taskConfig: normalizedProject.taskConfig || {},
    stagePrompts: {
      ...DEFAULT_STAGE_PROMPTS,
      ...(normalizedProject.stagePrompts || {}),
    },
    promptHistory: normalizedProject.promptHistory || {},
    folderStructure: normalizedProject.folderStructure || DEFAULT_FOLDER_STRUCTURE,
    supportingDocuments: normalizedProject.supportingDocuments || [],
    modernizedFiles: normalizedProject.modernizedFiles || [],
    customModels: normalizedProject.customModels || [],
    metrics: {
      filesProcessed: normalizedProject.metrics?.filesProcessed || 0,
      linesAnalyzed: normalizedProject.metrics?.linesAnalyzed || 0,
      linesAfterMigration: normalizedProject.metrics?.linesAfterMigration || 0,
      tokensUsed: normalizedProject.metrics?.tokensUsed || 0,
    },
  };
}

const projectSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
const projectDeletedSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
let projectSyncMuteUntil = 0;

function reportProjectSyncError(error: unknown): void {
  const now = Date.now();
  if (now < projectSyncMuteUntil) return;
  projectSyncMuteUntil = now + 30000;
  const message = error instanceof Error ? error.message : String(error);
  // eslint-disable-next-line no-console
  console.warn('Project sync warning:', message);
}

function queueProjectUpsert(project: Project): void {
  const existing = projectSyncTimers.get(project.id);
  if (existing) {
    clearTimeout(existing);
  }
  const timer = setTimeout(async () => {
    try {
      await platformUpsertProjectState(project);
    } catch (error) {
      reportProjectSyncError(error);
    } finally {
      projectSyncTimers.delete(project.id);
    }
  }, 700);
  projectSyncTimers.set(project.id, timer);
}

function queueProjectDelete(projectId: string): void {
  const pendingUpsert = projectSyncTimers.get(projectId);
  if (pendingUpsert) {
    clearTimeout(pendingUpsert);
    projectSyncTimers.delete(projectId);
  }
  const existing = projectDeletedSyncTimers.get(projectId);
  if (existing) {
    clearTimeout(existing);
  }
  const timer = setTimeout(async () => {
    try {
      await platformDeleteProject(projectId);
    } catch (error) {
      reportProjectSyncError(error);
    } finally {
      projectDeletedSyncTimers.delete(projectId);
    }
  }, 100);
  projectDeletedSyncTimers.set(projectId, timer);
}

export const useProjectStore = create<ProjectStore>()(
  persist(
    (set, get) => ({
      projects: [],
      activeProjectId: null,
      activeStageIndex: 0,

      createProject: (name, description, createdBy = 'Current User') => {
        const id = crypto.randomUUID();
        const project: Project = {
          id,
          name,
          description,
          currentStage: 0,
          stages: createDefaultStages(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          createdBy,
          settings: createDefaultSettings(),
          taskConfig: {},
          completed: false,
          members: [],
          supportingDocuments: [],
          metrics: { filesProcessed: 0, linesAnalyzed: 0, linesAfterMigration: 0, tokensUsed: 0 },
          folderStructure: DEFAULT_FOLDER_STRUCTURE,
          stagePrompts: { ...DEFAULT_STAGE_PROMPTS },
          promptHistory: {},
          modernizedFiles: [],
        };
        set((s) => ({ projects: [...s.projects, project] }));
        return id;
      },

      deleteProject: (id) => {
        purgeProjectArtifacts(id);
        useNotificationStore.getState().removeProjectNotifications(id);
        set((s) => ({
          projects: s.projects.filter((p) => p.id !== id),
          activeProjectId: s.activeProjectId === id ? null : s.activeProjectId,
        }));
      },

      setActiveProject: (id) => set({ activeProjectId: id, activeStageIndex: 0 }),
      setActiveStage: (index) => set({ activeStageIndex: index }),
      loadProjectsFromApi: async (memberEmail) => {
        try {
          const projects = await platformListProjects(memberEmail);
          const normalized = projects.map((project) => normalizeProjectShape(project));

          normalized.forEach((project) => {
            project.members.forEach((member) => {
              useAuthStore.getState().ensureProjectUser({
                name: member.name,
                email: member.email,
                role: member.role,
              });
            });
          });

          set((s) => {
            const nextActiveProjectId =
              s.activeProjectId && normalized.some((project) => project.id === s.activeProjectId)
                ? s.activeProjectId
                : normalized[0]?.id || null;
            return {
              projects: normalized,
              activeProjectId: nextActiveProjectId,
            };
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          // eslint-disable-next-line no-console
          console.warn('Project load warning:', message);
        }
      },

      setCodebaseSource: (projectId, type, path) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  codebaseSource: { type, path },
                  updatedAt: new Date().toISOString(),
                  metrics: { ...p.metrics, filesProcessed: 187, linesAnalyzed: 24350 },
                }
              : p
          ),
        })),

      addSupportingDocument: (projectId, document) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  supportingDocuments: [
                    ...(p.supportingDocuments || []),
                    {
                      ...document,
                      id: crypto.randomUUID(),
                      uploadedAt: new Date().toISOString(),
                    },
                  ],
                  updatedAt: new Date().toISOString(),
                }
              : p
          ),
        })),

      removeSupportingDocument: (projectId, documentId) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  supportingDocuments: (p.supportingDocuments || []).filter((doc) => doc.id !== documentId),
                  updatedAt: new Date().toISOString(),
                }
              : p
          ),
        })),

      setStageStatus: (projectId, stageIndex, status) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = { ...stages[stageIndex], status };
            const currentStage = status === 'completed' ? Math.max(p.currentStage, stageIndex) : p.currentStage;
            return { ...p, stages, currentStage, updatedAt: new Date().toISOString() };
          }),
        })),

      setStageProgress: (projectId, stageIndex, progress) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = { ...stages[stageIndex], progress };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      setStageDraft: (projectId, stageIndex, data) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = {
              ...stages[stageIndex],
              draftData: {
                ...(stages[stageIndex].draftData || {}),
                ...data,
              },
            };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      clearStageDraft: (projectId, stageIndex) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = { ...stages[stageIndex], draftData: undefined };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      approveStage: (projectId, stageIndex, action, role, autoApproved = false, comment = '') =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            const entry = {
              action,
              timestamp: new Date().toISOString(),
              user: autoApproved ? 'System (Auto-Approved)' : getAuthUsername(),
              comment: autoApproved ? 'Auto-approved after 3 hours' : comment,
              role,
              autoApproved,
            };
            stages[stageIndex] = {
              ...stages[stageIndex],
              approved: action === 'approved',
              status: action === 'approved' ? 'completed' : 'pending',
              approvalHistory: [...stages[stageIndex].approvalHistory, entry],
              pendingApprovalSince: undefined,
            };
            if (action === 'approved' && stageIndex + 1 < stages.length) {
              stages[stageIndex + 1] = { ...stages[stageIndex + 1], status: 'pending' };
            }
            const allApproved = action === 'approved' && stages.every((s, i) => i === stageIndex ? true : s.approved);
            const newCurrentStage = action === 'approved' ? stageIndex + 1 : p.currentStage;
            return {
              ...p,
              stages,
              currentStage: Math.min(newCurrentStage, stages.length - 1),
              completed: allApproved ? true : p.completed,
              updatedAt: new Date().toISOString(),
              metrics: { ...p.metrics, ...(allApproved ? { linesAfterMigration: Math.floor(p.metrics.linesAnalyzed * 0.62) } : {}) },
            };
          }),
        })),

      rerunStage: (projectId, stageIndex) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            const username = getAuthUsername();
            // Add rerun audit entry
            stages[stageIndex] = {
              ...stages[stageIndex],
              status: 'pending',
              progress: 0,
              approved: false,
              validationResult: undefined,
              draftData: undefined,
              pendingApprovalSince: undefined,
              approvalHistory: [
                ...stages[stageIndex].approvalHistory,
                { action: 'rerun' as const, timestamp: new Date().toISOString(), user: username, comment: 'Stage re-run initiated' },
              ],
            };
            // Make subsequent stages runnable (pending instead of locked)
            for (let i = stageIndex + 1; i < stages.length; i++) {
              if (stages[i].status === 'completed' || stages[i].status === 'locked') {
                stages[i] = {
                  ...stages[i],
                  status: 'pending',
                  progress: 0,
                  approved: false,
                  validationResult: undefined,
                  draftData: undefined,
                  pendingApprovalSince: undefined,
                };
              }
            }
            return {
              ...p,
              stages,
              currentStage: stageIndex,
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      skipStage: (projectId, stageIndex) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            const username = getAuthUsername();
            stages[stageIndex] = {
              ...stages[stageIndex],
              status: 'completed',
              approved: true,
              approvalHistory: [
                ...stages[stageIndex].approvalHistory,
                { action: 'skipped' as const, timestamp: new Date().toISOString(), user: username, comment: 'Stage skipped — no re-run needed' },
              ],
            };
            if (stageIndex + 1 < stages.length && stages[stageIndex + 1].status !== 'completed') {
              stages[stageIndex + 1] = { ...stages[stageIndex + 1], status: 'pending' };
            }
            return {
              ...p,
              stages,
              currentStage: Math.max(p.currentStage, stageIndex + 1),
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      setValidationResult: (projectId, stageIndex, result) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = { ...stages[stageIndex], validationResult: result };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      addArtifact: (projectId, stageIndex, artifact) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = {
              ...stages[stageIndex],
              artifacts: [...stages[stageIndex].artifacts, artifact],
            };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      updateSettings: (projectId, settings) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId ? { ...p, settings: { ...p.settings, ...settings }, updatedAt: new Date().toISOString() } : p
          ),
        })),

      setTaskConfig: (projectId, taskKey, enabled) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? { ...p, taskConfig: { ...p.taskConfig, [taskKey]: enabled }, updatedAt: new Date().toISOString() }
              : p
          ),
        })),

      completeProject: (projectId) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? { ...p, completed: true, updatedAt: new Date().toISOString(), metrics: { ...p.metrics, linesAfterMigration: Math.floor(p.metrics.linesAnalyzed * 0.62) } }
              : p
          ),
        })),

      addMember: (projectId, member) =>
        (() => {
          const normalizedEmail = normalizeMemberEmail(member.email || '');
          const normalizedName = member.name.trim() || normalizedEmail.split('@')[0] || 'Member';
          const normalizedRole = normalizeMemberRole(member.role);

          useAuthStore.getState().ensureProjectUser({
            name: normalizedName,
            email: normalizedEmail,
            role: normalizedRole,
          });

          set((s) => ({
            projects: s.projects.map((p) =>
              p.id === projectId
                ? {
                    ...p,
                    members: (() => {
                      const existingMembers = Array.isArray(p.members) ? p.members : [];
                      const existing = existingMembers.find(
                        (candidate) => normalizeMemberEmail(candidate.email || '') === normalizedEmail,
                      );
                      if (existing) {
                        return existingMembers.map((candidate) =>
                          candidate.id === existing.id
                            ? {
                                ...candidate,
                                name: normalizedName,
                                email: normalizedEmail,
                                role: normalizedRole,
                              }
                            : candidate,
                        );
                      }
                      return [
                        ...existingMembers,
                        {
                          ...member,
                          name: normalizedName,
                          email: normalizedEmail,
                          role: normalizedRole,
                          id: crypto.randomUUID(),
                          addedAt: new Date().toISOString(),
                        },
                      ];
                    })(),
                    updatedAt: new Date().toISOString(),
                  }
                : p
            ),
          }));
        })(),

      removeMember: (projectId, memberId) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  members: (Array.isArray(p.members) ? p.members : []).filter((m) => m.id !== memberId),
                  updatedAt: new Date().toISOString(),
                }
              : p
          ),
        })),

      updateMetrics: (projectId, metrics) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId ? { ...p, metrics: { ...p.metrics, ...metrics }, updatedAt: new Date().toISOString() } : p
          ),
        })),

      addTokenUsage: (projectId, tokens) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const nextTotal = Math.max(0, p.metrics.tokensUsed + Math.max(0, Math.floor(tokens)));
            return {
              ...p,
              metrics: { ...p.metrics, tokensUsed: nextTotal },
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      setFolderStructure: (projectId, folders) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId ? { ...p, folderStructure: folders, updatedAt: new Date().toISOString() } : p
          ),
        })),

      setPendingApproval: (projectId, stageIndex) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            stages[stageIndex] = { ...stages[stageIndex], pendingApprovalSince: new Date().toISOString() };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      logStageFailure: (projectId, stageIndex, message) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const stages = [...p.stages];
            const failureMessage = message?.trim() || 'Stage execution failed.';
            stages[stageIndex] = {
              ...stages[stageIndex],
              status: 'failed',
              pendingApprovalSince: undefined,
              approvalHistory: [
                ...stages[stageIndex].approvalHistory,
                {
                  action: 'failed' as const,
                  timestamp: new Date().toISOString(),
                  user: getAuthUsername(),
                  comment: failureMessage,
                },
              ],
            };
            return { ...p, stages, updatedAt: new Date().toISOString() };
          }),
        })),

      updateStagePrompt: (projectId, stageIndex, prompt, changedBy) =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const username = changedBy || getAuthUsername();
            const history = { ...(p.promptHistory || {}) };
            const prev = p.stagePrompts?.[stageIndex] || '';
            if (prompt.trim() !== prev.trim()) {
              history[stageIndex] = [
                ...(history[stageIndex] || []),
                { prompt, timestamp: new Date().toISOString(), changedBy: username },
              ];
              // Add audit entry for prompt edit
              const stages = [...p.stages];
              stages[stageIndex] = {
                ...stages[stageIndex],
                approvalHistory: [
                  ...stages[stageIndex].approvalHistory,
                  { action: 'prompt_edited' as const, timestamp: new Date().toISOString(), user: username, comment: `Prompt updated` },
                ],
              };
              return { ...p, stages, stagePrompts: { ...p.stagePrompts, [stageIndex]: prompt }, promptHistory: history, updatedAt: new Date().toISOString() };
            }
            return { ...p, stagePrompts: { ...p.stagePrompts, [stageIndex]: prompt }, promptHistory: history, updatedAt: new Date().toISOString() };
          }),
        })),

      updateStagePrompts: (projectId, prompts, changedBy = 'Current User') =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const history = { ...(p.promptHistory || {}) };
            Object.entries(prompts).forEach(([k, v]) => {
              const idx = Number(k);
              const prev = p.stagePrompts?.[idx] || '';
              if (v.trim() !== prev.trim() && v.trim()) {
                history[idx] = [...(history[idx] || []), { prompt: v, timestamp: new Date().toISOString(), changedBy }];
              }
            });
            return { ...p, stagePrompts: { ...p.stagePrompts, ...prompts }, promptHistory: history, updatedAt: new Date().toISOString() };
          }),
        })),

      applyTemplate: (projectId, templateId, prompts, changedBy = 'Current User') =>
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== projectId) return p;
            const history = { ...(p.promptHistory || {}) };
            Object.entries(prompts).forEach(([k, v]) => {
              const idx = Number(k);
              if (v.trim()) {
                history[idx] = [...(history[idx] || []), { prompt: v, timestamp: new Date().toISOString(), changedBy: `${changedBy} (Template: ${templateId})` }];
              }
            });
            return { ...p, stagePrompts: { ...prompts }, promptHistory: history, appliedTemplate: templateId, updatedAt: new Date().toISOString() };
          }),
        })),

      getPromptHistory: (projectId, stageIndex) => {
        const project = get().projects.find((p) => p.id === projectId);
        return project?.promptHistory?.[stageIndex] || [];
      },

      addCustomModel: (projectId, model) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  customModels: [...(p.customModels || []), { ...model, id: crypto.randomUUID(), addedAt: new Date().toISOString() }],
                  updatedAt: new Date().toISOString(),
                }
              : p
          ),
        })),

      removeCustomModel: (projectId, modelId) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? { ...p, customModels: (p.customModels || []).filter((m) => m.id !== modelId), updatedAt: new Date().toISOString() }
              : p
          ),
        })),

      setModernizedFiles: (projectId, files) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === projectId
              ? { ...p, modernizedFiles: files, updatedAt: new Date().toISOString() }
              : p
          ),
        })),

      getActiveProject: () => {
        const { projects, activeProjectId } = get();
        return projects.find((p) => p.id === activeProjectId);
      },

      getPlatformMetrics: () => {
        const { projects } = get();
        const totalProjects = projects.length;
        const totalFiles = projects.reduce((sum, p) => sum + p.metrics.filesProcessed, 0);
        const totalLines = projects.reduce((sum, p) => sum + p.metrics.linesAnalyzed, 0);
        const totalTokens = projects.reduce((sum, p) => sum + p.metrics.tokensUsed, 0);
        const projectsWithMigration = projects.filter((p) => p.metrics.linesAfterMigration > 0);
        const avgReduction = projectsWithMigration.length > 0
          ? Math.round(
              projectsWithMigration.reduce((sum, p) => sum + ((1 - p.metrics.linesAfterMigration / p.metrics.linesAnalyzed) * 100), 0) /
                projectsWithMigration.length
            )
          : 0;
        return { totalProjects, totalFiles, totalLines, avgReduction, totalTokens };
      },
    }),
    {
      name: 'legacy-mod-store',
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as object) } as ProjectStore;
        merged.projects = merged.projects.map((project) => {
          const normalizedProject = normalizeProjectShape(project);
          normalizedProject.members.forEach((member) => {
            useAuthStore.getState().ensureProjectUser({
              name: member.name,
              email: member.email,
              role: member.role,
            });
          });
          return normalizedProject;
        });
        return merged;
      },
    }
  )
);

useProjectStore.subscribe((state, previousState) => {
  if (state.projects === previousState.projects) return;

  const previousById = new Map(previousState.projects.map((project) => [project.id, project]));
  const nextById = new Map(state.projects.map((project) => [project.id, project]));

  state.projects.forEach((project) => {
    const previous = previousById.get(project.id);
    if (!previous || previous.updatedAt !== project.updatedAt) {
      queueProjectUpsert(project);
    }
  });

  previousState.projects.forEach((project) => {
    if (!nextById.has(project.id)) {
      queueProjectDelete(project.id);
    }
  });
});
