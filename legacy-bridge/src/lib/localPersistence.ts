type StageRole = 'primary' | 'validation';

const LLM_PROVIDERS_KEY = 'legacy-mod-llm-providers';
const STAGE_LLM_CONFIG_KEY = 'legacy-mod-stage-llm-config';
const GIT_SYNC_LOG_KEY = 'legacy-mod-git-sync-log';

export interface LocalLLMProvider {
  id: string;
  project_id: string;
  name: string;
  provider_type: string;
  base_url: string;
  api_key_encrypted: string;
  available_models: string[];
  is_default: boolean;
}

export interface LocalStageLLMConfig {
  id: string;
  project_id: string;
  stage_index: number;
  provider_id: string;
  model_name: string;
  temperature: number;
  max_tokens: number;
  role: StageRole;
}

export interface LocalGitSyncLog {
  id: string;
  project_id: string;
  user_id: string;
  commit_message: string;
  synced_at: string;
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

function readJson<T>(key: string, fallback: T): T {
  const storage = getStorage();
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(key, JSON.stringify(value));
}

function readProviders(): LocalLLMProvider[] {
  return readJson<LocalLLMProvider[]>(LLM_PROVIDERS_KEY, []);
}

function writeProviders(providers: LocalLLMProvider[]): void {
  writeJson(LLM_PROVIDERS_KEY, providers);
}

function readStageConfigs(): LocalStageLLMConfig[] {
  return readJson<LocalStageLLMConfig[]>(STAGE_LLM_CONFIG_KEY, []);
}

function writeStageConfigs(configs: LocalStageLLMConfig[]): void {
  writeJson(STAGE_LLM_CONFIG_KEY, configs);
}

function readGitSyncLogs(): LocalGitSyncLog[] {
  return readJson<LocalGitSyncLog[]>(GIT_SYNC_LOG_KEY, []);
}

function writeGitSyncLogs(logs: LocalGitSyncLog[]): void {
  writeJson(GIT_SYNC_LOG_KEY, logs);
}

export function listLLMProviders(projectId: string): LocalLLMProvider[] {
  return readProviders().filter((provider) => provider.project_id === projectId);
}

export function listStageLLMConfigs(projectId: string): LocalStageLLMConfig[] {
  return readStageConfigs().filter((config) => config.project_id === projectId);
}

export function addLLMProvider(
  projectId: string,
  payload: Omit<LocalLLMProvider, 'id' | 'project_id' | 'is_default'>,
): LocalLLMProvider {
  const providers = readProviders();
  const hasDefaultForProject = providers.some(
    (provider) => provider.project_id === projectId && provider.is_default,
  );

  const created: LocalLLMProvider = {
    ...payload,
    id: crypto.randomUUID(),
    project_id: projectId,
    is_default: !hasDefaultForProject,
  };

  writeProviders([...providers, created]);
  return created;
}

export function deleteLLMProvider(projectId: string, providerId: string): void {
  const providers = readProviders();
  const target = providers.find((provider) => provider.id === providerId && provider.project_id === projectId);
  if (!target) return;

  const remaining = providers.filter((provider) => provider.id !== providerId);
  const projectProviders = remaining.filter((provider) => provider.project_id === projectId);

  if (target.is_default && projectProviders.length > 0) {
    const [nextDefault] = projectProviders;
    if (nextDefault) nextDefault.is_default = true;
  }

  writeProviders(remaining);

  const filteredConfigs = readStageConfigs().filter((config) => config.provider_id !== providerId);
  writeStageConfigs(filteredConfigs);
}

export function setDefaultLLMProvider(projectId: string, providerId: string): void {
  const providers = readProviders();
  const updated = providers.map((provider) => {
    if (provider.project_id !== projectId) return provider;
    return { ...provider, is_default: provider.id === providerId };
  });
  writeProviders(updated);
}

export function upsertStageLLMConfig(
  projectId: string,
  stageIndex: number,
  role: StageRole,
  values: {
    provider_id: string;
    model_name: string;
    temperature?: number;
    max_tokens?: number;
  },
): LocalStageLLMConfig {
  const configs = readStageConfigs();
  const existingIndex = configs.findIndex(
    (config) =>
      config.project_id === projectId &&
      config.stage_index === stageIndex &&
      config.role === role,
  );

  if (existingIndex >= 0) {
    const existing = configs[existingIndex];
    const updated: LocalStageLLMConfig = {
      ...existing,
      provider_id: values.provider_id,
      model_name: values.model_name,
      temperature: values.temperature ?? existing.temperature,
      max_tokens: values.max_tokens ?? existing.max_tokens,
    };
    configs[existingIndex] = updated;
    writeStageConfigs(configs);
    return updated;
  }

  const created: LocalStageLLMConfig = {
    id: crypto.randomUUID(),
    project_id: projectId,
    stage_index: stageIndex,
    provider_id: values.provider_id,
    model_name: values.model_name,
    temperature: values.temperature ?? 0.7,
    max_tokens: values.max_tokens ?? 4096,
    role,
  };

  writeStageConfigs([...configs, created]);
  return created;
}

export function removeStageLLMConfig(configId: string): void {
  const configs = readStageConfigs();
  writeStageConfigs(configs.filter((config) => config.id !== configId));
}

export function getLastGitSync(projectId: string, userId: string): LocalGitSyncLog | null {
  const logs = readGitSyncLogs()
    .filter((entry) => entry.project_id === projectId && entry.user_id === userId)
    .sort((a, b) => new Date(b.synced_at).getTime() - new Date(a.synced_at).getTime());

  return logs[0] ?? null;
}

export function addGitSyncLog(projectId: string, userId: string, commitMessage: string): LocalGitSyncLog {
  const logs = readGitSyncLogs();
  const created: LocalGitSyncLog = {
    id: crypto.randomUUID(),
    project_id: projectId,
    user_id: userId,
    commit_message: commitMessage,
    synced_at: new Date().toISOString(),
  };

  writeGitSyncLogs([...logs, created]);
  return created;
}

export function purgeProjectArtifacts(projectId: string): void {
  const providers = readProviders();
  const removedProviderIds = new Set(
    providers.filter((provider) => provider.project_id === projectId).map((provider) => provider.id),
  );
  const remainingProviders = providers.filter((provider) => provider.project_id !== projectId);
  writeProviders(remainingProviders);

  const configs = readStageConfigs();
  const remainingConfigs = configs.filter(
    (config) => config.project_id !== projectId && !removedProviderIds.has(config.provider_id),
  );
  writeStageConfigs(remainingConfigs);

  const logs = readGitSyncLogs();
  const remainingLogs = logs.filter((entry) => entry.project_id !== projectId);
  writeGitSyncLogs(remainingLogs);
}
