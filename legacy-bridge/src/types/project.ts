import type { CodeFile } from '@/data/mockFiles';

export type StageStatus = 'locked' | 'pending' | 'in-progress' | 'completed' | 'failed';
export type Severity = 'critical' | 'warning' | 'info';
export type ApprovalAction = 'approved' | 'rejected' | 'rerun' | 'skipped' | 'prompt_edited' | 'failed';
export type ProjectRole = 'sme' | 'developer' | 'architect';
export type ApproverRole = 'sme' | 'architect';

export const ROLE_LABELS: Record<ProjectRole, string> = {
  sme: 'SME',
  developer: 'Developer',
  architect: 'Architect',
};

export const LLM_PROVIDERS = [
  { id: 'openai-gpt4', label: 'OpenAI GPT-4', provider: 'OpenAI' },
  { id: 'openai-gpt4o', label: 'OpenAI GPT-4o', provider: 'OpenAI' },
  { id: 'claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', provider: 'Anthropic' },
  { id: 'claude-3-opus', label: 'Claude 3 Opus', provider: 'Anthropic' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', provider: 'Google' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'Google' },
] as const;

export interface CustomLLMModel {
  id: string;
  label: string;
  provider: string;
  apiKey: string;
  endpoint?: string;
  addedAt: string;
}

// Which role approves which stages
export const STAGE_APPROVER: Record<number, ApproverRole> = {
  0: 'sme',       // Setup
  1: 'sme',       // Intent Extraction (documentation)
  2: 'sme',       // Behavior Lock-in (documentation)
  3: 'architect', // Business Capability Map (design)
  4: 'architect', // Modernization Approach (design)
  5: 'architect', // CoCreate (design)
  6: 'sme',       // Parallel Run
  7: 'architect', // Continuous Modernization
};

export interface ProjectMember {
  id: string;
  name: string;
  email: string;
  role: ProjectRole;
  addedAt: string;
}

export interface ApprovalEntry {
  action: ApprovalAction;
  timestamp: string;
  user: string;
  comment: string;
  role?: ProjectRole;
  autoApproved?: boolean;
}

export interface ValidationFinding {
  id: string;
  category: string;
  severity: Severity;
  message: string;
  codeLocation?: string;
  lineNumber?: number;
}

export interface ValidationResult {
  confidenceScore: number;
  findings: ValidationFinding[];
  timestamp: string;
}

export interface BddTestResult {
  name: string;
  status: 'pass' | 'fail';
  duration: number;
  error?: string;
}

export interface StageState {
  id: number;
  name: string;
  key: string;
  status: StageStatus;
  progress: number;
  approved: boolean;
  approvalHistory: ApprovalEntry[];
  validationResult?: ValidationResult;
  artifacts: string[];
  draftData?: Record<string, unknown>;
  pendingApprovalSince?: string; // ISO timestamp when approval was requested
}

export interface ProjectSettings {
  primaryAiModel: string;
  validationAiModel: string;
  bddFramework: string;
  testTimeout: number;
  confidenceThreshold: number;
}

export interface ProjectMetrics {
  filesProcessed: number;
  linesAnalyzed: number;
  linesAfterMigration: number;
  tokensUsed: number;
}

export interface FolderNode {
  name: string;
  type: 'dir' | 'file';
  children?: FolderNode[];
}

export interface PromptHistoryEntry {
  prompt: string;
  timestamp: string;
  changedBy: string;
}

export interface SupportingDocument {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  content: string;
  uploadedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  currentStage: number;
  stages: StageState[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  codebaseSource?: { type: 'git' | 'local'; path: string };
  supportingDocuments?: SupportingDocument[];
  settings: ProjectSettings;
  taskConfig: Record<string, boolean>;
  completed: boolean;
  members: ProjectMember[];
  metrics: ProjectMetrics;
  folderStructure?: FolderNode[];
  stagePrompts: Record<number, string>;
  promptHistory: Record<number, PromptHistoryEntry[]>;
  appliedTemplate?: string;
  customModels?: CustomLLMModel[];
  modernizedFiles?: CodeFile[];
}

export const DEFAULT_STAGE_PROMPTS: Record<number, string> = {
  0: '',
  1: '',
  2: '',
  3: '',
  4: '',
  5: '',
  6: '',
  7: '',
};

export const STAGE_NAMES = [
  'Setup',
  'Intent Extraction',
  'Behavior Lock-in',
  'Business Capability Map',
  'Modernization Approach',
  'CoCreate',
  'Parallel Run',
  'Continuous Modernization',
] as const;

export const STAGE_KEYS = [
  'setup',
  'intent-extraction',
  'behavior-lockin',
  'business-capability-map',
  'modernization-approach',
  'cocreate',
  'parallel-run',
  'continuous-modernization',
] as const;

export function createDefaultStages(): StageState[] {
  return STAGE_NAMES.map((name, i) => ({
    id: i,
    name,
    key: STAGE_KEYS[i],
    status: i === 0 ? 'pending' : 'locked',
    progress: 0,
    approved: false,
    approvalHistory: [],
    artifacts: [],
  }));
}

export function createDefaultSettings(): ProjectSettings {
  return {
    primaryAiModel: 'openai-gpt4o',
    validationAiModel: 'claude-3.5-sonnet',
    bddFramework: 'cucumber',
    testTimeout: 30,
    confidenceThreshold: 75,
  };
}

export const DEFAULT_FOLDER_STRUCTURE: FolderNode[] = [
  { name: 'docs/', type: 'dir', children: [
    { name: 'requirements/', type: 'dir', children: [] },
    { name: 'architecture/', type: 'dir', children: [] },
    { name: 'bdd-specs/', type: 'dir', children: [] },
  ]},
  { name: 'legacy/', type: 'dir', children: [
    { name: 'source/', type: 'dir', children: [] },
    { name: 'analysis/', type: 'dir', children: [] },
  ]},
  { name: 'modernized/', type: 'dir', children: [
    { name: 'services/', type: 'dir', children: [] },
    { name: 'infrastructure/', type: 'dir', children: [] },
    { name: 'tests/', type: 'dir', children: [] },
  ]},
  { name: 'reports/', type: 'dir', children: [
    { name: 'validation/', type: 'dir', children: [] },
    { name: 'traceability/', type: 'dir', children: [] },
  ]},
];
