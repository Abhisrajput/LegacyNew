import React from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useNotificationStore, Notification } from '@/store/useNotificationStore';
import { useNavigate, useLocation } from 'react-router-dom';
import { STAGE_NAMES } from '@/types/project';
import {
  LayoutDashboard,
  FolderGit2,
  FileSearch,
  TestTube2,
  Map,
  Compass,
  Code2,
  GitCompareArrows,
  Settings,
  ChevronLeft,
  Lock,
  CheckCircle2,
  Circle,
  Loader2,
  AlertCircle,
  Plus,
  ClipboardList,
  ArrowLeftRight,
  LogOut,
  Bell,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

import { Wrench } from 'lucide-react';
const stageIcons = [FolderGit2, FileSearch, TestTube2, Map, Compass, Code2, GitCompareArrows, Wrench];

const statusIcons: Record<string, React.ElementType> = {
  locked: Lock,
  pending: Circle,
  'in-progress': Loader2,
  completed: CheckCircle2,
  failed: AlertCircle,
};

const notifColors: Record<string, string> = {
  approval_pending: 'text-amber-500',
  stage_completed: 'text-success',
  member_added: 'text-primary',
  auto_approved: 'text-orange-500',
  stage_started: 'text-blue-500',
  stage_failed: 'text-destructive',
};

interface AppLayoutProps {
  children: React.ReactNode;
  onLogout?: () => void;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ children, onLogout }) => {
  const [collapsed, setCollapsed] = React.useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { projects, activeProjectId, setActiveProject, setActiveStage, activeStageIndex } = useProjectStore();
  const { user, isAdmin } = useAuthStore();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearAll } = useNotificationStore();

  const sortedProjects = [...projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  // Filter projects: admin sees all, members see only assigned projects
  const visibleProjects = isAdmin()
    ? sortedProjects
    : sortedProjects.filter((p) =>
        (Array.isArray(p.members) ? p.members : []).some(
          (m) => (m.email || '').toLowerCase() === (user?.email || '').toLowerCase(),
        )
      );

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const isProjectView = location.pathname.startsWith('/project/');

  // Auto-sync activeStageIndex with project.currentStage when it changes (e.g. after re-run)
  React.useEffect(() => {
    if (activeProject && isProjectView && activeProject.currentStage !== activeStageIndex) {
      // Only auto-navigate if the current stage was re-opened (pending, not approved)
      const targetStage = activeProject.stages[activeProject.currentStage];
      if (targetStage && targetStage.status === 'pending' && !targetStage.approved) {
        setActiveStage(activeProject.currentStage);
      }
    }
  }, [activeProject?.currentStage]);

  // Check if user can access the active project
  const canAccessProject =
    isAdmin() ||
    (Array.isArray(activeProject?.members) ? activeProject.members : []).some(
      (m) => (m.email || '').toLowerCase() === (user?.email || '').toLowerCase(),
    );

  const unread = unreadCount();

  return (
    <div className="flex h-screen w-full overflow-hidden">
      {/* Sidebar */}
      <div
        className={`flex flex-col border-r transition-all duration-200 shrink-0 ${
          collapsed ? 'w-14' : 'w-64'
        }`}
        style={{ background: 'hsl(var(--sidebar-background))', color: 'hsl(var(--sidebar-foreground))' }}
      >
        {/* Logo */}
        <div className="flex items-center gap-2 p-3 border-b" style={{ borderColor: 'hsl(var(--sidebar-border))' }}>
          {!collapsed && (
            <div className="flex items-center gap-2 flex-1">
              <div className="h-7 w-7 rounded bg-primary flex items-center justify-center">
                <Code2 className="h-4 w-4 text-primary-foreground" />
              </div>
              <span className="font-semibold text-sm" style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}>
                LegacyMod
              </span>
            </div>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-1 rounded hover:bg-sidebar-accent transition-colors"
          >
            <ChevronLeft className={`h-4 w-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
          </button>
        </div>

        <ScrollArea className="flex-1">
          {/* Dashboard link */}
          <div className="p-2">
            <button
              onClick={() => { setActiveProject(null); navigate('/'); }}
              className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-sm transition-colors ${
                location.pathname === '/' ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent'
              }`}
              style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Dashboard</span>}
            </button>
          </div>

          <Separator className="opacity-20" />

          {/* Projects - filtered by role */}
          {!collapsed && (
            <div className="px-3 py-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium uppercase tracking-wider opacity-60">
                  {isAdmin() ? 'All Projects' : 'My Projects'}
                </span>
                {isAdmin() && (
                  <button onClick={() => navigate('/')} className="opacity-60 hover:opacity-100">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {visibleProjects.length === 0 && (
                <p className="text-xs text-muted-foreground italic px-2 py-2">No projects assigned.</p>
              )}
              {visibleProjects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => { setActiveProject(p.id); navigate(`/project/${p.id}`); }}
                  className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-xs transition-colors mb-0.5 ${
                    activeProjectId === p.id ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/50'
                  }`}
                  style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
                >
                  <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Project navigation (when project is active and accessible) */}
          {activeProject && isProjectView && canAccessProject && (
            <>
              <Separator className="opacity-20" />
              <div className="p-2">
                <button
                  onClick={() => navigate(`/project/${activeProject.id}`)}
                  className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-xs transition-colors mb-1 ${
                    location.pathname === `/project/${activeProject.id}` ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/50'
                  }`}
                  style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
                >
                  <LayoutDashboard className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  {!collapsed && <span>Overview</span>}
                </button>

                {!collapsed && (
                  <span className="px-2 text-xs font-medium uppercase tracking-wider opacity-60">Stages</span>
                )}
                <div className="mt-1 space-y-0.5">
                  {activeProject.stages.map((stage, i) => {
                    const StageIcon = stageIcons[i];
                    const StatusIcon = statusIcons[stage.status];
                    const isActive = activeStageIndex === i && location.pathname.includes('/stages');
                    const isLocked = stage.status === 'locked';

                    return (
                      <button
                        key={i}
                        disabled={isLocked}
                        onClick={() => { setActiveStage(i); navigate(`/project/${activeProject.id}/stages`); }}
                        className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-xs transition-colors ${
                          isActive ? 'bg-sidebar-primary text-sidebar-primary-foreground' : isLocked ? 'opacity-40 cursor-not-allowed' : 'hover:bg-sidebar-accent'
                        }`}
                        style={!isActive ? { color: 'hsl(var(--sidebar-accent-foreground))' } : undefined}
                      >
                        <div className="relative shrink-0">
                          <StageIcon className="h-4 w-4" />
                        </div>
                        {!collapsed && (
                          <>
                            <span className="truncate flex-1 text-left">{stage.name}</span>
                            <StatusIcon className={`h-3.5 w-3.5 shrink-0 ${
                              stage.status === 'completed' ? 'text-success' :
                              stage.status === 'in-progress' ? 'animate-spin' :
                              stage.status === 'failed' ? 'text-destructive' : ''
                            }`} />
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </ScrollArea>

        {/* Settings */}
        {activeProject && isProjectView && canAccessProject && (
          <div className="p-2 border-t space-y-0.5" style={{ borderColor: 'hsl(var(--sidebar-border))' }}>
            <button
              onClick={() => navigate(`/project/${activeProject.id}/compare`)}
              className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-sm hover:bg-sidebar-accent transition-colors ${
                location.pathname.endsWith('/compare') ? 'bg-sidebar-accent' : ''
              }`}
              style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
            >
              <ArrowLeftRight className="h-4 w-4" />
              {!collapsed && <span>Code Diff</span>}
            </button>
            <button
              onClick={() => navigate(`/project/${activeProject.id}/audit`)}
              className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-sm hover:bg-sidebar-accent transition-colors ${
                location.pathname.endsWith('/audit') ? 'bg-sidebar-accent' : ''
              }`}
              style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
            >
              <ClipboardList className="h-4 w-4" />
              {!collapsed && <span>Audit Log</span>}
            </button>
            {isAdmin() && (
              <button
                onClick={() => navigate(`/project/${activeProject.id}/settings`)}
                className={`flex items-center gap-2 w-full rounded px-2 py-1.5 text-sm hover:bg-sidebar-accent transition-colors ${
                  location.pathname.endsWith('/settings') ? 'bg-sidebar-accent' : ''
                }`}
                style={{ color: 'hsl(var(--sidebar-accent-foreground))' }}
              >
                <Settings className="h-4 w-4" />
                {!collapsed && <span>Settings</span>}
              </button>
            )}
          </div>
        )}

        {/* User + Logout */}
        {onLogout && (
          <div className="p-2 border-t" style={{ borderColor: 'hsl(var(--sidebar-border))' }}>
            {!collapsed && user && (
              <div className="px-2 py-1 text-xs text-muted-foreground mb-1">
                <span className="font-medium">{user.username}</span>
                <Badge variant="outline" className="ml-1.5 text-[10px] px-1">{user.role.toUpperCase()}</Badge>
              </div>
            )}
            <button
              onClick={onLogout}
              className="flex items-center gap-2 w-full rounded px-2 py-1.5 text-sm hover:bg-destructive/10 text-destructive transition-colors"
            >
              <LogOut className="h-4 w-4" />
              {!collapsed && <span>Sign Out</span>}
            </button>
          </div>
        )}
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="h-12 border-b flex items-center px-4 gap-3 shrink-0 bg-card">
          {activeProject ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => { setActiveProject(null); navigate('/'); }}>
                <ChevronLeft className="h-4 w-4 mr-1" /> Projects
              </Button>
              <Separator orientation="vertical" className="h-5" />
              <span className="text-sm font-medium">{activeProject.name}</span>
              {activeProject.completed && activeProject.stages.every(s => s.approved) && (
                <Badge variant="secondary" className="text-xs bg-success/15 text-success border-success/30">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Modernization Complete
                </Badge>
              )}
              {isProjectView && !location.pathname.endsWith('/settings') && (
                <>
                  <Separator orientation="vertical" className="h-5" />
                  <span className="text-sm text-muted-foreground">
                    {STAGE_NAMES[activeStageIndex]}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-sm font-medium">Legacy Modernization Platform</span>
          )}

          {/* Spacer */}
          <div className="flex-1" />

          {/* Notifications bell */}
          <Popover>
            <PopoverTrigger asChild>
              <button className="relative p-2 rounded-md hover:bg-muted transition-colors">
                <Bell className="h-4 w-4" />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-destructive text-destructive-foreground text-[10px] flex items-center justify-center font-bold">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-96 p-0" align="end">
              <div className="flex items-center justify-between p-3 border-b">
                <h4 className="text-sm font-semibold">Notifications</h4>
                <div className="flex gap-1">
                  {unread > 0 && (
                    <Button variant="ghost" size="sm" className="text-xs h-7" onClick={markAllAsRead}>
                      Mark all read
                    </Button>
                  )}
                  {notifications.length > 0 && (
                    <Button variant="ghost" size="sm" className="text-xs h-7 text-muted-foreground" onClick={clearAll}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>
              <ScrollArea className="max-h-80">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    <Bell className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    No notifications yet
                  </div>
                ) : (
                  <div className="divide-y">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          markAsRead(n.id);
                          if (n.projectId) {
                            setActiveProject(n.projectId);
                            navigate(`/project/${n.projectId}`);
                          }
                        }}
                        className={`w-full text-left p-3 hover:bg-muted/50 transition-colors ${
                          !n.read ? 'bg-primary/5' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <div className={`mt-0.5 ${notifColors[n.type] || 'text-muted-foreground'}`}>
                            {n.type === 'approval_pending' && <AlertCircle className="h-4 w-4" />}
                            {n.type === 'stage_completed' && <CheckCircle2 className="h-4 w-4" />}
                            {n.type === 'member_added' && <Plus className="h-4 w-4" />}
                            {n.type === 'auto_approved' && <Loader2 className="h-4 w-4" />}
                            {n.type === 'stage_started' && <Circle className="h-4 w-4" />}
                            {n.type === 'stage_failed' && <AlertCircle className="h-4 w-4" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium leading-tight">{n.title}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{n.message}</p>
                            <div className="flex items-center gap-2 mt-1">
                              {n.projectName && (
                                <Badge variant="outline" className="text-[10px] px-1">{n.projectName}</Badge>
                              )}
                              <span className="text-[10px] text-muted-foreground">
                                {formatTimeAgo(n.timestamp)}
                              </span>
                            </div>
                          </div>
                          {!n.read && (
                            <div className="h-2 w-2 rounded-full bg-primary shrink-0 mt-1.5" />
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-6">
          {isProjectView && !canAccessProject ? (
            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
              <Lock className="h-8 w-8 mb-3" />
              <p className="text-sm">You don't have access to this project.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/')}>
                Back to Dashboard
              </Button>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
};

function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
