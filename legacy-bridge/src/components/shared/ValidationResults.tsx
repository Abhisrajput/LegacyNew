import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfidenceGauge } from './ConfidenceGauge';
import { ValidationResult as VR, Severity } from '@/types/project';
import { AlertTriangle, AlertCircle, Info, FileCode } from 'lucide-react';

const severityConfig: Record<Severity, { icon: React.ElementType; color: string; label: string }> = {
  critical: { icon: AlertCircle, color: 'bg-destructive text-destructive-foreground', label: 'Critical' },
  warning: { icon: AlertTriangle, color: 'bg-warning text-warning-foreground', label: 'Warning' },
  info: { icon: Info, color: 'bg-primary text-primary-foreground', label: 'Info' },
};

interface ValidationResultsProps {
  result: VR;
}

export const ValidationResults: React.FC<ValidationResultsProps> = ({ result }) => {
  const [filter, setFilter] = React.useState<Severity | 'all'>('all');
  const filtered = filter === 'all' ? result.findings : result.findings.filter((f) => f.severity === filter);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Validation Results</CardTitle>
          <div className="flex gap-1">
            {(['all', 'critical', 'warning', 'info'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                  filter === s ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent'
                }`}
              >
                {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex gap-6 mb-4">
          <div className="relative">
            <ConfidenceGauge score={result.confidenceScore} />
          </div>
          <div className="flex-1 space-y-2">
            {filtered.map((finding) => {
              const cfg = severityConfig[finding.severity];
              const Icon = cfg.icon;
              return (
                <div key={finding.id} className="flex items-start gap-3 p-3 rounded-md border bg-card">
                  <Badge className={`${cfg.color} shrink-0 text-xs`}>
                    <Icon className="h-3 w-3 mr-1" />
                    {cfg.label}
                  </Badge>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm">{finding.message}</p>
                    {finding.codeLocation && (
                      <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                        <FileCode className="h-3 w-3" />
                        <span className="terminal-font">{finding.codeLocation}:{finding.lineNumber}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
