import React from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { MessageSquareText } from 'lucide-react';

interface StagePromptBannerProps {
  stageIndex: number;
}

export const StagePromptBanner: React.FC<StagePromptBannerProps> = ({ stageIndex }) => {
  const project = useProjectStore((s) => {
    const { projects, activeProjectId } = s;
    return projects.find((p) => p.id === activeProjectId);
  });

  const prompt = project?.stagePrompts?.[stageIndex];

  if (!prompt?.trim()) return null;

  return (
    <div className="flex gap-2 p-3 rounded-md border border-primary/20 bg-primary/5 text-sm">
      <MessageSquareText className="h-4 w-4 text-primary mt-0.5 shrink-0" />
      <div>
        <span className="font-medium text-primary text-xs uppercase tracking-wide">Custom Prompt Active</span>
        <p className="text-foreground mt-1 whitespace-pre-wrap">{prompt}</p>
      </div>
    </div>
  );
};
