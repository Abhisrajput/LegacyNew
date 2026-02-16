import React, { useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { flattenFiles } from '@/data/mockFiles';
import { toast } from 'sonner';

interface SyncFilesButtonProps {
  className?: string;
}

export const SyncFilesButton: React.FC<SyncFilesButtonProps> = ({ className }) => {
  const { getActiveProject } = useProjectStore();
  const project = getActiveProject();
  const [syncing, setSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<'ok' | 'warning' | null>(null);

  const handleSync = () => {
    setSyncing(true);

    // Simulate sync check — validate modernizedFiles integrity
    setTimeout(() => {
      const files = project?.modernizedFiles || [];
      const flat = flattenFiles(files);
      const hasContent = flat.every((f) => f.content && f.content.length > 0);
      const hasValidPaths = flat.every((f) => f.path && f.path.length > 0);

      if (hasContent && hasValidPaths && flat.length > 0) {
        setLastSyncResult('ok');
        toast.success('Files synchronized', {
          description: `${flat.length} files verified — all views are in sync.`,
        });
      } else {
        setLastSyncResult('warning');
        toast.warning('Sync warning', {
          description: `${flat.length} files found. Some may have missing content or paths.`,
        });
      }

      setSyncing(false);
    }, 800);
  };

  return (
    <div className={`flex items-center gap-2 ${className || ''}`}>
      <Button
        variant="outline"
        size="sm"
        onClick={handleSync}
        disabled={syncing}
        className="gap-1.5"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
        {syncing ? 'Syncing...' : 'Sync Files'}
      </Button>
      {lastSyncResult === 'ok' && (
        <Badge variant="outline" className="text-success border-success/30 gap-1 text-[10px]">
          <CheckCircle2 className="h-3 w-3" /> In Sync
        </Badge>
      )}
      {lastSyncResult === 'warning' && (
        <Badge variant="outline" className="text-warning border-warning/30 gap-1 text-[10px]">
          <AlertTriangle className="h-3 w-3" /> Issues Found
        </Badge>
      )}
    </div>
  );
};
