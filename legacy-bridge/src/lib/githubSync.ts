import { CodeFile, flattenFiles } from '@/data/mockFiles';

interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  host: string;
  apiBase: string;
}

interface GitHubRepoResponse {
  default_branch?: string;
}

interface GitHubTreeEntry {
  path?: string;
  type?: string;
  sha?: string;
}

interface GitHubTreeResponse {
  tree?: GitHubTreeEntry[];
}

interface GitHubRefResponse {
  object?: {
    sha?: string;
  };
}

interface GitHubCommitResponse {
  tree?: {
    sha?: string;
  };
}

interface GitHubContentItem {
  type?: string;
  path?: string;
  sha?: string;
  content?: string;
  encoding?: string;
}

interface GitHubContentWriteResponse {
  commit?: {
    sha?: string;
  };
}

function toApiBase(host: string): string {
  const normalized = host.trim().toLowerCase();
  if (!normalized || normalized === 'github.com' || normalized === 'api.github.com') {
    return 'https://api.github.com';
  }
  return `https://${normalized}/api/v3`;
}

function normalizeBranch(branch: string): string {
  return branch.trim().replace(/^refs\/heads\//, '').replace(/^heads\//, '');
}

function parseGitHubRepoUrl(rawUrl: string): ParsedGitHubRepo | null {
  const value = rawUrl.trim();
  if (!value) return null;

  const scpMatch = value.match(/^git@([^:]+):([^/]+)\/(.+?)(?:\.git)?$/i);
  if (scpMatch) {
    const host = scpMatch[1].trim();
    return {
      owner: scpMatch[2].trim(),
      repo: scpMatch[3].trim().replace(/\.git$/i, ''),
      host,
      apiBase: toApiBase(host),
    };
  }

  const ownerRepoMatch = value.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (ownerRepoMatch) {
    const host = 'github.com';
    return {
      owner: ownerRepoMatch[1].trim(),
      repo: ownerRepoMatch[2].trim().replace(/\.git$/i, ''),
      host,
      apiBase: toApiBase(host),
    };
  }

  const hostOwnerRepoMatch = value.match(
    /^(?:https?:\/\/)?([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?:\/repos)?\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:[#/?].*)?$/i,
  );
  if (hostOwnerRepoMatch) {
    const host = hostOwnerRepoMatch[1].trim();
    return {
      owner: hostOwnerRepoMatch[2].trim(),
      repo: hostOwnerRepoMatch[3].trim().replace(/\.git$/i, ''),
      host,
      apiBase: toApiBase(host),
    };
  }

  try {
    const asUrl = value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`;
    const parsed = new URL(asUrl);
    const host = parsed.hostname.trim();
    const segments = parsed.pathname.split('/').filter(Boolean);

    if (host.toLowerCase() === 'api.github.com' && segments[0] === 'repos' && segments.length >= 3) {
      return {
        owner: segments[1].trim(),
        repo: segments[2].trim().replace(/\.git$/i, ''),
        host: 'github.com',
        apiBase: 'https://api.github.com',
      };
    }

    if (segments.length >= 2) {
      return {
        owner: segments[0].trim(),
        repo: segments[1].trim().replace(/\.git$/i, ''),
        host,
        apiBase: toApiBase(host),
      };
    }
  } catch {
    return null;
  }

  return null;
}

function normalizeFilePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .trim();
}

function encodePathSegments(path: string): string {
  return normalizeFilePath(path)
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function resolveAuthHeader(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  const scheme = trimmed.split('.').length === 3 ? 'Bearer' : 'token';
  return `${scheme} ${trimmed}`;
}

function githubHeaders(token: string): HeadersInit {
  const authorization = resolveAuthHeader(token);
  return {
    'Content-Type': 'application/json',
    Accept: 'application/vnd.github+json',
    ...(authorization ? { Authorization: authorization } : {}),
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function repoRefFromPath(path: string): string {
  const match = path.match(/^\/repos\/([^/]+)\/([^/?#]+)/);
  if (!match) return '';
  return `${match[1]}/${match[2]}`;
}

async function githubJson<T>(
  path: string,
  token: string,
  init?: RequestInit,
  apiBase = 'https://api.github.com',
): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...githubHeaders(token),
      ...(init?.headers || {}),
    },
  });

  const text = await response.text();
  let parsed: Record<string, unknown> | undefined;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = undefined;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('GitHub authentication failed (401). Check your token.');
    }
    if (response.status === 403) {
      const reason =
        parsed && typeof parsed.message === 'string'
          ? parsed.message
          : 'Forbidden';
      throw new Error(`GitHub access denied (403): ${reason}`);
    }
    if (response.status === 404 && path.startsWith('/repos/')) {
      const repoRef = repoRefFromPath(path);
      throw new Error(
        `Repository ${repoRef || '(unknown)'} not found or token lacks access. Ensure repository selection and contents permission are granted.`,
      );
    }
    if (response.status === 404 && path === '/user') {
      throw new Error('GitHub auth endpoint not found. Check network access to GitHub API.');
    }
    const apiMessage =
      parsed && typeof parsed.message === 'string'
        ? parsed.message
        : text || 'GitHub request failed.';
    throw new Error(`GitHub API ${response.status}: ${apiMessage}`);
  }

  return (parsed as T) || ({} as T);
}

async function githubFetch(
  path: string,
  token: string,
  init?: RequestInit,
  apiBase = 'https://api.github.com',
): Promise<Response> {
  return fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...githubHeaders(token),
      ...(init?.headers || {}),
    },
  });
}

function decodeBase64Utf8(base64: string): string {
  const normalized = base64.replace(/\n/g, '');
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function isLikelyBinaryPath(path: string): boolean {
  const lower = path.toLowerCase();
  const binaryExtensions = [
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.webp',
    '.bmp',
    '.ico',
    '.pdf',
    '.zip',
    '.tar',
    '.gz',
    '.7z',
    '.jar',
    '.exe',
    '.dll',
    '.so',
    '.bin',
    '.woff',
    '.woff2',
    '.ttf',
    '.eot',
    '.mp3',
    '.mp4',
    '.mov',
    '.avi',
  ];
  return binaryExtensions.some((ext) => lower.endsWith(ext));
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;

  const runWorker = async () => {
    while (true) {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      results[current] = await worker(items[current], current);
    }
  };

  const slots = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, () => runWorker());
  await Promise.all(slots);
  return results;
}

function refPath(branch: string): string {
  const normalized = normalizeBranch(branch);
  const encoded = normalized
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `heads/${encoded}`;
}

function isPatResourceRestriction(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    message.includes('resource not accessible by personal access token') ||
    message.includes('github access denied (403)') ||
    message.includes('github api 403') ||
    message.includes('/rest/git/refs') ||
    message.includes('get-a-reference')
  );
}

function permissionHint(operation: 'pull' | 'push'): string {
  if (operation === 'push') {
    return 'For fine-grained tokens, grant target repository access with "Metadata: Read" and "Contents: Read and write".';
  }
  return 'For fine-grained tokens, grant target repository access with "Metadata: Read" and "Contents: Read".';
}

async function listContentsEntries(
  repo: ParsedGitHubRepo,
  token: string,
  branch: string,
  currentPath: string,
): Promise<GitHubContentItem[]> {
  const suffix = currentPath ? `/${encodePathSegments(currentPath)}` : '';
  const response = await githubJson<GitHubContentItem[] | GitHubContentItem>(
    `/repos/${repo.owner}/${repo.repo}/contents${suffix}?ref=${encodeURIComponent(branch)}`,
    token,
    undefined,
    repo.apiBase,
  );
  if (Array.isArray(response)) return response;
  return [response];
}

async function collectRepositoryFilesViaContents(
  repo: ParsedGitHubRepo,
  token: string,
  branch: string,
  maxFiles: number,
): Promise<{ paths: string[]; totalDiscovered: number }> {
  const queue: string[] = [''];
  const files: string[] = [];
  let discovered = 0;

  while (queue.length > 0 && files.length < maxFiles) {
    const currentPath = queue.shift() || '';
    const entries = await listContentsEntries(repo, token, branch, currentPath);
    for (const entry of entries) {
      if (!entry.path || !entry.type) continue;
      discovered += 1;
      if (entry.type === 'dir') {
        queue.push(entry.path);
        continue;
      }
      if (entry.type !== 'file') continue;
      files.push(normalizeFilePath(entry.path));
      if (files.length >= maxFiles) break;
    }
  }

  return { paths: files, totalDiscovered: discovered };
}

export interface GitHubAuthIdentity {
  login: string;
  name?: string;
}

export async function verifyGitHubAuth(
  token: string,
  repoUrl?: string,
): Promise<GitHubAuthIdentity> {
  const trimmed = token.trim();
  if (!trimmed) throw new Error('GitHub token is required.');

  const parsedRepo = repoUrl ? parseGitHubRepoUrl(repoUrl) : null;
  const apiBase = parsedRepo?.apiBase || 'https://api.github.com';

  const identity = await githubJson<{ login?: string; name?: string }>(
    '/user',
    trimmed,
    undefined,
    apiBase,
  );
  if (!identity.login || !identity.login.trim()) {
    throw new Error('GitHub authentication succeeded but no user identity was returned.');
  }

  if (parsedRepo) {
    await githubJson(
      `/repos/${parsedRepo.owner}/${parsedRepo.repo}`,
      trimmed,
      undefined,
      parsedRepo.apiBase,
    );
  }

  return {
    login: identity.login.trim(),
    name: typeof identity.name === 'string' ? identity.name.trim() || undefined : undefined,
  };
}

export interface PullFromGitHubInput {
  repoUrl: string;
  token: string;
  branch?: string;
  maxFiles?: number;
}

export interface PullFromGitHubResult {
  owner: string;
  repo: string;
  branch: string;
  files: Array<{ path: string; content: string }>;
  skipped: number;
  summary: string;
}

async function pullViaGitDataApi(input: PullFromGitHubInput): Promise<PullFromGitHubResult> {
  const token = input.token.trim();
  if (!token) throw new Error('GitHub token is required.');

  const repo = parseGitHubRepoUrl(input.repoUrl);
  if (!repo) throw new Error('Invalid GitHub repository URL.');

  const repoMeta = await githubJson<GitHubRepoResponse>(
    `/repos/${repo.owner}/${repo.repo}`,
    token,
    undefined,
    repo.apiBase,
  );
  const resolvedBranch = normalizeBranch(input.branch?.trim() || repoMeta.default_branch || 'main');

  const tree = await githubJson<GitHubTreeResponse>(
    `/repos/${repo.owner}/${repo.repo}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`,
    token,
    undefined,
    repo.apiBase,
  );

  const rawBlobs = (tree.tree || []).filter(
    (entry) => entry.type === 'blob' && !!entry.path && !!entry.sha,
  );
  if (rawBlobs.length === 0) {
    throw new Error(`No files found in ${repo.owner}/${repo.repo}@${resolvedBranch}.`);
  }

  const maxFiles = Math.max(1, input.maxFiles || 500);
  const candidateBlobs = rawBlobs
    .filter((entry) => !isLikelyBinaryPath(entry.path as string))
    .slice(0, maxFiles);
  const skippedFromLimit = Math.max(0, rawBlobs.length - candidateBlobs.length);

  const pulled = await mapWithConcurrency(candidateBlobs, 8, async (entry) => {
    const blob = await githubJson<{ content?: string; encoding?: string }>(
      `/repos/${repo.owner}/${repo.repo}/git/blobs/${entry.sha}`,
      token,
      undefined,
      repo.apiBase,
    );
    if (blob.encoding !== 'base64' || typeof blob.content !== 'string') return null;
    const decoded = decodeBase64Utf8(blob.content);
    if (decoded.includes('\u0000')) return null;
    return {
      path: normalizeFilePath(entry.path as string),
      content: decoded,
    };
  });

  const files = pulled.filter((entry): entry is { path: string; content: string } => !!entry);
  const skippedBinary = candidateBlobs.length - files.length;
  const skipped = skippedFromLimit + skippedBinary;

  if (files.length === 0) {
    throw new Error('No text files were pulled from GitHub.');
  }

  return {
    owner: repo.owner,
    repo: repo.repo,
    branch: resolvedBranch,
    files,
    skipped,
    summary: `Pulled ${files.length} file(s) from ${repo.owner}/${repo.repo}@${resolvedBranch}${
      skipped > 0 ? ` (skipped ${skipped})` : ''
    } via git-tree API.`,
  };
}

async function pullViaContentsApi(input: PullFromGitHubInput): Promise<PullFromGitHubResult> {
  const token = input.token.trim();
  if (!token) throw new Error('GitHub token is required.');

  const repo = parseGitHubRepoUrl(input.repoUrl);
  if (!repo) throw new Error('Invalid GitHub repository URL.');

  const repoMeta = await githubJson<GitHubRepoResponse>(
    `/repos/${repo.owner}/${repo.repo}`,
    token,
    undefined,
    repo.apiBase,
  );
  const resolvedBranch = normalizeBranch(input.branch?.trim() || repoMeta.default_branch || 'main');
  const maxFiles = Math.max(1, input.maxFiles || 500);

  const { paths, totalDiscovered } = await collectRepositoryFilesViaContents(
    repo,
    token,
    resolvedBranch,
    maxFiles,
  );

  const candidates = paths.filter((path) => !isLikelyBinaryPath(path));
  const skippedFromBinary = paths.length - candidates.length;
  const skippedFromLimit = Math.max(0, totalDiscovered - paths.length);

  const pulled = await mapWithConcurrency(candidates, 8, async (path) => {
    const endpoint = `/repos/${repo.owner}/${repo.repo}/contents/${encodePathSegments(path)}?ref=${encodeURIComponent(resolvedBranch)}`;
    const response = await githubFetch(
      endpoint,
      token,
      {
        headers: {
          Accept: 'application/vnd.github.raw+json',
        },
      },
      repo.apiBase,
    );

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`GitHub API ${response.status}: ${text || `Failed to read ${path}`}`);
    }

    const content = await response.text();
    if (content.includes('\u0000')) return null;
    return { path, content };
  });

  const files = pulled.filter((entry): entry is { path: string; content: string } => !!entry);
  const skipped = skippedFromBinary + skippedFromLimit + (candidates.length - files.length);

  if (files.length === 0) {
    throw new Error('No text files were pulled from GitHub.');
  }

  return {
    owner: repo.owner,
    repo: repo.repo,
    branch: resolvedBranch,
    files,
    skipped,
    summary: `Pulled ${files.length} file(s) from ${repo.owner}/${repo.repo}@${resolvedBranch}${
      skipped > 0 ? ` (skipped ${skipped})` : ''
    } via contents API.`,
  };
}

export async function pullFilesFromGitHub(
  input: PullFromGitHubInput,
): Promise<PullFromGitHubResult> {
  try {
    return await pullViaGitDataApi(input);
  } catch (error) {
    if (!isPatResourceRestriction(error)) throw error;
    try {
      return await pullViaContentsApi(input);
    } catch (fallbackError) {
      const message = fallbackError instanceof Error ? fallbackError.message : String(fallbackError || '');
      throw new Error(`${message} ${permissionHint('pull')}`);
    }
  }
}

export interface PushToGitHubInput {
  repoUrl: string;
  token: string;
  files: CodeFile[];
  branch?: string;
  commitMessage: string;
}

export interface PushToGitHubResult {
  owner: string;
  repo: string;
  branch: string;
  commitHash: string;
  changedFiles: number;
  deletedFiles: number;
  summary: string;
}

async function pushViaGitDataApi(input: PushToGitHubInput): Promise<PushToGitHubResult> {
  const token = input.token.trim();
  if (!token) throw new Error('GitHub token is required.');

  const repo = parseGitHubRepoUrl(input.repoUrl);
  if (!repo) throw new Error('Invalid GitHub repository URL.');

  const commitMessage = input.commitMessage.trim();
  if (!commitMessage) throw new Error('Commit message is required for push.');

  const repoMeta = await githubJson<GitHubRepoResponse>(
    `/repos/${repo.owner}/${repo.repo}`,
    token,
    undefined,
    repo.apiBase,
  );
  const defaultBranch = normalizeBranch(repoMeta.default_branch || 'main');
  const resolvedBranch = normalizeBranch(input.branch?.trim() || defaultBranch);

  const refResponse = await githubFetch(
    `/repos/${repo.owner}/${repo.repo}/git/ref/${refPath(resolvedBranch)}`,
    token,
    undefined,
    repo.apiBase,
  );

  let headSha = '';
  if (refResponse.ok) {
    const parsed = (await refResponse.json()) as GitHubRefResponse;
    headSha = parsed.object?.sha || '';
  } else if (refResponse.status === 404) {
    const defaultRef = await githubJson<GitHubRefResponse>(
      `/repos/${repo.owner}/${repo.repo}/git/ref/${refPath(defaultBranch)}`,
      token,
      undefined,
      repo.apiBase,
    );
    const baseSha = defaultRef.object?.sha || '';
    if (!baseSha) throw new Error('Unable to resolve default branch head.');

    const created = await githubJson<GitHubRefResponse>(
      `/repos/${repo.owner}/${repo.repo}/git/refs`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: `refs/heads/${resolvedBranch}`,
          sha: baseSha,
        }),
      },
      repo.apiBase,
    );
    headSha = created.object?.sha || '';
  } else {
    const text = await refResponse.text();
    throw new Error(`GitHub API ${refResponse.status}: ${text || 'Unable to resolve branch.'}`);
  }

  if (!headSha) {
    throw new Error(`Unable to resolve branch head for ${resolvedBranch}.`);
  }

  const commit = await githubJson<GitHubCommitResponse>(
    `/repos/${repo.owner}/${repo.repo}/git/commits/${headSha}`,
    token,
    undefined,
    repo.apiBase,
  );
  const baseTreeSha = commit.tree?.sha || '';
  if (!baseTreeSha) throw new Error('Unable to resolve base tree for push.');

  const existingTree = await githubJson<GitHubTreeResponse>(
    `/repos/${repo.owner}/${repo.repo}/git/trees/${baseTreeSha}?recursive=1`,
    token,
    undefined,
    repo.apiBase,
  );

  const existingMap = new Map<string, string>();
  (existingTree.tree || []).forEach((entry) => {
    if (entry.type === 'blob' && entry.path && entry.sha) {
      existingMap.set(normalizeFilePath(entry.path), entry.sha);
    }
  });

  const flattened = flattenFiles(input.files)
    .filter((file) => file.type === 'file' && typeof file.path === 'string' && typeof file.content === 'string')
    .map((file) => ({
      path: normalizeFilePath(file.path),
      content: file.content || '',
    }))
    .filter((file) => !!file.path);

  if (flattened.length === 0) {
    throw new Error('No modernized files available to push.');
  }

  const deduped = new Map<string, string>();
  flattened.forEach((file) => {
    deduped.set(file.path, file.content);
  });
  const localFiles = [...deduped.entries()].map(([path, content]) => ({ path, content }));

  const blobs = await mapWithConcurrency(localFiles, 8, async (file) => {
    const blob = await githubJson<{ sha?: string }>(
      `/repos/${repo.owner}/${repo.repo}/git/blobs`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          content: file.content,
          encoding: 'utf-8',
        }),
      },
      repo.apiBase,
    );
    const sha = blob.sha || '';
    if (!sha) throw new Error(`Failed to create blob for ${file.path}.`);
    return { path: file.path, sha };
  });

  const localPathSet = new Set(blobs.map((blob) => blob.path));
  const changedEntries = blobs
    .filter((blob) => existingMap.get(blob.path) !== blob.sha)
    .map((blob) => ({
      path: blob.path,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    }));

  const deletedEntries = [...existingMap.keys()]
    .filter((path) => !localPathSet.has(path))
    .map((path) => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: null as null,
    }));

  if (changedEntries.length === 0 && deletedEntries.length === 0) {
    return {
      owner: repo.owner,
      repo: repo.repo,
      branch: resolvedBranch,
      commitHash: headSha,
      changedFiles: 0,
      deletedFiles: 0,
      summary: `No changes detected for ${repo.owner}/${repo.repo}@${resolvedBranch}.`,
    };
  }

  const nextTree = await githubJson<{ sha?: string }>(
    `/repos/${repo.owner}/${repo.repo}/git/trees`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: [...changedEntries, ...deletedEntries],
      }),
    },
    repo.apiBase,
  );
  const nextTreeSha = nextTree.sha || '';
  if (!nextTreeSha) throw new Error('Failed to create git tree.');

  const createdCommit = await githubJson<{ sha?: string }>(
    `/repos/${repo.owner}/${repo.repo}/git/commits`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        message: commitMessage,
        tree: nextTreeSha,
        parents: [headSha],
      }),
    },
    repo.apiBase,
  );
  const nextCommitSha = createdCommit.sha || '';
  if (!nextCommitSha) throw new Error('Failed to create git commit.');

  await githubJson(
    `/repos/${repo.owner}/${repo.repo}/git/refs/${refPath(resolvedBranch)}`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({
        sha: nextCommitSha,
        force: false,
      }),
    },
    repo.apiBase,
  );

  return {
    owner: repo.owner,
    repo: repo.repo,
    branch: resolvedBranch,
    commitHash: nextCommitSha,
    changedFiles: changedEntries.length,
    deletedFiles: deletedEntries.length,
    summary: `Pushed ${changedEntries.length} changed file(s) and ${deletedEntries.length} deletion(s) to ${repo.owner}/${repo.repo}@${resolvedBranch} (${nextCommitSha.slice(0, 7)}).`,
  };
}

async function pushViaContentsApi(input: PushToGitHubInput): Promise<PushToGitHubResult> {
  const token = input.token.trim();
  if (!token) throw new Error('GitHub token is required.');

  const repo = parseGitHubRepoUrl(input.repoUrl);
  if (!repo) throw new Error('Invalid GitHub repository URL.');

  const commitMessage = input.commitMessage.trim();
  if (!commitMessage) throw new Error('Commit message is required for push.');

  const repoMeta = await githubJson<GitHubRepoResponse>(
    `/repos/${repo.owner}/${repo.repo}`,
    token,
    undefined,
    repo.apiBase,
  );
  const resolvedBranch = normalizeBranch(input.branch?.trim() || repoMeta.default_branch || 'main');

  const flattened = flattenFiles(input.files)
    .filter((file) => file.type === 'file' && typeof file.path === 'string' && typeof file.content === 'string')
    .map((file) => ({
      path: normalizeFilePath(file.path),
      content: file.content || '',
    }))
    .filter((file) => !!file.path);

  if (flattened.length === 0) {
    throw new Error('No modernized files available to push.');
  }

  const deduped = new Map<string, string>();
  flattened.forEach((file) => {
    deduped.set(file.path, file.content);
  });
  const localFiles = [...deduped.entries()].map(([path, content]) => ({ path, content }));

  let changedFiles = 0;
  let unchangedFiles = 0;
  let lastCommitSha = '';

  for (const file of localFiles) {
    const filePath = `/repos/${repo.owner}/${repo.repo}/contents/${encodePathSegments(file.path)}`;
    const readPath = `${filePath}?ref=${encodeURIComponent(resolvedBranch)}`;

    let existingSha: string | undefined;
    let remoteContent: string | undefined;

    const readResponse = await githubFetch(readPath, token, undefined, repo.apiBase);
    if (readResponse.ok) {
      const existing = (await readResponse.json()) as GitHubContentItem;
      existingSha = existing.sha;
      if (existing.encoding === 'base64' && typeof existing.content === 'string') {
        remoteContent = decodeBase64Utf8(existing.content);
      }
    } else if (readResponse.status !== 404) {
      const text = await readResponse.text();
      throw new Error(`GitHub API ${readResponse.status}: ${text || `Failed to read ${file.path}`}`);
    }

    if (remoteContent !== undefined && remoteContent === file.content) {
      unchangedFiles += 1;
      continue;
    }

    try {
      const payload: Record<string, unknown> = {
        message: commitMessage,
        content: encodeBase64Utf8(file.content),
        branch: resolvedBranch,
      };
      if (existingSha) payload.sha = existingSha;

      const writeResult = await githubJson<GitHubContentWriteResponse>(
        filePath,
        token,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
        repo.apiBase,
      );

      const commitSha = writeResult.commit?.sha;
      if (commitSha) lastCommitSha = commitSha;
      changedFiles += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || '');
      if (message.toLowerCase().includes('content is unchanged')) {
        unchangedFiles += 1;
        continue;
      }
      throw error;
    }
  }

  if (changedFiles === 0) {
    return {
      owner: repo.owner,
      repo: repo.repo,
      branch: resolvedBranch,
      commitHash: lastCommitSha,
      changedFiles: 0,
      deletedFiles: 0,
      summary: `No changes detected for ${repo.owner}/${repo.repo}@${resolvedBranch}.`,
    };
  }

  return {
    owner: repo.owner,
    repo: repo.repo,
    branch: resolvedBranch,
    commitHash: lastCommitSha,
    changedFiles,
    deletedFiles: 0,
    summary: `Pushed ${changedFiles} file(s) to ${repo.owner}/${repo.repo}@${resolvedBranch} via contents API${
      unchangedFiles > 0 ? ` (${unchangedFiles} unchanged skipped)` : ''
    }${lastCommitSha ? ` (${lastCommitSha.slice(0, 7)})` : ''}.`,
  };
}

export async function pushFilesToGitHub(
  input: PushToGitHubInput,
): Promise<PushToGitHubResult> {
  try {
    return await pushViaGitDataApi(input);
  } catch (error) {
    if (!isPatResourceRestriction(error)) throw error;
    try {
      return await pushViaContentsApi(input);
    } catch (fallbackError) {
      const message = fallbackError instanceof Error ? fallbackError.message : String(fallbackError || '');
      throw new Error(`${message} ${permissionHint('push')}`);
    }
  }
}
