import {
  createDefaultSettings,
  createDefaultStages,
  DEFAULT_FOLDER_STRUCTURE,
  DEFAULT_STAGE_PROMPTS,
  type FolderNode,
  type Project,
  type ProjectMember,
  type ProjectMetrics,
  type ProjectSettings,
  type ProjectRole,
  type SupportingDocument,
  type PromptHistoryEntry,
  type CustomLLMModel,
} from '@/types/project';
import type { CodeFile } from '@/data/mockFiles';

const DEFAULT_PLATFORM_API_URL = 'http://localhost:8787';
const REQUEST_TIMEOUT_MS = 15000;

export const PLATFORM_API_URL =
  ((import.meta.env.VITE_PLATFORM_API_URL as string | undefined)?.trim() || DEFAULT_PLATFORM_API_URL).replace(/\/$/, '');

export interface PlatformApiUser {
  id: string;
  email: string;
  username: string;
  role: 'admin' | 'sme' | 'developer' | 'architect';
  authMode: 'otp' | 'both';
  createdAt: string;
}

export class PlatformApiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'PlatformApiError';
    this.status = status;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${PLATFORM_API_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function normalizeUser(raw: unknown): PlatformApiUser | null {
  if (!isObject(raw)) return null;
  const role = raw.role;
  const authMode = raw.authMode;
  if (
    (role !== 'admin' && role !== 'sme' && role !== 'developer' && role !== 'architect') ||
    (authMode !== 'otp' && authMode !== 'both')
  ) {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id : '';
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  if (!id || !email) return null;
  return {
    id,
    email,
    username: typeof raw.username === 'string' && raw.username.trim() ? raw.username : email.split('@')[0] || 'User',
    role,
    authMode,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
  };
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(toUrl(path), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });

    let payload: unknown = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      payload = await response.json();
    } else {
      const text = await response.text();
      payload = text ? { error: text } : {};
    }

    if (!response.ok) {
      const message =
        (isObject(payload) && typeof payload.error === 'string' && payload.error) ||
        `Platform API ${response.status}`;
      throw new PlatformApiError(message, response.status);
    }

    return payload as T;
  } catch (error) {
    if (error instanceof PlatformApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new PlatformApiError('Platform API request timed out.');
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeProjectMembers(raw: unknown): ProjectMember[] {
  if (!Array.isArray(raw)) return [];
  const byEmail = new Map<string, ProjectMember>();
  raw.forEach((entry) => {
    if (!isObject(entry)) return;
    const email = typeof entry.email === 'string' ? entry.email.trim().toLowerCase() : '';
    if (!email) return;
    const role = entry.role;
    const normalizedRole: ProjectRole =
      role === 'sme' || role === 'architect' || role === 'developer' ? role : 'developer';
    const current = byEmail.get(email);
    byEmail.set(email, {
      id:
        (typeof entry.id === 'string' && entry.id) ||
        current?.id ||
        crypto.randomUUID(),
      name:
        (typeof entry.name === 'string' && entry.name.trim()) ||
        current?.name ||
        email.split('@')[0] ||
        'Member',
      email,
      role: normalizedRole,
      addedAt:
        (typeof entry.addedAt === 'string' && entry.addedAt) ||
        current?.addedAt ||
        new Date().toISOString(),
    });
  });
  return [...byEmail.values()];
}

function normalizeMetrics(raw: unknown): ProjectMetrics {
  const source = isObject(raw) ? raw : {};
  return {
    filesProcessed: Number(source.filesProcessed || 0) || 0,
    linesAnalyzed: Number(source.linesAnalyzed || 0) || 0,
    linesAfterMigration: Number(source.linesAfterMigration || 0) || 0,
    tokensUsed: Number(source.tokensUsed || 0) || 0,
  };
}

function normalizeSettings(raw: unknown): ProjectSettings {
  const settings = {
    ...createDefaultSettings(),
    ...(isObject(raw) ? raw : {}),
  } as ProjectSettings;

  if (settings.primaryAiModel === settings.validationAiModel) {
    settings.validationAiModel = createDefaultSettings().validationAiModel;
    if (settings.validationAiModel === settings.primaryAiModel) {
      settings.validationAiModel = '';
    }
  }
  return settings;
}

function normalizeStages(raw: unknown) {
  const fallback = createDefaultStages();
  const source = Array.isArray(raw) ? raw : [];
  return fallback.map((stage, index) => {
    const current = isObject(source[index]) ? source[index] : {};
    return {
      ...stage,
      ...current,
      id: index,
      name: stage.name,
      key: stage.key,
      approvalHistory: Array.isArray(current.approvalHistory) ? current.approvalHistory : [],
      artifacts: Array.isArray(current.artifacts) ? current.artifacts : [],
    };
  });
}

function normalizePromptHistory(raw: unknown): Record<number, PromptHistoryEntry[]> {
  if (!isObject(raw)) return {};
  const result: Record<number, PromptHistoryEntry[]> = {};
  Object.entries(raw).forEach(([key, value]) => {
    const index = Number(key);
    if (Number.isNaN(index) || !Array.isArray(value)) return;
    result[index] = value.filter((entry): entry is PromptHistoryEntry => {
      return (
        isObject(entry) &&
        typeof entry.prompt === 'string' &&
        typeof entry.timestamp === 'string' &&
        typeof entry.changedBy === 'string'
      );
    });
  });
  return result;
}

function normalizeFolderStructure(raw: unknown): FolderNode[] {
  if (!Array.isArray(raw)) return DEFAULT_FOLDER_STRUCTURE;
  return raw as FolderNode[];
}

function normalizeSupportingDocuments(raw: unknown): SupportingDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw as SupportingDocument[];
}

function normalizeCustomModels(raw: unknown): CustomLLMModel[] {
  if (!Array.isArray(raw)) return [];
  return raw as CustomLLMModel[];
}

function normalizeModernizedFiles(raw: unknown): CodeFile[] {
  if (!Array.isArray(raw)) return [];
  return raw as CodeFile[];
}

export function normalizeProject(raw: unknown): Project | null {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const name = typeof raw.name === 'string' ? raw.name : '';
  if (!id || !name.trim()) return null;

  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString();
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;

  return {
    id,
    name: name.trim(),
    description: typeof raw.description === 'string' ? raw.description : '',
    createdBy: typeof raw.createdBy === 'string' && raw.createdBy ? raw.createdBy : 'Current User',
    createdAt,
    updatedAt,
    currentStage: Number(raw.currentStage || 0) || 0,
    completed: Boolean(raw.completed),
    stages: normalizeStages(raw.stages),
    settings: normalizeSettings(raw.settings),
    taskConfig: isObject(raw.taskConfig) ? (raw.taskConfig as Record<string, boolean>) : {},
    stagePrompts: {
      ...DEFAULT_STAGE_PROMPTS,
      ...(isObject(raw.stagePrompts) ? (raw.stagePrompts as Record<number, string>) : {}),
    },
    promptHistory: normalizePromptHistory(raw.promptHistory),
    members: normalizeProjectMembers(raw.members),
    metrics: normalizeMetrics(raw.metrics),
    codebaseSource: isObject(raw.codebaseSource)
      ? {
          type: raw.codebaseSource.type === 'git' ? 'git' : 'local',
          path: typeof raw.codebaseSource.path === 'string' ? raw.codebaseSource.path : '',
        }
      : undefined,
    supportingDocuments: normalizeSupportingDocuments(raw.supportingDocuments),
    folderStructure: normalizeFolderStructure(raw.folderStructure),
    appliedTemplate: typeof raw.appliedTemplate === 'string' ? raw.appliedTemplate : undefined,
    customModels: normalizeCustomModels(raw.customModels),
    modernizedFiles: normalizeModernizedFiles(raw.modernizedFiles),
  };
}

export function serializeProject(project: Project): Record<string, unknown> {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    currentStage: project.currentStage,
    stages: project.stages,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    createdBy: project.createdBy,
    codebaseSource: project.codebaseSource || null,
    supportingDocuments: project.supportingDocuments || [],
    settings: project.settings,
    taskConfig: project.taskConfig,
    completed: project.completed,
    members: project.members || [],
    metrics: project.metrics,
    folderStructure: project.folderStructure || DEFAULT_FOLDER_STRUCTURE,
    stagePrompts: project.stagePrompts,
    promptHistory: project.promptHistory,
    appliedTemplate: project.appliedTemplate || null,
    customModels: project.customModels || [],
    modernizedFiles: project.modernizedFiles || [],
  };
}

export function isPlatformApiError(error: unknown): error is PlatformApiError {
  return error instanceof PlatformApiError;
}

export function getPlatformApiErrorMessage(error: unknown, fallback = 'Platform API request failed.'): string {
  if (error instanceof PlatformApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export async function platformSignInWithPassword(email: string, password: string): Promise<PlatformApiUser> {
  const payload = await requestJson<{ user: unknown }>('/api/auth/password/signin', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const user = normalizeUser(payload.user);
  if (!user) throw new PlatformApiError('Invalid sign-in response from Platform API.');
  return user;
}

export async function platformRequestOtp(email: string): Promise<{ debugCode?: string }> {
  const payload = await requestJson<{ debugCode?: string }>('/api/auth/otp/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  return payload;
}

export async function platformVerifyOtp(email: string, otp: string): Promise<PlatformApiUser> {
  const payload = await requestJson<{ user: unknown }>('/api/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify({ email, otp }),
  });
  const user = normalizeUser(payload.user);
  if (!user) throw new PlatformApiError('Invalid OTP response from Platform API.');
  return user;
}

export async function platformListUsers(): Promise<PlatformApiUser[]> {
  const payload = await requestJson<{ users?: unknown[] }>('/api/users');
  return (payload.users || [])
    .map((entry) => normalizeUser(entry))
    .filter((entry): entry is PlatformApiUser => !!entry);
}

export async function platformInviteUser(input: {
  email: string;
  username?: string;
  role?: PlatformApiUser['role'];
}): Promise<{ user: PlatformApiUser; tempPassword?: string }> {
  const payload = await requestJson<{ user: unknown; tempPassword?: string }>('/api/users/invite', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const user = normalizeUser(payload.user);
  if (!user) throw new PlatformApiError('Invalid invite response from Platform API.');
  return { user, tempPassword: payload.tempPassword };
}

export async function platformUpdateUser(
  userId: string,
  updates: { username?: string; role?: PlatformApiUser['role'] },
): Promise<{ user: PlatformApiUser }> {
  const payload = await requestJson<{ user: unknown }>(`/api/users/${userId}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  const user = normalizeUser(payload.user);
  if (!user) throw new PlatformApiError('Invalid user update response from Platform API.');
  return { user };
}

export async function platformDeleteUser(userId: string): Promise<{ removedEmail?: string }> {
  return requestJson<{ removedEmail?: string }>(`/api/users/${userId}`, {
    method: 'DELETE',
  });
}

export async function platformListProjects(memberEmail?: string): Promise<Project[]> {
  const query = memberEmail ? `?memberEmail=${encodeURIComponent(memberEmail.trim().toLowerCase())}` : '';
  const payload = await requestJson<{ projects?: unknown[] }>(`/api/projects${query}`);
  return (payload.projects || [])
    .map((project) => normalizeProject(project))
    .filter((project): project is Project => !!project);
}

export async function platformUpsertProjectState(project: Project): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/projects/${project.id}/state`, {
    method: 'PUT',
    body: JSON.stringify(serializeProject(project)),
  });
}

export async function platformDeleteProject(projectId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/projects/${projectId}`, { method: 'DELETE' });
}

export async function platformUpsertProjectMember(projectId: string, member: ProjectMember): Promise<void> {
  await requestJson<{ member: unknown }>(`/api/projects/${projectId}/members`, {
    method: 'POST',
    body: JSON.stringify({
      name: member.name,
      email: member.email,
      role: member.role,
    }),
  });
}

export async function platformDeleteProjectMember(projectId: string, memberId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/projects/${projectId}/members/${memberId}`, {
    method: 'DELETE',
  });
}

export async function platformPatchProjectMetrics(projectId: string, metrics: Partial<ProjectMetrics>): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/projects/${projectId}/metrics`, {
    method: 'PATCH',
    body: JSON.stringify(metrics),
  });
}
