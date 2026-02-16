import React, { useState, useCallback } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TerminalLog } from '@/components/shared/TerminalLog';
import { FileTree } from '@/components/shared/FileTree';
import { FolderGit2, HardDrive, Play, CheckCircle2, Upload, FileText, Trash2 } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { toast } from '@/hooks/use-toast';
import { FolderNode } from '@/types/project';

interface GitHubRepoResponse {
  default_branch?: string;
  full_name?: string;
  html_url?: string;
  description?: string | null;
}

interface GitHubTreeResponse {
  truncated?: boolean;
  tree?: Array<{
    path?: string;
    type?: string;
  }>;
}

function parseGitHubRepoUrl(rawUrl: string): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');
    if (!owner || !repo) return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

function addPathToFolderTree(nodes: FolderNode[], path: string): void {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return;

  let current = nodes;
  parts.forEach((part, index) => {
    const isLeaf = index === parts.length - 1;
    const name = isLeaf ? part : `${part}/`;
    const type: FolderNode['type'] = isLeaf ? 'file' : 'dir';
    let node = current.find((entry) => entry.name === name && entry.type === type);
    if (!node) {
      node = { name, type, children: type === 'dir' ? [] : undefined };
      current.push(node);
    }
    if (type === 'dir') {
      current = node.children || [];
      node.children = current;
    }
  });
}

function sortFolderTree(nodes: FolderNode[]): FolderNode[] {
  return [...nodes]
    .map((node) => ({
      ...node,
      children: node.children ? sortFolderTree(node.children) : undefined,
    }))
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

function buildFolderTreeFromPaths(paths: string[]): FolderNode[] {
  const root: FolderNode[] = [];
  paths.forEach((filePath) => addPathToFolderTree(root, filePath));
  return sortFolderTree(root);
}

function buildRepositoryInventoryDoc(
  repo: { owner: string; name: string; defaultBranch: string; url: string; description?: string | null },
  filePaths: string[],
  truncated: boolean,
): string {
  const topLevelEntries = Array.from(new Set(filePaths.map((path) => path.split('/')[0]).filter(Boolean))).slice(0, 100);
  const samplePaths = filePaths.slice(0, 300);

  return [
    '# Repository Inventory',
    '',
    `- Repository: ${repo.owner}/${repo.name}`,
    `- URL: ${repo.url}`,
    `- Default Branch: ${repo.defaultBranch}`,
    `- Files Indexed: ${filePaths.length}${truncated ? ' (truncated by GitHub API response limit)' : ''}`,
    repo.description ? `- Description: ${repo.description}` : '',
    '',
    '## Top-Level Entries',
    ...topLevelEntries.map((entry) => `- ${entry}`),
    '',
    '## Sample File Paths',
    ...samplePaths.map((entry) => `- ${entry}`),
  ]
    .filter(Boolean)
    .join('\n');
}

export const SetupStage: React.FC = () => {
  const {
    activeProjectId,
    setCodebaseSource,
    addSupportingDocument,
    removeSupportingDocument,
    setStageStatus,
    setStageProgress,
    approveStage,
    addArtifact,
    setFolderStructure,
    logStageFailure,
    getActiveProject,
  } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[0];
  const { notifyStageStarted, notifyStageCompleted, notifyStageFailed } = useStageNotifications();

  const [sourceType, setSourceType] = useState<'git' | 'local'>('git');
  const [path, setPath] = useState('https://github.com/acme/legacy-order-system.git');
  const [logs, setLogs] = useState<string[]>([]);
  const [cloning, setCloning] = useState(false);
  const [cloneComplete, setCloneComplete] = useState(stage?.status === 'completed');
  const [progress, setProgress] = useState(0);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const readFileAsText = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file.'));
      reader.readAsText(file);
    });

  const handleSupportingDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeProjectId) return;
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingDoc(true);
    try {
      const isTextLike = /^text\//.test(file.type) || /\.(md|txt|json|yaml|yml|xml|csv|log)$/i.test(file.name);
      let content = '';
      if (isTextLike) {
        content = await readFileAsText(file);
      } else {
        content = 'Binary document uploaded. Text extraction is not available for this file type in-browser.';
      }

      addSupportingDocument(activeProjectId, {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        content: content.slice(0, 200000),
      });
      addArtifact(activeProjectId, 0, `supporting-document:${file.name}`);
      toast({
        title: 'Document uploaded',
        description: `${file.name} attached to setup context.`,
      });
    } catch (error) {
      toast({
        title: 'Upload failed',
        description: error instanceof Error ? error.message : 'Could not read the selected file.',
        variant: 'destructive',
      });
    } finally {
      setUploadingDoc(false);
      e.target.value = '';
    }
  };

  const handleClone = useCallback(async () => {
    if (!activeProjectId) return;
    const sourcePath = path.trim();
    if (!sourcePath) return;

    const nextLogs: string[] =
      sourceType === 'git'
        ? [
            `git clone ${sourcePath}`,
            'Resolving remote references',
            'Downloading repository metadata',
            'Indexing repository tree',
            'Preparing modernization workspace',
            'Repository acquired successfully',
          ]
        : [
            `Scanning local path: ${sourcePath}`,
            'Indexing source directories',
            'Capturing file inventory',
            'Preparing modernization workspace',
            'Codebase acquired successfully',
          ];

    setLogs(nextLogs);
    setCloneComplete(false);
    setCloning(true);
    setProgress(5);
    setStageProgress(activeProjectId, 0, 5);
    setStageStatus(activeProjectId, 0, 'in-progress');
    notifyStageStarted(0);

    try {
      if (sourceType === 'git') {
        const githubRepo = parseGitHubRepoUrl(sourcePath);
        if (githubRepo) {
          setProgress(15);
          setStageProgress(activeProjectId, 0, 15);

          const repoResponse = await fetch(`https://api.github.com/repos/${githubRepo.owner}/${githubRepo.repo}`);
          if (!repoResponse.ok) {
            throw new Error(`GitHub repository lookup failed (${repoResponse.status}).`);
          }
          const repoData = (await repoResponse.json()) as GitHubRepoResponse;
          const defaultBranch = repoData.default_branch || 'main';

          setProgress(40);
          setStageProgress(activeProjectId, 0, 40);

          const treeResponse = await fetch(
            `https://api.github.com/repos/${githubRepo.owner}/${githubRepo.repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
          );
          if (!treeResponse.ok) {
            throw new Error(`GitHub tree fetch failed (${treeResponse.status}).`);
          }
          const treeData = (await treeResponse.json()) as GitHubTreeResponse;
          const filePaths = (treeData.tree || [])
            .filter((entry) => entry.type === 'blob' && !!entry.path)
            .map((entry) => String(entry.path));

          if (filePaths.length === 0) {
            throw new Error('No files were discovered in this repository tree.');
          }

          const MAX_INDEXED_FILES = 4000;
          const indexedPaths = filePaths.slice(0, MAX_INDEXED_FILES);
          const folderTree = buildFolderTreeFromPaths(indexedPaths);
          setFolderStructure(activeProjectId, folderTree);

          const inventoryDoc = buildRepositoryInventoryDoc(
            {
              owner: githubRepo.owner,
              name: githubRepo.repo,
              defaultBranch,
              url: repoData.html_url || `https://github.com/${githubRepo.owner}/${githubRepo.repo}`,
              description: repoData.description,
            },
            indexedPaths,
            !!treeData.truncated || filePaths.length > MAX_INDEXED_FILES,
          );

          addSupportingDocument(activeProjectId, {
            name: `repo-inventory-${githubRepo.repo}.md`,
            mimeType: 'text/markdown',
            size: inventoryDoc.length,
            content: inventoryDoc.slice(0, 200000),
          });
          addArtifact(activeProjectId, 0, `repository:${githubRepo.owner}/${githubRepo.repo}`);
        } else {
          addArtifact(activeProjectId, 0, 'repository:generic-git-source');
        }
      } else {
        addArtifact(activeProjectId, 0, 'repository:local-source');
      }

      setProgress(100);
      setStageProgress(activeProjectId, 0, 100);
      setCodebaseSource(activeProjectId, sourceType, sourcePath);
      setStageStatus(activeProjectId, 0, 'completed');
      approveStage(activeProjectId, 0, 'approved');
      notifyStageCompleted(0);
      setCloneComplete(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Code acquisition failed.';
      setProgress(0);
      setStageProgress(activeProjectId, 0, 0);
      logStageFailure(activeProjectId, 0, message);
      notifyStageFailed(0, message);
      setLogs((prev) => [...prev, `Error: ${message}`]);
      toast({
        title: 'Code acquisition failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setCloning(false);
    }
  }, [
    activeProjectId,
    sourceType,
    path,
    setStageProgress,
    setCodebaseSource,
    setStageStatus,
    approveStage,
    notifyStageStarted,
    notifyStageCompleted,
    setFolderStructure,
    addSupportingDocument,
    addArtifact,
    logStageFailure,
    notifyStageFailed,
  ]);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-lg font-semibold">Code Acquisition</h2>
        <p className="text-sm text-muted-foreground">Provide the legacy codebase for analysis and modernization.</p>
      </div>
      <StagePromptBanner stageIndex={0} />

      {!cloneComplete && !cloning && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Codebase Source</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                variant={sourceType === 'git' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSourceType('git')}
              >
                <FolderGit2 className="h-4 w-4 mr-1" /> Git Repository
              </Button>
              <Button
                variant={sourceType === 'local' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSourceType('local')}
              >
                <HardDrive className="h-4 w-4 mr-1" /> Local Path
              </Button>
            </div>
            <div>
              <Label className="text-xs">
                {sourceType === 'git' ? 'Repository URL' : 'Filesystem Path'}
              </Label>
              <Input
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder={sourceType === 'git' ? 'https://github.com/...' : '/path/to/codebase'}
                className="mt-1 terminal-font text-sm"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Supporting Document (optional)</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="file"
                  onChange={handleSupportingDocUpload}
                  disabled={uploadingDoc}
                  className="text-xs"
                />
                <Upload className={`h-4 w-4 ${uploadingDoc ? 'animate-pulse text-primary' : 'text-muted-foreground'}`} />
              </div>
              <p className="text-xs text-muted-foreground">
                Upload requirement docs, architecture notes, or migration guides to improve stage context.
              </p>
              {(project?.supportingDocuments || []).length > 0 && (
                <div className="space-y-1 rounded border p-2 bg-muted/20">
                  {(project?.supportingDocuments || []).map((doc) => (
                    <div key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate">{doc.name}</span>
                        <span className="text-muted-foreground">({Math.round(doc.size / 1024)} KB)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => activeProjectId && removeSupportingDocument(activeProjectId, doc.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Button onClick={handleClone} disabled={!path}>
              <Play className="h-4 w-4 mr-1" /> {sourceType === 'git' ? 'Clone Repository' : 'Acquire Codebase'}
            </Button>
          </CardContent>
        </Card>
      )}

      {cloning && (
        <div className="space-y-3">
          <Progress value={progress} className="h-2" />
          <TerminalLog lines={logs} speed={400} />
        </div>
      )}

      {cloneComplete && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-success">
            <CheckCircle2 className="h-5 w-5" />
            <span className="text-sm font-medium">Codebase acquired successfully</span>
          </div>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">File Structure</CardTitle>
            </CardHeader>
            <CardContent>
              <FileTree nodes={(project?.folderStructure || []) as any} />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
