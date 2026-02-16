import React, { useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CodeFile, flattenFiles } from '@/data/mockFiles';
import { ArrowLeftRight, Minus, Plus, Equal, FileCode2 } from 'lucide-react';

type DiffLine = {
  type: 'added' | 'removed' | 'unchanged';
  lineNum: number;
  content: string;
};

function buildDiffLines(content: string, type: 'legacy' | 'modern'): DiffLine[] {
  return content.split('\n').map((line, i) => ({
    type: type === 'legacy' ? 'removed' as const : 'added' as const,
    lineNum: i + 1,
    content: line,
  }));
}

const DiffPanel: React.FC<{ lines: DiffLine[]; title: string; variant: 'legacy' | 'modern' }> = ({ lines, title, variant }) => (
  <div className="flex-1 min-w-0">
    <div className={`text-xs font-medium px-3 py-2 border-b ${variant === 'legacy' ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-600'}`}>
      {title}
    </div>
    <ScrollArea className="h-[60vh]">
      <pre className="text-xs font-mono">
        {lines.map((line, i) => (
          <div
            key={i}
            className={`flex ${
              line.type === 'removed' ? 'bg-destructive/5' :
              line.type === 'added' ? 'bg-emerald-500/5' : ''
            }`}
          >
            <span className="w-10 shrink-0 text-right pr-2 text-muted-foreground select-none border-r border-border/50 py-0.5">
              {line.lineNum}
            </span>
            <span className="w-5 shrink-0 text-center py-0.5 select-none">
              {line.type === 'removed' && <Minus className="h-3 w-3 text-destructive inline" />}
              {line.type === 'added' && <Plus className="h-3 w-3 text-emerald-500 inline" />}
            </span>
            <span className="flex-1 px-2 py-0.5 whitespace-pre overflow-x-auto">{line.content}</span>
          </div>
        ))}
      </pre>
    </ScrollArea>
  </div>
);

const CodeComparison: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { projects } = useProjectStore();
  const project = projects.find((p) => p.id === id);
  const [selectedMapping, setSelectedMapping] = useState(0);
  const modernFiles = project?.modernizedFiles || [];
  const modernFlat = useMemo(() => flattenFiles(modernFiles), [modernFiles]);
  const fileMappings = useMemo(
    () =>
      modernFlat.map((file) => ({
        legacy: '(legacy source unavailable in browser)',
        modern: file.path,
        label: file.name,
      })),
    [modernFlat],
  );

  if (!project) { navigate('/'); return null; }
  if (fileMappings.length === 0) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          No modernized files available yet. Complete CoCreate to compare generated code.
        </CardContent>
      </Card>
    );
  }

  const mapping = fileMappings[Math.min(selectedMapping, fileMappings.length - 1)];
  const legacyFile = undefined;
  const modernFile = modernFlat.find((f) => f.path === mapping.modern);

  const legacyLines = buildDiffLines(legacyFile?.content || '', 'legacy');
  const modernLines = buildDiffLines(modernFile?.content || '', 'modern');

  const legacyLineCount = legacyFile?.lines || 0;
  const modernLineCount = modernFile?.lines || 0;
  const reduction = legacyLineCount > 0 ? Math.round((1 - modernLineCount / legacyLineCount) * 100) : 0;

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5" /> Code Comparison
          </h2>
          <p className="text-sm text-muted-foreground">Side-by-side view of legacy vs modernized code transformations</p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={String(selectedMapping)} onValueChange={(v) => setSelectedMapping(Number(v))}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
              <SelectContent>
              {fileMappings.map((m, i) => (
                <SelectItem key={i} value={String(i)}>
                  <span className="flex items-center gap-2">
                    <FileCode2 className="h-3.5 w-3.5" /> {m.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Stats bar */}
      <div className="flex items-center gap-4 text-xs">
        <Badge variant="destructive" className="gap-1">
          <Minus className="h-3 w-3" /> Legacy: {legacyLineCount} lines ({legacyFile?.language})
        </Badge>
        <Badge className="bg-emerald-500 text-white gap-1">
          <Plus className="h-3 w-3" /> Modern: {modernLineCount} lines ({modernFile?.language})
        </Badge>
        <Badge variant="outline" className="gap-1">
          <Equal className="h-3 w-3" /> {reduction}% reduction
        </Badge>
      </div>

      {/* Side-by-side panels */}
      <Card className="overflow-hidden">
        <div className="flex divide-x">
          <DiffPanel lines={legacyLines} title={mapping.legacy} variant="legacy" />
          <DiffPanel lines={modernLines} title={mapping.modern} variant="modern" />
        </div>
      </Card>

      {/* Transformation summary */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Transformation Summary</CardTitle>
        </CardHeader>
        <CardContent className="text-sm space-y-2">
          <p>• Legacy source snapshots are not loaded in-browser for this project.</p>
          <p>• Use the modernized file panel to inspect current generated implementation content.</p>
          <p>• For deeper comparisons, connect your repository tooling and run external diffs against the source branch.</p>
        </CardContent>
      </Card>
    </div>
  );
};

export default CodeComparison;
