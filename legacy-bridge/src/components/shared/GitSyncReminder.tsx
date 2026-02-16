import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { GitCommit, Clock, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/useAuthStore';
import { addGitSyncLog, getLastGitSync } from '@/lib/localPersistence';

interface GitSyncReminderProps {
  projectId: string;
  intervalMinutes?: number;
}

export const GitSyncReminder: React.FC<GitSyncReminderProps> = ({
  projectId,
  intervalMinutes = 30,
}) => {
  const { user } = useAuthStore();
  const [showDialog, setShowDialog] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [minutesSinceSync, setMinutesSinceSync] = useState(0);

  // Fetch last sync time
  useEffect(() => {
    const fetchLastSync = async () => {
      if (!user?.id) return;
      const last = getLastGitSync(projectId, user.id);
      if (last) {
        setLastSyncTime(new Date(last.synced_at));
      }
    };
    fetchLastSync();
  }, [projectId, user?.id]);

  // Timer to check if reminder should show
  useEffect(() => {
    const check = () => {
      if (lastSyncTime) {
        const diff = Math.floor((Date.now() - lastSyncTime.getTime()) / 60000);
        setMinutesSinceSync(diff);
        if (diff >= intervalMinutes) {
          setShowDialog(true);
        }
      } else {
        // No sync ever — show after interval
        setMinutesSinceSync(intervalMinutes);
        const timer = setTimeout(() => setShowDialog(true), intervalMinutes * 60 * 1000);
        return () => clearTimeout(timer);
      }
    };

    check();
    const interval = setInterval(check, 60000); // check every minute
    return () => clearInterval(interval);
  }, [lastSyncTime, intervalMinutes]);

  const handleSync = useCallback(async () => {
    if (!commitMessage.trim() || !user?.id) return;
    setSyncing(true);

    try {
      addGitSyncLog(projectId, user.id, commitMessage.trim());
      toast.success('Code synced!', { description: `Committed: "${commitMessage.trim()}"` });
      setLastSyncTime(new Date());
      setShowDialog(false);
      setCommitMessage('');
    } catch (error) {
      toast.error('Sync failed', {
        description: error instanceof Error ? error.message : 'Failed to store sync log.',
      });
    }
    setSyncing(false);
  }, [commitMessage, projectId, user?.id]);

  const handleDismiss = () => {
    setShowDialog(false);
    // Show again in 5 minutes
    setTimeout(() => setShowDialog(true), 5 * 60 * 1000);
  };

  return (
    <Dialog open={showDialog} onOpenChange={setShowDialog}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-warning" />
            Git Sync Reminder
          </DialogTitle>
          <DialogDescription>
            It's been {minutesSinceSync} minutes since your last code check-in. Sync your changes to avoid losing work.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            {lastSyncTime
              ? `Last sync: ${lastSyncTime.toLocaleTimeString()}`
              : 'No previous sync recorded'}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="commit-msg">Commit Message</Label>
            <Input
              id="commit-msg"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder="Describe your changes..."
              onKeyDown={(e) => e.key === 'Enter' && handleSync()}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={handleDismiss}>
            Remind Later
          </Button>
          <Button
            onClick={handleSync}
            disabled={syncing || !commitMessage.trim()}
            className="gap-1.5"
          >
            <GitCommit className="h-4 w-4" />
            {syncing ? 'Syncing...' : 'Sync & Commit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
