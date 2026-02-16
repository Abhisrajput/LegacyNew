import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { STAGE_NAMES, ROLE_LABELS } from '@/types/project';
import { CodeFile, flattenFiles, totalLines, totalSize } from '@/data/mockFiles';
import { generateProjectReport } from '@/utils/pdfReport';

import { FileDiffIndicator } from '@/components/shared/FileDiffIndicator';
import {
  FileText, Code2, TrendingDown, Cpu, Users, FolderGit2,
  Download, Eye, ChevronRight, ChevronDown, File, Folder,
  Clock, CheckCircle2, BarChart3, FileDown,
} from 'lucide-react';

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatNumber = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

// Recursive file tree with preview/download
const FileNode: React.FC<{
  node: CodeFile;
  depth: number;
  onPreview: (f: CodeFile) => void;
}> = ({ node, depth, onPreview }) => {
  const [open, setOpen] = useState(depth < 1);

  if (node.type === 'dir') {
    return (
      <div>
        <button
          className="flex items-center gap-1.5 py-1 px-1.5 rounded w-full text-left text-sm hover:bg-accent/50 transition-colors"
          style={{ paddingLeft: depth * 18 + 4 }}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
          <Folder className="h-4 w-4 text-primary" />
          <span className="font-mono text-xs">{node.name}</span>
        </button>
        {open && node.children?.map((child, i) => (
          <FileNode key={i} node={child} depth={depth + 1} onPreview={onPreview} />
        ))}
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-1.5 py-1 px-1.5 rounded text-sm hover:bg-accent/50 transition-colors group"
      style={{ paddingLeft: depth * 18 + 4 }}
    >
      <span className="w-3.5" />
      <File className="h-4 w-4 text-muted-foreground shrink-0" />
      <span className="font-mono text-xs flex-1 truncate">{node.name}</span>
      <span className="text-[10px] text-muted-foreground mr-2">{node.lines} lines</span>
      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => onPreview(node)}>
          <Eye className="h-3 w-3" />
        </Button>
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => downloadFile(node)}>
          <Download className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
};

function downloadFile(file: CodeFile) {
  if (!file.content) return;
  const blob = new Blob([file.content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadAllFiles(files: CodeFile[], prefix: string) {
  const flat = flattenFiles(files);
  // Download as a combined text file with path headers
  const combined = flat
    .filter((f) => f.content)
    .map((f) => `// === ${f.path} ===\n${f.content}`)
    .join('\n\n');
  const blob = new Blob([combined], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}-codebase.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

const ProjectOverview: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { projects } = useProjectStore();
  const project = projects.find((p) => p.id === id);
  const [previewFile, setPreviewFile] = useState<CodeFile | null>(null);

  if (!project) { navigate('/'); return null; }

  const modernFiles = project.modernizedFiles || [];
  const legacyLines = project.metrics.linesAnalyzed || 0;
  const modernLines = totalLines(modernFiles);
  const legacySize = 0;
  const modernSize = totalSize(modernFiles);
  const legacyFileCount = project.metrics.filesProcessed || 0;
  const modernFileCount = flattenFiles(modernFiles).length;
  const reduction = legacyLines > 0 ? Math.round((1 - modernLines / legacyLines) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold">{project.name}</h1>
            {project.completed && project.stages.every(s => s.approved) && (
              <Badge className="bg-success/15 text-success border-success/30 gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> Modernization Complete
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{project.description || 'No description'}</p>
        </div>
        <div className="flex items-center gap-3">
          
          <Button variant="outline" size="sm" onClick={() => generateProjectReport(project)}>
            <FileDown className="h-4 w-4 mr-1.5" /> Export PDF
          </Button>
          <div className="text-xs text-muted-foreground flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            Created {new Date(project.createdAt).toLocaleDateString()} by {project.createdBy}
          </div>
        </div>
      </div>

      {/* Project-specific Metrics */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <FileText className="h-4 w-4" />
              <span className="text-xs font-medium">Files Processed</span>
            </div>
            <p className="text-2xl font-bold">{project.metrics.filesProcessed || legacyFileCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Code2 className="h-4 w-4" />
              <span className="text-xs font-medium">Lines Analyzed</span>
            </div>
            <p className="text-2xl font-bold">{formatNumber(project.metrics.linesAnalyzed || legacyLines)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <TrendingDown className="h-4 w-4" />
              <span className="text-xs font-medium">Code Reduction</span>
            </div>
            <p className="text-2xl font-bold">
              {project.metrics.linesAfterMigration > 0
                ? `${Math.round((1 - project.metrics.linesAfterMigration / project.metrics.linesAnalyzed) * 100)}%`
                : `${reduction}%`}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Cpu className="h-4 w-4" />
              <span className="text-xs font-medium">Total Tokens Consumed</span>
            </div>
            <p className="text-2xl font-bold">{project.metrics.tokensUsed.toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <BarChart3 className="h-4 w-4" />
              <span className="text-xs font-medium">Current Stage</span>
            </div>
            <p className="text-lg font-bold">{STAGE_NAMES[project.currentStage]}</p>
          </CardContent>
        </Card>
      </div>

      {/* Stage Progress Bar */}
      {(() => {
        const trackableStages = project.stages.slice(0, 7);
        const completedCount = trackableStages.filter(s => s.status === 'completed' && s.approved).length;
        const inProgressCount = trackableStages.filter(s => s.status === 'in-progress').length;
        const total = trackableStages.length;
        const progress = total > 0 ? Math.round(((completedCount + inProgressCount * 0.5) / total) * 100) : 0;
        const allDone = project.completed && project.stages.every(s => s.approved);
        const displayProgress = allDone ? 100 : progress;

        return (
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium">Modernization Progress</span>
                <span className="text-sm font-bold">{displayProgress}%</span>
              </div>
              <Progress value={displayProgress} className="h-2" />
              <div className="flex items-center justify-between mt-2 text-xs text-muted-foreground">
                <span>{completedCount} of {total} stages completed</span>
                <span>Current: {STAGE_NAMES[project.currentStage]}</span>
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* File Diff Indicator */}
      <FileDiffIndicator />

      {/* Tabs: Team, Legacy Code, Modernized Code */}
      <Tabs defaultValue="team">
        <TabsList>
          <TabsTrigger value="team">
            <Users className="h-3.5 w-3.5 mr-1.5" /> Team ({project.members.length})
          </TabsTrigger>
          <TabsTrigger value="legacy">
            <FolderGit2 className="h-3.5 w-3.5 mr-1.5" /> Legacy Code
          </TabsTrigger>
          <TabsTrigger value="modern">
            <Code2 className="h-3.5 w-3.5 mr-1.5" /> Modernized Code
          </TabsTrigger>
        </TabsList>

        {/* Team Members */}
        <TabsContent value="team" className="mt-4">
          {project.members.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="p-8 text-center">
                <Users className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground">No team members added yet.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate(`/project/${project.id}/settings`)}>
                  Add Members in Settings
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {project.members.map((m) => (
                <Card key={m.id}>
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                      {m.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{m.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{m.email}</p>
                    </div>
                    <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Legacy Code */}
        <TabsContent value="legacy" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <FolderGit2 className="h-4 w-4 text-destructive" /> Legacy Codebase
                </CardTitle>
                <span className="text-xs text-muted-foreground">
                  {legacyFileCount} files · {formatNumber(legacyLines)} lines
                </span>
              </div>
            </CardHeader>
            <CardContent>
              {project.codebaseSource ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Source Type</p>
                    <p className="font-medium capitalize">{project.codebaseSource.type}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Source Location</p>
                    <p className="font-mono text-xs break-all">{project.codebaseSource.path}</p>
                  </div>
                  {(project.supportingDocuments || []).length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Supporting Documents</p>
                      <div className="space-y-1">
                        {(project.supportingDocuments || []).map((doc) => (
                          <div key={doc.id} className="text-xs text-muted-foreground">
                            {doc.name} ({Math.round(doc.size / 1024)} KB)
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No legacy source attached yet. Complete Setup stage to link a codebase.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Modernized Code */}
        <TabsContent value="modern" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Code2 className="h-4 w-4 text-primary" /> Modernized Codebase
                </CardTitle>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground">{modernFileCount} files · {formatNumber(modernLines)} lines · {formatBytes(modernSize)}</span>
                  <Button variant="outline" size="sm" onClick={() => downloadAllFiles(modernFiles, 'modernized')}>
                    <Download className="h-3.5 w-3.5 mr-1" /> Download All
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ScrollArea className="h-[400px]">
                {modernFiles.map((node, i) => (
                  <FileNode key={i} node={node} depth={0} onPreview={setPreviewFile} />
                ))}
              </ScrollArea>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* File Preview Dialog */}
      <Dialog open={!!previewFile} onOpenChange={() => setPreviewFile(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm flex items-center gap-2">
              <File className="h-4 w-4" />
              {previewFile?.path}
              <Badge variant="outline" className="ml-2 text-[10px]">{previewFile?.language}</Badge>
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
            <span>{previewFile?.lines} lines · {formatBytes(previewFile?.size ?? 0)}</span>
            <Button variant="outline" size="sm" onClick={() => previewFile && downloadFile(previewFile)}>
              <Download className="h-3.5 w-3.5 mr-1" /> Download
            </Button>
          </div>
          <ScrollArea className="h-[50vh]">
            <pre className="text-xs font-mono bg-muted/50 p-4 rounded-md overflow-x-auto whitespace-pre-wrap">
              {previewFile?.content || 'No content available'}
            </pre>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ProjectOverview;
