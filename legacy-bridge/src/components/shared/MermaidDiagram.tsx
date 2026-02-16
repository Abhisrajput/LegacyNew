import React, { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  securityLevel: 'loose',
  fontFamily: 'ui-monospace, monospace',
});

interface MermaidDiagramProps {
  chart: string;
  className?: string;
}

function normalizeClassAssignmentLine(line: string): string {
  if (/^\s*classDef\b/.test(line) || /^\s*class\b/.test(line) === false) {
    return line;
  }

  const match = line.match(/^(\s*)class\s+([A-Za-z0-9_\-,\s]+)\s+([A-Za-z0-9_-]+)\s*;?\s*$/);
  if (!match) return line;

  const [, indent, idsRaw, className] = match;
  const ids = idsRaw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  if (ids.length === 0) return line;
  return `${indent}class ${ids.join(',')} ${className};`;
}

function expandGroupedEdges(line: string): string[] {
  if (/^\s*%%/.test(line)) return [line];

  const leftGrouped = line.match(
    /^(\s*)([A-Za-z0-9_-]+(?:\s*,\s*[A-Za-z0-9_-]+)+)\s*(-->|-.->|==>)(\|[^|]+\|)?\s*(.+?)\s*;?\s*$/,
  );
  if (leftGrouped) {
    const [, indent, sourcesRaw, arrow, label = '', rhs] = leftGrouped;
    const sources = sourcesRaw
      .split(',')
      .map((source) => source.trim())
      .filter(Boolean);
    const rhsTargetId = rhs.match(/^([A-Za-z0-9_-]+)/)?.[1];
    const arrowToken = `${arrow}${label}`;

    return sources.map((source, index) =>
      `${indent}${source} ${arrowToken} ${index === 0 ? rhs : rhsTargetId || rhs};`,
    );
  }

  const rightGrouped = line.match(
    /^(\s*)(.+?)\s*(-->|-.->|==>)(\|[^|]+\|)?\s*([A-Za-z0-9_-]+(?:\s*,\s*[A-Za-z0-9_-]+)+)\s*;?\s*$/,
  );
  if (rightGrouped) {
    const [, indent, lhs, arrow, label = '', targetsRaw] = rightGrouped;
    const targets = targetsRaw
      .split(',')
      .map((target) => target.trim())
      .filter(Boolean);
    const arrowToken = `${arrow}${label}`;
    return targets.map((target) => `${indent}${lhs.trim()} ${arrowToken} ${target};`);
  }

  return [line];
}

function sanitizeMermaidChart(chart: string): string {
  return chart
    .split('\n')
    .flatMap((line) => expandGroupedEdges(normalizeClassAssignmentLine(line)))
    .join('\n');
}

function sanitizeIdentifier(raw: string): string {
  const normalized = raw
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!normalized) return 'N';
  if (/^[0-9]/.test(normalized)) return `N_${normalized}`;
  return normalized;
}

function stripNodeWrapper(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return trimmed;
  const pairs: Array<[string, string]> = [
    ['[', ']'],
    ['(', ')'],
    ['{', '}'],
    ['"', '"'],
    ["'", "'"],
    ['`', '`'],
  ];
  for (const [left, right] of pairs) {
    if (trimmed.startsWith(left) && trimmed.endsWith(right) && trimmed.length >= 2) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

function parseNodeToken(token: string): { idRaw: string; labelRaw: string } {
  const cleaned = token.trim().replace(/;$/, '');
  if (!cleaned) return { idRaw: 'N', labelRaw: 'Node' };

  const explicitIdMatch = cleaned.match(/^([^\[\(\{]+?)\s*([\[\(\{][\s\S]*[\]\)\}])$/);
  if (explicitIdMatch) {
    const [, idPart, wrappedLabel] = explicitIdMatch;
    const labelRaw = stripNodeWrapper(wrappedLabel);
    return {
      idRaw: idPart.trim() || labelRaw || 'N',
      labelRaw: labelRaw || idPart.trim() || 'Node',
    };
  }

  if (/^[\[\(\{].*[\]\)\}]$/.test(cleaned)) {
    const labelRaw = stripNodeWrapper(cleaned);
    return { idRaw: labelRaw || 'N', labelRaw: labelRaw || 'Node' };
  }

  return { idRaw: cleaned, labelRaw: cleaned };
}

function toNodeRef(token: string): string {
  const parsed = parseNodeToken(token);
  const id = sanitizeIdentifier(parsed.idRaw);
  const label = stripNodeWrapper(parsed.labelRaw).replace(/"/g, "'");
  return `${id}["${label || id}"]`;
}

function sanitizeMermaidChartAggressive(chart: string): string {
  const basic = sanitizeMermaidChart(chart);
  const lines = basic.split('\n');
  const firstContent = lines.find((line) => line.trim() && !line.trim().startsWith('%%')) || '';
  const isFlowLike = /^\s*(graph|flowchart)\b/i.test(firstContent);
  if (!isFlowLike) return basic;

  const output: string[] = [];
  let headerWritten = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      output.push(rawLine);
      continue;
    }
    if (line.startsWith('%%')) {
      output.push(rawLine);
      continue;
    }

    if (!headerWritten && /^(graph|flowchart)\b/i.test(line)) {
      const direction = line.split(/\s+/)[1] || 'TD';
      output.push(`flowchart ${direction}`);
      headerWritten = true;
      continue;
    }

    if (/^(classDef|class|style|linkStyle|click)\b/i.test(line)) {
      continue;
    }

    if (/^(subgraph|end)\b/i.test(line)) {
      output.push(rawLine);
      continue;
    }

    const edge = rawLine.match(
      /^(\s*)(.+?)\s*(-->|-.->|==>)(\|[^|]+\|)?\s*(.+?)\s*;?\s*$/,
    );
    if (edge) {
      const [, indent, lhs, arrow, label = '', rhs] = edge;
      const lhsRef = toNodeRef(lhs);
      const rhsRef = toNodeRef(rhs);
      output.push(`${indent}${lhsRef} ${arrow}${label} ${rhsRef};`);
      continue;
    }

    if (/[\[\(\{]/.test(line)) {
      const indent = rawLine.match(/^(\s*)/)?.[1] || '';
      output.push(`${indent}${toNodeRef(line)};`);
      continue;
    }

    output.push(rawLine);
  }

  return output.join('\n');
}

export const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ chart, className }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const render = async () => {
      const renderOnce = async (source: string) => {
        const id = `mermaid-${Math.random().toString(36).slice(2, 9)}`;
        const { svg: rendered } = await mermaid.render(id, source);
        return rendered;
      };

      try {
        const rendered = await renderOnce(chart);
        setSvg(rendered);
        setError('');
      } catch (e: any) {
        try {
          const sanitized = sanitizeMermaidChart(chart);
          if (sanitized.trim() !== chart.trim()) {
            try {
              const rendered = await renderOnce(sanitized);
              setSvg(rendered);
              setError('');
              return;
            } catch {
              // continue with aggressive sanitization
            }
          }

          const aggressive = sanitizeMermaidChartAggressive(chart);
          const rendered = await renderOnce(aggressive);
          setSvg(rendered);
          setError('');
          return;
        } catch {
          // fall through to original parser error
        }
        setError(e?.message || 'Failed to render diagram');
      }
    };
    render();
  }, [chart]);

  if (error) {
    return (
      <div className="p-4 bg-destructive/10 rounded text-sm text-destructive">
        Failed to render diagram: {error}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={className}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
