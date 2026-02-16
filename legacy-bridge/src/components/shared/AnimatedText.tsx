import React, { useState, useEffect, useRef } from 'react';

interface AnimatedTextProps {
  text: string;
  speed?: number;
  onComplete?: () => void;
  className?: string;
}

export const AnimatedText: React.FC<AnimatedTextProps> = ({ text, speed = 15, onComplete, className }) => {
  const [displayed, setDisplayed] = useState('');
  const idx = useRef(0);

  useEffect(() => {
    idx.current = 0;
    setDisplayed('');
    const timer = setInterval(() => {
      idx.current++;
      setDisplayed(text.slice(0, idx.current));
      if (idx.current >= text.length) {
        clearInterval(timer);
        onComplete?.();
      }
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed, onComplete]);

  return (
    <pre className={`whitespace-pre-wrap text-sm terminal-font ${className ?? ''}`}>
      {displayed}
      <span className="animate-pulse-dot">▊</span>
    </pre>
  );
};
