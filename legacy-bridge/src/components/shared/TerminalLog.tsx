import React, { useState, useEffect, useRef } from 'react';

interface TerminalLogProps {
  lines: string[];
  speed?: number;
  onComplete?: () => void;
}

export const TerminalLog: React.FC<TerminalLogProps> = ({ lines, speed = 400, onComplete }) => {
  const [visibleLines, setVisibleLines] = useState<string[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleLines([]);
    let i = 0;
    const timer = setInterval(() => {
      if (i < lines.length) {
        setVisibleLines((prev) => [...prev, lines[i]]);
        i++;
      } else {
        clearInterval(timer);
        onComplete?.();
      }
    }, speed);
    return () => clearInterval(timer);
  }, [lines, speed, onComplete]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleLines]);

  return (
    <div className="rounded-md border bg-sidebar p-4 max-h-64 overflow-y-auto">
      {visibleLines.map((line, i) => (
        <div key={i} className="terminal-font text-xs text-sidebar-foreground leading-6">
          <span className="text-sidebar-primary mr-2">$</span>
          {line}
        </div>
      ))}
      {visibleLines.length < lines.length && (
        <span className="terminal-font text-xs text-sidebar-primary animate-pulse-dot">▊</span>
      )}
      <div ref={bottomRef} />
    </div>
  );
};
