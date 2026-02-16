import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Project, STAGE_NAMES, ROLE_LABELS } from '@/types/project';

export function generateProjectReport(project: Project) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  // Title
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('Modernization Report', pageWidth / 2, 20, { align: 'center' });

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth / 2, 28, { align: 'center' });

  // Project Info
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Project Information', 14, 42);

  autoTable(doc, {
    startY: 46,
    head: [['Field', 'Value']],
    body: [
      ['Project Name', project.name],
      ['Description', project.description || 'N/A'],
      ['Created By', project.createdBy],
      ['Created At', new Date(project.createdAt).toLocaleDateString()],
      ['Status', project.completed ? 'Completed' : `Stage ${project.currentStage + 1} of ${STAGE_NAMES.length}`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [59, 130, 246] },
  });

  // Metrics
  const metricsY = (doc as any).lastAutoTable.finalY + 12;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Metrics', 14, metricsY);

  const reduction = project.metrics.linesAnalyzed > 0 && project.metrics.linesAfterMigration > 0
    ? `${Math.round((1 - project.metrics.linesAfterMigration / project.metrics.linesAnalyzed) * 100)}%`
    : 'N/A';

  autoTable(doc, {
    startY: metricsY + 4,
    head: [['Metric', 'Value']],
    body: [
      ['Files Processed', String(project.metrics.filesProcessed)],
      ['Lines Analyzed', project.metrics.linesAnalyzed.toLocaleString()],
      ['Lines After Migration', project.metrics.linesAfterMigration > 0 ? project.metrics.linesAfterMigration.toLocaleString() : 'N/A'],
      ['Code Reduction', reduction],
      ['Tokens Used', project.metrics.tokensUsed.toLocaleString()],
    ],
    theme: 'grid',
    headStyles: { fillColor: [59, 130, 246] },
  });

  // Team Members
  if (project.members.length > 0) {
    const teamY = (doc as any).lastAutoTable.finalY + 12;
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Team Members', 14, teamY);

    autoTable(doc, {
      startY: teamY + 4,
      head: [['Name', 'Email', 'Role', 'Added']],
      body: project.members.map((m) => [
        m.name,
        m.email,
        ROLE_LABELS[m.role],
        new Date(m.addedAt).toLocaleDateString(),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [59, 130, 246] },
    });
  }

  // Stage Progress
  const stageY = (doc as any).lastAutoTable.finalY + 12;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Modernization Progress', 14, stageY);

  autoTable(doc, {
    startY: stageY + 4,
    head: [['Stage', 'Status', 'Progress', 'Approved']],
    body: project.stages.map((s, i) => [
      STAGE_NAMES[i],
      s.status.charAt(0).toUpperCase() + s.status.slice(1),
      `${s.progress}%`,
      s.approved ? 'Yes' : 'No',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [59, 130, 246] },
  });

  // Approval History
  const allApprovals = project.stages.flatMap((s, i) =>
    s.approvalHistory.map((e) => ({
      stage: STAGE_NAMES[i],
      action: e.action,
      user: e.user,
      timestamp: new Date(e.timestamp).toLocaleString(),
      auto: e.autoApproved ? 'Yes' : 'No',
    }))
  );

  if (allApprovals.length > 0) {
    const approvalY = (doc as any).lastAutoTable.finalY + 12;
    if (approvalY > 260) doc.addPage();
    const startY2 = approvalY > 260 ? 20 : approvalY;

    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Approval History', 14, startY2);

    autoTable(doc, {
      startY: startY2 + 4,
      head: [['Stage', 'Action', 'User', 'Timestamp', 'Auto']],
      body: allApprovals.map((a) => [a.stage, a.action, a.user, a.timestamp, a.auto]),
      theme: 'grid',
      headStyles: { fillColor: [59, 130, 246] },
    });
  }

  doc.save(`${project.name.replace(/\s+/g, '-')}-report.pdf`);
}
