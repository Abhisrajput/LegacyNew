import React, { useMemo } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { flattenFiles, totalLines } from '@/data/mockFiles';
import { GitCompareArrows, FileEdit } from 'lucide-react';

export const FileDiffIndicator: React.FC = () => {
  const { getActiveProject } = useProjectStore();
  const project = getActiveProject();

  const summary = useMemo(() => {
    const files = flattenFiles(project?.modernizedFiles || []);
    return {
      fileCount: files.length,
      lineCount: totalLines(project?.modernizedFiles || []),
      filePaths: files.map((file) => file.path).slice(0, 10),
    };
  }, [project?.modernizedFiles]);

  if (summary.fileCount === 0) {
    return (
      <Card>
        <CardContent className="p-4 flex items-center gap-3">
          <GitCompareArrows className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">No modernized files generated yet.</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Modernized File Summary</span>
          </div>
          <Badge variant="outline" className="text-xs">
            {summary.fileCount} file{summary.fileCount !== 1 ? 's' : ''}
          </Badge>
        </div>

        <div className="flex gap-4 text-xs">
          <div className="flex items-center gap-1 text-warning">
            <FileEdit className="h-3 w-3" />
            <span>{summary.lineCount} lines total</span>
          </div>
        </div>

        {/* File list preview */}
        <div className="space-y-1 max-h-32 overflow-y-auto">
          {summary.filePaths.map((path) => (
            <div key={path} className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
              <FileEdit className="h-2.5 w-2.5" /> {path}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
