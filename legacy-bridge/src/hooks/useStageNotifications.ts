import { useNotificationStore } from '@/store/useNotificationStore';
import { useProjectStore } from '@/store/useProjectStore';
import { STAGE_NAMES } from '@/types/project';

export function useStageNotifications() {
  const { addNotification } = useNotificationStore();
  const { getActiveProject } = useProjectStore();

  const notifyStageStarted = (stageIndex: number) => {
    const project = getActiveProject();
    if (!project) return;
    addNotification({
      type: 'stage_started',
      title: `${STAGE_NAMES[stageIndex]} started`,
      message: `Stage is now in progress on "${project.name}"`,
      projectId: project.id,
      projectName: project.name,
    });
  };

  const notifyStageCompleted = (stageIndex: number) => {
    const project = getActiveProject();
    if (!project) return;
    addNotification({
      type: 'stage_completed',
      title: `${STAGE_NAMES[stageIndex]} completed`,
      message: `Stage approved and completed on "${project.name}"`,
      projectId: project.id,
      projectName: project.name,
    });
  };

  const notifyApprovalPending = (stageIndex: number) => {
    const project = getActiveProject();
    if (!project) return;
    addNotification({
      type: 'approval_pending',
      title: `Approval needed: ${STAGE_NAMES[stageIndex]}`,
      message: `Waiting for approval on "${project.name}". Auto-approves in 3 hours.`,
      projectId: project.id,
      projectName: project.name,
    });
  };

  const notifyStageFailed = (stageIndex: number, reason?: string) => {
    const project = getActiveProject();
    if (!project) return;
    const errorMessage = reason?.trim()
      ? reason.trim().slice(0, 180)
      : 'Stage execution failed. Review logs for details.';
    addNotification({
      type: 'stage_failed',
      title: `${STAGE_NAMES[stageIndex]} failed`,
      message: `${errorMessage} (${project.name})`,
      projectId: project.id,
      projectName: project.name,
    });
  };

  return { notifyStageStarted, notifyStageCompleted, notifyApprovalPending, notifyStageFailed };
}
