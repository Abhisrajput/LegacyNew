import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CodeFile } from '@/data/mockFiles';
import { addGitSyncLog, listLLMProviders } from '@/lib/localPersistence';
import { buildProjectContext, extractJsonObject, runAIText } from '@/lib/stageAI';
import { pullFilesFromGitHub, pushFilesToGitHub, verifyGitHubAuth } from '@/lib/githubSync';
import { toast } from '@/hooks/use-toast';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { useAuthStore } from '@/store/useAuthStore';
import {
  Send,
  Bot,
  User,
  FileCode,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Loader2,
  Sparkles,
  Settings2,
  Search,
  Plus,
  Save,
  X,
} from 'lucide-react';

type ChatMode = 'copilot' | 'agent';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  mode?: ChatMode;
  codeChanges?: { file: string; diff: string }[];
}

const CONTINUOUS_STAGE_INDEX = 7;
const MAX_PERSISTED_CHAT_MESSAGES = 120;
const CODE_EDITOR_LEFT_PADDING = 70;
const CODE_EDITOR_RIGHT_PADDING = 48;
const STAGE7_RECENT_MESSAGE_LIMIT = 4;
const STAGE7_RECENT_MESSAGE_CHAR_LIMIT = 220;
const STAGE7_LITE_RECENT_MESSAGE_LIMIT = 2;
const STAGE7_LITE_RECENT_MESSAGE_CHAR_LIMIT = 120;
const STAGE7_ACTIVE_FILE_SNIPPET_LIMIT = 1400;
const STAGE7_RELATED_TAB_LIMIT = 1;
const STAGE7_RELATED_TAB_SNIPPET_LIMIT = 500;

function createWelcomeMessage(): ChatMessage {
  return {
    id: 'stage7-welcome',
    role: 'assistant',
    content:
      'IDE mode is active. Open files, edit directly, press Ctrl/Cmd+S to save, then ask the assistant to implement modernization changes.',
    timestamp: new Date().toISOString(),
  };
}

function normalizePersistedMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const msg = entry as Record<string, unknown>;
      if (msg.role !== 'user' && msg.role !== 'assistant') return null;
      if (typeof msg.content !== 'string') return null;
      if (typeof msg.timestamp !== 'string') return null;
      const mode = msg.mode === 'agent' || msg.mode === 'copilot' ? msg.mode : undefined;
      const codeChanges = Array.isArray(msg.codeChanges)
        ? msg.codeChanges
            .filter(
              (change) =>
                !!change &&
                typeof change === 'object' &&
                typeof (change as Record<string, unknown>).file === 'string' &&
                typeof (change as Record<string, unknown>).diff === 'string',
            )
            .map((change) => ({
              file: normalizeFilePath((change as Record<string, unknown>).file as string),
              diff: (change as Record<string, unknown>).diff as string,
            }))
        : undefined;
      return {
        id: typeof msg.id === 'string' ? msg.id : crypto.randomUUID(),
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
        timestamp: msg.timestamp,
        mode,
        codeChanges,
      } satisfies ChatMessage;
    })
    .filter((message): message is ChatMessage => !!message)
    .slice(-MAX_PERSISTED_CHAT_MESSAGES);
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  java: 'java',
  go: 'go',
  rs: 'rust',
  cs: 'csharp',
  json: 'json',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  html: 'html',
  css: 'css',
  vue: 'vue',
  sh: 'bash',
  sql: 'sql',
};

const KEYWORDS_BY_LANGUAGE: Record<string, string[]> = {
  javascript: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'new', 'class', 'extends', 'import', 'from', 'export', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'this', 'null', 'undefined', 'true', 'false'],
  typescript: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'new', 'class', 'extends', 'implements', 'interface', 'type', 'enum', 'import', 'from', 'export', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'public', 'private', 'protected', 'readonly', 'static', 'as', 'unknown', 'never', 'void', 'null', 'undefined', 'true', 'false'],
  python: ['def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'is', 'not', 'and', 'or', 'from', 'import', 'as', 'try', 'except', 'finally', 'raise', 'with', 'pass', 'break', 'continue', 'True', 'False', 'None'],
  java: ['class', 'public', 'private', 'protected', 'static', 'final', 'void', 'int', 'long', 'double', 'boolean', 'if', 'else', 'switch', 'case', 'for', 'while', 'return', 'new', 'try', 'catch', 'finally', 'throw', 'throws', 'import', 'package', 'extends', 'implements', 'null', 'true', 'false'],
  go: ['package', 'import', 'func', 'type', 'struct', 'interface', 'map', 'chan', 'var', 'const', 'if', 'else', 'for', 'range', 'switch', 'case', 'return', 'defer', 'go', 'select', 'true', 'false', 'nil'],
  rust: ['fn', 'let', 'mut', 'pub', 'impl', 'trait', 'struct', 'enum', 'match', 'if', 'else', 'for', 'while', 'loop', 'return', 'use', 'mod', 'crate', 'self', 'super', 'where', 'as', 'true', 'false'],
  csharp: ['namespace', 'class', 'public', 'private', 'protected', 'internal', 'static', 'void', 'int', 'string', 'bool', 'if', 'else', 'for', 'foreach', 'while', 'switch', 'case', 'return', 'new', 'using', 'try', 'catch', 'finally', 'throw', 'null', 'true', 'false'],
  json: ['true', 'false', 'null'],
  yaml: ['true', 'false', 'null', 'yes', 'no', 'on', 'off'],
  html: ['html', 'head', 'body', 'div', 'span', 'script', 'style', 'template', 'slot'],
  css: ['display', 'position', 'relative', 'absolute', 'fixed', 'flex', 'grid', 'block', 'none', 'color', 'background', 'padding', 'margin', 'border', 'font', 'width', 'height'],
  bash: ['if', 'then', 'else', 'fi', 'for', 'in', 'do', 'done', 'case', 'esac', 'function', 'return', 'export', 'local', 'echo'],
  sql: ['select', 'from', 'where', 'join', 'left', 'right', 'inner', 'outer', 'group', 'order', 'by', 'insert', 'into', 'update', 'delete', 'create', 'alter', 'drop', 'table', 'index', 'and', 'or', 'not', 'null'],
  markdown: ['#', '##', '###', '####', '-', '*', '>'],
  vue: ['template', 'script', 'style', 'setup', 'ref', 'computed', 'watch', 'defineProps', 'defineEmits'],
  text: [],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function languageForHighlight(language: string): string {
  const normalized = language.toLowerCase();
  if (normalized === 'js' || normalized === 'jsx') return 'javascript';
  if (normalized === 'ts' || normalized === 'tsx') return 'typescript';
  if (normalized === 'yml') return 'yaml';
  if (normalized in KEYWORDS_BY_LANGUAGE) return normalized;
  return 'text';
}

function applyTokenPlaceholders(
  source: string,
  pattern: RegExp,
  className: string,
  placeholders: Array<{ key: string; html: string }>,
): string {
  const makePlaceholderKey = (index: number): string => {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz';
    let n = index;
    let token = '';
    do {
      token = alphabet[n % alphabet.length] + token;
      n = Math.floor(n / alphabet.length) - 1;
    } while (n >= 0);
    return `__TOK_${token.toUpperCase()}__`;
  };

  return source.replace(pattern, (match) => {
    const key = makePlaceholderKey(placeholders.length);
    placeholders.push({
      key,
      html: `<span class="${className}">${match}</span>`,
    });
    return key;
  });
}

function highlightCodeLine(line: string, language: string): string {
  const lang = languageForHighlight(language);
  const placeholders: Array<{ key: string; html: string }> = [];
  let working = escapeHtml(line);

  const stringPattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g;
  working = applyTokenPlaceholders(working, stringPattern, 'text-amber-700', placeholders);

  const commentPattern =
    lang === 'python' || lang === 'bash' || lang === 'yaml'
      ? /#.*$/g
      : lang === 'html' || lang === 'vue'
        ? /&lt;!--.*?--&gt;/g
        : lang === 'sql'
          ? /--.*$/g
          : /\/\/.*$/g;
  working = applyTokenPlaceholders(working, commentPattern, 'text-emerald-700', placeholders);

  if (lang === 'markdown') {
    working = applyTokenPlaceholders(working, /^&gt;.*$/g, 'text-sky-700', placeholders);
    working = applyTokenPlaceholders(working, /^#{1,6}\s.*$/g, 'text-fuchsia-700 font-semibold', placeholders);
    working = applyTokenPlaceholders(working, /```.*|`[^`]+`/g, 'text-amber-700', placeholders);
  }

  const keywords = KEYWORDS_BY_LANGUAGE[lang] || [];
  if (keywords.length > 0) {
    const keywordRegex = new RegExp(`\\b(${keywords.map(escapeRegExp).join('|')})\\b`, 'gi');
    working = applyTokenPlaceholders(working, keywordRegex, 'text-indigo-700', placeholders);
  }

  working = applyTokenPlaceholders(working, /\b\d+(?:\.\d+)?\b/g, 'text-cyan-700', placeholders);
  working = applyTokenPlaceholders(working, /[{}()[\];,.]/g, 'text-slate-600', placeholders);

  placeholders.forEach((entry) => {
    working = working.replaceAll(entry.key, entry.html);
  });

  return working || '&nbsp;';
}

const HighlightedCodePreview: React.FC<{ content: string; language: string }> = ({ content, language }) => {
  const lines = useMemo(() => content.split('\n'), [content]);

  return (
    <div className="h-full w-full bg-zinc-50">
      <pre className="pt-4 pb-4 pl-4 pr-12 text-xs font-mono leading-5 text-zinc-900 min-h-full">
        {lines.map((line, index) => (
          <div key={index} className="grid grid-cols-[42px_1fr] gap-3">
            <span className="text-right text-zinc-500 select-none">{index + 1}</span>
            <span className="whitespace-pre" dangerouslySetInnerHTML={{ __html: highlightCodeLine(line, language) }} />
          </div>
        ))}
      </pre>
    </div>
  );
};

function normalizeFilePath(input: string): string {
  return input
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .trim();
}

function inferLanguage(filePath: string): string {
  const normalized = normalizeFilePath(filePath);
  const ext = normalized.includes('.') ? normalized.split('.').pop()?.toLowerCase() || '' : '';
  return EXTENSION_TO_LANGUAGE[ext] || 'text';
}

function getDefaultFileContent(filePath: string): string {
  const ext = normalizeFilePath(filePath).split('.').pop()?.toLowerCase() || '';
  if (ext === 'py') return 'def main() -> None:\n    pass\n';
  if (ext === 'ts') return 'export function handler(): void {\n  // TODO: implement\n}\n';
  if (ext === 'js') return 'export function handler() {\n  // TODO: implement\n}\n';
  if (ext === 'vue') {
    return `<template>\n  <div class="container">\n    <!-- TODO -->\n  </div>\n</template>\n\n<script setup lang="ts">\n</script>\n\n<style scoped>\n.container {\n}\n</style>\n`;
  }
  if (ext === 'md') return '# Notes\n\n';
  return '';
}

function applyFileChangeToCodeFiles(tree: CodeFile[], filePath: string, newContent: string): CodeFile[] {
  const normalizedPath = normalizeFilePath(filePath);
  const parts = normalizedPath.split('/').filter(Boolean);
  if (parts.length === 0) return tree;

  const visit = (nodes: CodeFile[], index: number, prefix: string): CodeFile[] => {
    const segment = parts[index];
    const isLeaf = index === parts.length - 1;

    if (isLeaf) {
      const fileName = segment;
      const fileNode: CodeFile = {
        name: fileName,
        path: `${prefix}${fileName}`,
        type: 'file',
        language: inferLanguage(normalizedPath),
        content: newContent,
        lines: newContent.split('\n').length,
        size: newContent.length,
      };

      const existingFile = nodes.find((node) => node.type === 'file' && node.name === fileName);
      if (!existingFile) return [...nodes, fileNode];
      return nodes.map((node) => (node === existingFile ? fileNode : node));
    }

    const dirName = `${segment}/`;
    const dirPath = `${prefix}${dirName}`;
    const existingDir = nodes.find((node) => node.type === 'dir' && node.name === dirName);

    if (!existingDir) {
      return [
        ...nodes,
        {
          name: dirName,
          path: dirPath,
          type: 'dir',
          children: visit([], index + 1, dirPath),
        },
      ];
    }

    return nodes.map((node) =>
      node === existingDir
        ? {
            ...node,
            children: visit(node.children || [], index + 1, dirPath),
          }
        : node,
    );
  };

  return visit(tree, 0, '');
}

function getCodeFileContentByPath(tree: CodeFile[], filePath: string): string | null {
  const target = normalizeFilePath(filePath);
  const visit = (nodes: CodeFile[], parentPath = ''): string | null => {
    for (const node of nodes) {
      const fullPath = normalizeFilePath(parentPath ? `${parentPath}${node.name}` : node.name);
      if (node.type === 'file' && fullPath === target) {
        return node.content ?? '';
      }
      if (node.type === 'dir') {
        const nested = visit(node.children || [], `${parentPath}${node.name}`);
        if (nested !== null) return nested;
      }
    }
    return null;
  };
  return visit(tree);
}

function countCodeFiles(nodes: CodeFile[]): number {
  let count = 0;
  nodes.forEach((node) => {
    if (node.type === 'file') {
      count += 1;
    } else {
      count += countCodeFiles(node.children || []);
    }
  });
  return count;
}

function filterCodeFiles(nodes: CodeFile[], query: string, parentPath = ''): CodeFile[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return nodes;

  const result: CodeFile[] = [];

  nodes.forEach((node) => {
    const fullPath = normalizeFilePath(parentPath ? `${parentPath}${node.name}` : node.name).toLowerCase();

    if (node.type === 'file') {
      if (fullPath.includes(normalizedQuery)) result.push(node);
      return;
    }

    const filteredChildren = filterCodeFiles(node.children || [], query, `${parentPath}${node.name}`);
    if (fullPath.includes(normalizedQuery) || filteredChildren.length > 0) {
      result.push({
        ...node,
        children: filteredChildren,
      });
    }
  });

  return result;
}

function compactPromptText(value: string, maxChars = STAGE7_RECENT_MESSAGE_CHAR_LIMIT): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars)}...`;
}

function buildRecentConversationContext(
  messages: ChatMessage[],
  options?: { limit?: number; charLimit?: number; includeFiles?: boolean },
): string {
  const limit = options?.limit ?? STAGE7_RECENT_MESSAGE_LIMIT;
  const charLimit = options?.charLimit ?? STAGE7_RECENT_MESSAGE_CHAR_LIMIT;
  const includeFiles = options?.includeFiles ?? true;
  const relevant = messages
    .filter((message) => message.id !== 'stage7-welcome')
    .slice(-limit);

  if (relevant.length === 0) return 'none';

  return relevant
    .map((message) => {
      const role = message.role === 'user' ? 'User' : 'Assistant';
      const files =
        includeFiles && message.codeChanges && message.codeChanges.length > 0
          ? ` | Files: ${message.codeChanges
              .slice(0, 2)
              .map((change) => change.file)
              .join(', ')}`
          : '';
      return `${role}: ${compactPromptText(message.content, charLimit)}${files}`;
    })
    .join('\n');
}

function hasActionableIntent(request: string): boolean {
  const text = request.toLowerCase();
  const actionTerms = [
    'add',
    'create',
    'implement',
    'refactor',
    'fix',
    'update',
    'change',
    'write',
    'generate',
    'remove',
    'delete',
    'migrate',
    'convert',
    'optimize',
    'patch',
    'build',
    'edit',
    'modify',
  ];
  return actionTerms.some((term) => text.includes(term));
}

function resolveChatMode(request: string): ChatMode {
  if (hasActionableIntent(request)) return 'agent';
  return 'copilot';
}

const CODE_CONTEXT_HINT_REGEX =
  /\b(this|that|above|current|selected|file|function|class|code|line|error|bug|stack|trace)\b/;

function isAcknowledgementInput(request: string): boolean {
  const normalized = request.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return false;
  const acknowledgementPattern =
    /^(ok|okay|k|kk|got it|noted|sure|sounds good|thanks|thank you|cool|great|done|yep|yes|works|perfect|fine|continue|go ahead|proceed|all good|yes please)[.!?]*$/i;
  return acknowledgementPattern.test(normalized);
}

function shouldUseLightweightContext(request: string): boolean {
  const normalized = request.trim().toLowerCase();
  if (!normalized) return true;
  if (hasActionableIntent(normalized)) return false;
  if (normalized.includes('?')) return false;
  if (CODE_CONTEXT_HINT_REGEX.test(normalized)) return false;
  const words = normalized.split(/\s+/).filter(Boolean);
  return words.length <= 6;
}

function shouldIncludeCodeContext(request: string, mode: ChatMode): boolean {
  if (mode === 'agent') return true;
  const normalized = request.toLowerCase();
  return CODE_CONTEXT_HINT_REGEX.test(normalized);
}

function normalizeStringList(value: unknown, maxItems = 6): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

function buildAgentMessageContent({
  summary,
  plan,
  validation,
  questions,
}: {
  summary: string;
  plan: string[];
  validation: string[];
  questions: string[];
}): string {
  const parts: string[] = [];
  if (summary) parts.push(summary);
  if (plan.length > 0) {
    parts.push(`Plan\n${plan.map((item, index) => `${index + 1}. ${item}`).join('\n')}`);
  }
  if (validation.length > 0) {
    parts.push(`Validation\n${validation.map((item, index) => `${index + 1}. ${item}`).join('\n')}`);
  }
  if (questions.length > 0) {
    parts.push(`Needs Input\n${questions.map((item, index) => `${index + 1}. ${item}`).join('\n')}`);
  }
  return parts.join('\n\n').trim();
}

function parseAssistantPayload(
  text: string,
  mode: ChatMode,
): {
  content: string;
  changes: { file: string; diff: string }[];
  plan: string[];
  validation: string[];
  questions: string[];
} {
  const jsonText = extractJsonObject(text);
  if (!jsonText) {
    return {
      content: text,
      changes: [],
      plan: [],
      validation: [],
      questions: [],
    };
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const rawChanges = Array.isArray(parsed.changes)
      ? (parsed.changes as Array<Record<string, unknown>>)
      : Array.isArray(parsed.edits)
        ? (parsed.edits as Array<Record<string, unknown>>)
        : Array.isArray(parsed.files)
          ? (parsed.files as Array<Record<string, unknown>>)
          : [];
    const changes = rawChanges
      .map((change) => ({
        file: normalizeFilePath(
          typeof change.file === 'string'
            ? change.file
            : typeof change.path === 'string'
              ? change.path
              : typeof change.filename === 'string'
                ? change.filename
                : '',
        ),
        diff:
          typeof change.diff === 'string'
            ? change.diff
            : typeof change.content === 'string'
              ? change.content
              : typeof change.code === 'string'
                ? change.code
                : '',
      }))
      .filter((change) => !!change.file && typeof change.diff === 'string');
    const summary =
      typeof parsed.content === 'string'
        ? parsed.content
        : typeof parsed.summary === 'string'
          ? parsed.summary
          : typeof parsed.response === 'string'
            ? parsed.response
            : typeof parsed.message === 'string'
              ? parsed.message
              : typeof parsed.analysis === 'string'
                ? parsed.analysis
                : '';
    const plan = normalizeStringList(
      parsed.plan ?? parsed.steps ?? parsed.nextSteps,
      5,
    );
    const validation = normalizeStringList(
      parsed.validation ??
        parsed.validationChecklist ??
        parsed.checklist ??
        parsed.checks,
      5,
    );
    const questions = normalizeStringList(
      parsed.questions ?? parsed.blockers,
      5,
    );
    const fallbackContent =
      typeof parsed.result === 'string'
        ? parsed.result
        : typeof parsed.output === 'string'
          ? parsed.output
          : '';
    const content =
      mode === 'agent'
        ? buildAgentMessageContent({ summary, plan, validation, questions }) ||
          summary ||
          fallbackContent ||
          text
        : summary || fallbackContent || text;
    return {
      content,
      changes,
      plan,
      validation,
      questions,
    };
  } catch {
    return {
      content: text,
      changes: [],
      plan: [],
      validation: [],
      questions: [],
    };
  }
}

const FileTreeNode: React.FC<{
  node: CodeFile;
  depth: number;
  selectedFile: string | null;
  onSelect: (path: string) => void;
  parentPath?: string;
}> = ({ node, depth, selectedFile, onSelect, parentPath = '' }) => {
  const [open, setOpen] = useState(depth < 2);
  const fullPath = parentPath ? `${parentPath}${node.name}` : node.name;

  if (node.type === 'dir') {
    return (
      <div>
        <button
          className="flex items-center gap-1 py-0.5 px-1 rounded w-full text-left text-xs hover:bg-accent/50 transition-colors"
          style={{ paddingLeft: depth * 12 + 4 }}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" /> : <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />}
          <FolderOpen className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="font-mono truncate">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child, i) => (
            <FileTreeNode
              key={`${fullPath}-${child.name}-${i}`}
              node={child}
              depth={depth + 1}
              selectedFile={selectedFile}
              onSelect={onSelect}
              parentPath={fullPath}
            />
          ))}
      </div>
    );
  }

  const normalized = normalizeFilePath(fullPath);
  return (
    <button
      className={`flex items-center gap-1 py-0.5 px-1 rounded w-full text-left text-xs transition-colors ${
        selectedFile === normalized ? 'bg-primary/20 text-primary' : 'hover:bg-accent/50'
      }`}
      style={{ paddingLeft: depth * 12 + 4 }}
      onClick={() => onSelect(normalized)}
    >
      <span className="w-3 shrink-0" />
      <FileCode className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <span className="font-mono truncate">{node.name}</span>
    </button>
  );
};

export const ContinuousModernizationStage: React.FC = () => {
  const { activeProjectId, getActiveProject, setModernizedFiles, updateSettings, logStageFailure, setStageDraft } = useProjectStore();
  const { notifyStageFailed } = useStageNotifications();
  const { user } = useAuthStore();
  const project = getActiveProject();
  const stage = project?.stages[CONTINUOUS_STAGE_INDEX];
  const stageDraft = (stage?.draftData || {}) as {
    chatMessages?: unknown;
    githubRepoUrl?: string;
    githubBranch?: string;
    githubCommitMessage?: string;
    githubSyncStatus?: 'idle' | 'success' | 'failed';
    githubSyncSummary?: string;
    githubSyncLastAt?: string;
  };
  const restoredMessages = useMemo(
    () => normalizePersistedMessages(stageDraft.chatMessages),
    [stageDraft.chatMessages],
  );

  const configuredModelOptions = useMemo(() => {
    if (!project) return [] as Array<{ id: string; label: string; provider: string }>;
    const providers = listLLMProviders(project.id);
    const dedupe = new Set<string>();
    const result: Array<{ id: string; label: string; provider: string }> = [];

    providers.forEach((provider) => {
      provider.available_models.forEach((modelName) => {
        const normalizedModel = modelName.trim();
        if (!normalizedModel) return;
        const id = `${provider.id}::${normalizedModel}`;
        if (dedupe.has(id)) return;
        dedupe.add(id);
        result.push({
          id,
          label: normalizedModel,
          provider: provider.name,
        });
      });
    });

    return result;
  }, [project]);

  const selectedModel = useMemo(() => {
    if (!project) return '';
    const fromSettings = project.settings.primaryAiModel || '';
    if (configuredModelOptions.some((model) => model.id === fromSettings)) return fromSettings;
    if (configuredModelOptions.length > 0) return configuredModelOptions[0].id;
    return fromSettings;
  }, [project, configuredModelOptions]);
  const initialFiles = project?.modernizedFiles || [];

  const [workingFiles, setWorkingFiles] = useState<CodeFile[]>(initialFiles);
  const [messages, setMessages] = useState<ChatMessage[]>(
    restoredMessages.length > 0 ? restoredMessages : [createWelcomeMessage()],
  );
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [editorBuffers, setEditorBuffers] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [explorerQuery, setExplorerQuery] = useState('');
  const [githubRepoUrl, setGitHubRepoUrl] = useState(stageDraft.githubRepoUrl || '');
  const [githubBranch, setGitHubBranch] = useState(stageDraft.githubBranch || '');
  const [githubCommitMessage, setGitHubCommitMessage] = useState(
    stageDraft.githubCommitMessage || 'chore(modernization): apply modernization updates',
  );
  const [githubSyncStatus, setGitHubSyncStatus] = useState<'idle' | 'success' | 'failed'>(
    stageDraft.githubSyncStatus || 'idle',
  );
  const [githubSyncSummary, setGitHubSyncSummary] = useState(stageDraft.githubSyncSummary || '');
  const [githubSyncLastAt, setGitHubSyncLastAt] = useState(stageDraft.githubSyncLastAt || '');
  const [githubToken, setGitHubToken] = useState('');
  const [githubAuthUser, setGitHubAuthUser] = useState('');
  const [isAuthenticatingGitHub, setIsAuthenticatingGitHub] = useState(false);
  const [syncingGitHubAction, setSyncingGitHubAction] = useState<'pull' | 'push' | null>(null);
  const [gitDialogOpen, setGitDialogOpen] = useState(false);
  const [draftReadyProjectId, setDraftReadyProjectId] = useState<string | null>(project?.id || null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const highlightContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setWorkingFiles(project?.modernizedFiles || []);
    setMessages(restoredMessages.length > 0 ? restoredMessages : [createWelcomeMessage()]);
    setSelectedFile(null);
    setOpenTabs([]);
    setEditorBuffers({});
    setDirtyFiles({});
    setGitHubRepoUrl(stageDraft.githubRepoUrl || '');
    setGitHubBranch(stageDraft.githubBranch || '');
    setGitHubCommitMessage(
      stageDraft.githubCommitMessage || 'chore(modernization): apply modernization updates',
    );
    setGitHubSyncStatus(stageDraft.githubSyncStatus || 'idle');
    setGitHubSyncSummary(stageDraft.githubSyncSummary || '');
    setGitHubSyncLastAt(stageDraft.githubSyncLastAt || '');
    setGitHubToken('');
    setGitHubAuthUser('');
    setIsAuthenticatingGitHub(false);
    setSyncingGitHubAction(null);
    setGitDialogOpen(false);
    setDraftReadyProjectId(project?.id || null);
  }, [project?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!activeProjectId || draftReadyProjectId !== activeProjectId) return;
    setStageDraft(activeProjectId, CONTINUOUS_STAGE_INDEX, {
      chatMessages: messages.slice(-MAX_PERSISTED_CHAT_MESSAGES),
    });
  }, [activeProjectId, draftReadyProjectId, messages, setStageDraft]);

  useEffect(() => {
    if (!project || configuredModelOptions.length === 0) return;
    if (configuredModelOptions.some((model) => model.id === project.settings.primaryAiModel)) return;

    const fallback =
      configuredModelOptions.find((model) => model.id !== project.settings.validationAiModel)?.id ||
      configuredModelOptions[0]?.id;
    if (!fallback || fallback === project.settings.primaryAiModel) return;

    updateSettings(project.id, { primaryAiModel: fallback });
  }, [
    configuredModelOptions,
    project?.id,
    project?.settings.primaryAiModel,
    project?.settings.validationAiModel,
    updateSettings,
  ]);

  const filteredFiles = useMemo(
    () => filterCodeFiles(workingFiles, explorerQuery),
    [workingFiles, explorerQuery],
  );
  const totalFileCount = useMemo(() => countCodeFiles(workingFiles), [workingFiles]);
  const unsavedCount = useMemo(
    () => Object.values(dirtyFiles).filter(Boolean).length,
    [dirtyFiles],
  );
  const currentLanguage = useMemo(
    () => (selectedFile ? inferLanguage(selectedFile) : 'text'),
    [selectedFile],
  );

  const openFileInEditor = useCallback(
    (path: string, fallbackContent?: string) => {
      const normalized = normalizeFilePath(path);
      if (!normalized) return;
      const existing = getCodeFileContentByPath(workingFiles, normalized);
      const content = existing ?? fallbackContent ?? '';

      setEditorBuffers((prev) =>
        Object.prototype.hasOwnProperty.call(prev, normalized)
          ? prev
          : { ...prev, [normalized]: content },
      );
      setOpenTabs((prev) => (prev.includes(normalized) ? prev : [...prev, normalized]));
      setSelectedFile(normalized);
    },
    [workingFiles],
  );

  const closeEditorTab = useCallback((tabPath: string) => {
    setOpenTabs((previousTabs) => {
      const nextTabs = previousTabs.filter((tab) => tab !== tabPath);
      setSelectedFile((current) => {
        if (current !== tabPath) return current;
        if (nextTabs.length === 0) return null;
        const removedIndex = previousTabs.indexOf(tabPath);
        return nextTabs[Math.max(0, Math.min(removedIndex, nextTabs.length - 1))];
      });
      return nextTabs;
    });
  }, []);

  const currentEditorValue = useMemo(() => {
    if (!selectedFile) return '';
    if (Object.prototype.hasOwnProperty.call(editorBuffers, selectedFile)) {
      return editorBuffers[selectedFile];
    }
    return getCodeFileContentByPath(workingFiles, selectedFile) ?? '';
  }, [selectedFile, editorBuffers, workingFiles]);

  const persistFilePaths = useCallback(
    (paths: string[]) => {
      if (!activeProjectId || paths.length === 0) return;

      let updated = [...workingFiles];
      paths.forEach((path) => {
        const content = editorBuffers[path] ?? getCodeFileContentByPath(updated, path) ?? '';
        updated = applyFileChangeToCodeFiles(updated, path, content);
      });

      setWorkingFiles(updated);
      setModernizedFiles(activeProjectId, updated);
      setDirtyFiles((prev) => {
        const next = { ...prev };
        paths.forEach((path) => {
          next[path] = false;
        });
        return next;
      });
    },
    [activeProjectId, editorBuffers, setModernizedFiles, workingFiles],
  );

  const handleSaveCurrent = useCallback(() => {
    if (!selectedFile) return;
    if (!dirtyFiles[selectedFile]) return;
    persistFilePaths([selectedFile]);
    toast({
      title: 'File saved',
      description: selectedFile,
    });
  }, [selectedFile, dirtyFiles, persistFilePaths]);

  const handleSaveAll = useCallback(() => {
    const dirtyPaths = Object.entries(dirtyFiles)
      .filter(([, dirty]) => dirty)
      .map(([path]) => path);
    if (dirtyPaths.length === 0) return;
    persistFilePaths(dirtyPaths);
    toast({
      title: 'All changes saved',
      description: `${dirtyPaths.length} file(s) persisted.`,
    });
  }, [dirtyFiles, persistFilePaths]);

  const persistGitHubSyncDraft = useCallback(
    (data: Record<string, unknown>) => {
      if (!activeProjectId) return;
      setStageDraft(activeProjectId, CONTINUOUS_STAGE_INDEX, data);
    },
    [activeProjectId, setStageDraft],
  );

  const handleAuthenticateGitHub = useCallback(async (): Promise<boolean> => {
    const token = githubToken.trim();
    if (!token) {
      toast({
        title: 'GitHub token required',
        description: 'Enter a GitHub personal access token to authenticate.',
        variant: 'destructive',
      });
      return false;
    }

    if (githubAuthUser) return true;

    setIsAuthenticatingGitHub(true);
    try {
      const identity = await verifyGitHubAuth(token, githubRepoUrl.trim() || undefined);
      setGitHubAuthUser(identity.login);
      toast({
        title: 'GitHub authenticated',
        description: `Signed in as ${identity.login}.`,
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'GitHub authentication failed.';
      setGitHubAuthUser('');
      toast({
        title: 'Authentication failed',
        description: message,
        variant: 'destructive',
      });
      return false;
    } finally {
      setIsAuthenticatingGitHub(false);
    }
  }, [githubAuthUser, githubRepoUrl, githubToken, toast]);

  const buildFilesForGitHubPush = useCallback(() => {
    let filesForPush = [...workingFiles];
    const dirtyPaths = Object.entries(dirtyFiles)
      .filter(([, dirty]) => dirty)
      .map(([path]) => path);

    if (dirtyPaths.length > 0) {
      dirtyPaths.forEach((path) => {
        const content = editorBuffers[path] ?? getCodeFileContentByPath(filesForPush, path) ?? '';
        filesForPush = applyFileChangeToCodeFiles(filesForPush, path, content);
      });
      if (activeProjectId) {
        setWorkingFiles(filesForPush);
        setModernizedFiles(activeProjectId, filesForPush);
        setDirtyFiles((prev) => {
          const next = { ...prev };
          dirtyPaths.forEach((path) => {
            next[path] = false;
          });
          return next;
        });
      }
    }

    return filesForPush;
  }, [activeProjectId, dirtyFiles, editorBuffers, setModernizedFiles, workingFiles]);

  const handlePullFromGitHub = useCallback(async () => {
    if (!project || !activeProjectId) return;

    const repoUrl = githubRepoUrl.trim();
    const branch = githubBranch.trim();
    const commitMessage = githubCommitMessage.trim();

    if (!repoUrl) {
      toast({
        title: 'Repository URL required',
        description: 'Provide a GitHub repository URL.',
        variant: 'destructive',
      });
      return;
    }

    if (!(await handleAuthenticateGitHub())) return;
    const token = githubToken.trim();

    setSyncingGitHubAction('pull');
    setGitHubSyncStatus('idle');
    setGitHubSyncSummary('');

    persistGitHubSyncDraft({
      githubRepoUrl: repoUrl,
      githubBranch: branch,
      githubCommitMessage: commitMessage,
      githubSyncStatus: 'idle',
      githubSyncSummary: '',
    });

    try {
      const result = await pullFilesFromGitHub({
        repoUrl,
        token,
        branch: branch || undefined,
      });

      let pulledTree: CodeFile[] = [];
      result.files.forEach((file) => {
        pulledTree = applyFileChangeToCodeFiles(pulledTree, file.path, file.content);
      });

      setWorkingFiles(pulledTree);
      setModernizedFiles(activeProjectId, pulledTree);
      setEditorBuffers({});
      setDirtyFiles({});
      setOpenTabs([]);
      setSelectedFile(null);
      const completedAt = new Date().toISOString();
      setGitHubBranch(result.branch);
      setGitHubSyncStatus('success');
      setGitHubSyncSummary(result.summary);
      setGitHubSyncLastAt(completedAt);
      persistGitHubSyncDraft({
        githubRepoUrl: repoUrl,
        githubBranch: result.branch,
        githubCommitMessage: commitMessage,
        githubSyncStatus: 'success',
        githubSyncSummary: result.summary,
        githubSyncLastAt: completedAt,
      });

      toast({
        title: 'GitHub pull complete',
        description: result.summary,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'GitHub pull failed.';
      const failedAt = new Date().toISOString();
      setGitHubSyncStatus('failed');
      setGitHubSyncSummary(message);
      setGitHubSyncLastAt(failedAt);
      persistGitHubSyncDraft({
        githubRepoUrl: repoUrl,
        githubBranch: branch,
        githubCommitMessage: commitMessage,
        githubSyncStatus: 'failed',
        githubSyncSummary: message,
        githubSyncLastAt: failedAt,
      });
      logStageFailure(activeProjectId, CONTINUOUS_STAGE_INDEX, `GitHub pull failed: ${message}`);
      notifyStageFailed(CONTINUOUS_STAGE_INDEX, message);
      toast({
        title: 'GitHub pull failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setSyncingGitHubAction(null);
    }
  }, [
    activeProjectId,
    githubBranch,
    githubCommitMessage,
    githubRepoUrl,
    githubToken,
    handleAuthenticateGitHub,
    logStageFailure,
    notifyStageFailed,
    persistGitHubSyncDraft,
    project,
    setModernizedFiles,
  ]);

  const handlePushToGitHub = useCallback(async () => {
    if (!project || !activeProjectId) return;

    const repoUrl = githubRepoUrl.trim();
    const branch = githubBranch.trim();
    const commitMessage = githubCommitMessage.trim() || 'chore(modernization): apply modernization updates';

    if (!repoUrl) {
      toast({
        title: 'Repository URL required',
        description: 'Provide a GitHub repository URL.',
        variant: 'destructive',
      });
      return;
    }

    if (!(await handleAuthenticateGitHub())) return;
    const token = githubToken.trim();

    const filesForPush = buildFilesForGitHubPush();
    if (countCodeFiles(filesForPush) === 0) {
      toast({
        title: 'No files to push',
        description: 'Modernized files are empty. Generate or edit files before pushing.',
        variant: 'destructive',
      });
      return;
    }

    setSyncingGitHubAction('push');
    setGitHubSyncStatus('idle');
    setGitHubSyncSummary('');

    persistGitHubSyncDraft({
      githubRepoUrl: repoUrl,
      githubBranch: branch,
      githubCommitMessage: commitMessage,
      githubSyncStatus: 'idle',
      githubSyncSummary: '',
    });

    try {
      const result = await pushFilesToGitHub({
        repoUrl,
        token,
        branch: branch || undefined,
        commitMessage,
        files: filesForPush,
      });

      const completedAt = new Date().toISOString();
      setGitHubBranch(result.branch);
      setGitHubSyncStatus('success');
      setGitHubSyncSummary(result.summary);
      setGitHubSyncLastAt(completedAt);
      setGitDialogOpen(false);
      persistGitHubSyncDraft({
        githubRepoUrl: repoUrl,
        githubBranch: result.branch,
        githubCommitMessage: commitMessage,
        githubSyncStatus: 'success',
        githubSyncSummary: result.summary,
        githubSyncLastAt: completedAt,
      });

      if (user?.id) {
        addGitSyncLog(project.id, user.id, `${commitMessage} (${result.commitHash})`);
      }

      toast({
        title: 'GitHub push complete',
        description: result.summary,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'GitHub push failed.';
      const failedAt = new Date().toISOString();
      setGitHubSyncStatus('failed');
      setGitHubSyncSummary(message);
      setGitHubSyncLastAt(failedAt);
      persistGitHubSyncDraft({
        githubRepoUrl: repoUrl,
        githubBranch: branch,
        githubCommitMessage: commitMessage,
        githubSyncStatus: 'failed',
        githubSyncSummary: message,
        githubSyncLastAt: failedAt,
      });
      logStageFailure(activeProjectId, CONTINUOUS_STAGE_INDEX, `GitHub push failed: ${message}`);
      notifyStageFailed(CONTINUOUS_STAGE_INDEX, message);
      toast({
        title: 'GitHub push failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setSyncingGitHubAction(null);
    }
  }, [
    activeProjectId,
    buildFilesForGitHubPush,
    githubBranch,
    githubCommitMessage,
    githubRepoUrl,
    githubToken,
    handleAuthenticateGitHub,
    logStageFailure,
    notifyStageFailed,
    persistGitHubSyncDraft,
    project,
    user?.id,
  ]);

  const handleDiscardCurrent = useCallback(() => {
    if (!selectedFile) return;
    const persisted = getCodeFileContentByPath(workingFiles, selectedFile) ?? '';
    setEditorBuffers((prev) => ({ ...prev, [selectedFile]: persisted }));
    setDirtyFiles((prev) => ({ ...prev, [selectedFile]: false }));
    toast({
      title: 'Changes discarded',
      description: selectedFile,
    });
  }, [selectedFile, workingFiles]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (selectedFile && dirtyFiles[selectedFile]) {
        handleSaveCurrent();
        return;
      }
      handleSaveAll();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedFile, dirtyFiles, handleSaveCurrent, handleSaveAll]);

  const handleCreateFile = useCallback(() => {
    if (!activeProjectId) return;
    const rawPath = window.prompt('Enter new file path (example: src/services/order.ts)');
    if (!rawPath) return;

    const newPath = normalizeFilePath(rawPath);
    if (!newPath || newPath.endsWith('/')) {
      toast({
        title: 'Invalid path',
        description: 'Provide a valid file path including a filename.',
        variant: 'destructive',
      });
      return;
    }

    const existing = getCodeFileContentByPath(workingFiles, newPath);
    if (existing !== null) {
      openFileInEditor(newPath, existing);
      toast({
        title: 'File already exists',
        description: newPath,
      });
      return;
    }

    const starter = getDefaultFileContent(newPath);
    const updated = applyFileChangeToCodeFiles(workingFiles, newPath, starter);
    setWorkingFiles(updated);
    setModernizedFiles(activeProjectId, updated);
    setEditorBuffers((prev) => ({ ...prev, [newPath]: starter }));
    setDirtyFiles((prev) => ({ ...prev, [newPath]: false }));
    setOpenTabs((prev) => (prev.includes(newPath) ? prev : [...prev, newPath]));
    setSelectedFile(newPath);
    toast({
      title: 'File created',
      description: newPath,
    });
  }, [activeProjectId, openFileInEditor, setModernizedFiles, workingFiles]);

  const handleEditorChange = useCallback(
    (value: string) => {
      if (!selectedFile) return;
      setEditorBuffers((prev) => ({ ...prev, [selectedFile]: value }));
      const persisted = getCodeFileContentByPath(workingFiles, selectedFile) ?? '';
      setDirtyFiles((prev) => ({ ...prev, [selectedFile]: value !== persisted }));
    },
    [selectedFile, workingFiles],
  );

  const syncHighlightScroll = useCallback((event: React.UIEvent<HTMLTextAreaElement>) => {
    const preview = highlightContainerRef.current;
    if (!preview) return;
    preview.scrollTop = event.currentTarget.scrollTop;
    preview.scrollLeft = event.currentTarget.scrollLeft;
  }, []);

  const handleSend = useCallback(async () => {
    if (!input.trim() || isTyping || !project) return;

    if (configuredModelOptions.length === 0) {
      toast({
        title: 'No model configured',
        description: 'Add a model in Project Settings -> LLM Providers before using assistant chat.',
        variant: 'destructive',
      });
      return;
    }

    const currentInput = input.trim();
    const resolvedMode = resolveChatMode(currentInput);

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: currentInput,
      timestamp: new Date().toISOString(),
      mode: resolvedMode,
    };
    setMessages((previous) => [...previous, userMessage]);

    setInput('');
    setIsTyping(true);

    try {
      if (isAcknowledgementInput(currentInput)) {
        setMessages((previous) => [
          ...previous,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: 'Noted. Share the next modernization change and I will apply it.',
            timestamp: new Date().toISOString(),
            mode: 'copilot',
          },
        ]);
        return;
      }

      const useLightweightContext = shouldUseLightweightContext(currentInput);
      const includeCodeContext =
        shouldIncludeCodeContext(currentInput, resolvedMode) && !useLightweightContext;
      const selectedSnippet = includeCodeContext && selectedFile
        ? (editorBuffers[selectedFile] ?? getCodeFileContentByPath(workingFiles, selectedFile) ?? '').slice(
            0,
            STAGE7_ACTIVE_FILE_SNIPPET_LIMIT,
          )
        : '';
      const relatedOpenTabSnippets = includeCodeContext
        ? openTabs
            .filter((path) => path !== selectedFile)
            .slice(0, STAGE7_RELATED_TAB_LIMIT)
            .map((path) => {
              const source = editorBuffers[path] ?? getCodeFileContentByPath(workingFiles, path) ?? '';
              return `${path}:\n${source.slice(0, STAGE7_RELATED_TAB_SNIPPET_LIMIT)}`;
            })
            .join('\n\n')
        : '';
      const recentConversation = buildRecentConversationContext(
        messages,
        useLightweightContext
          ? {
              limit: STAGE7_LITE_RECENT_MESSAGE_LIMIT,
              charLimit: STAGE7_LITE_RECENT_MESSAGE_CHAR_LIMIT,
              includeFiles: false,
            }
          : undefined,
      );
      const projectContext = useLightweightContext
        ? [
            `Project: ${project.name}`,
            'Stage: 7 (Continuous Modernization)',
            `Codebase Source: ${
              project.codebaseSource
                ? `${project.codebaseSource.type}: ${project.codebaseSource.path}`
                : 'Not provided'
            }`,
          ].join('\n')
        : buildProjectContext(project, 7);

      const sharedContext = [
        `Strategy: ${resolvedMode}`,
        selectedFile ? `Active File: ${selectedFile}` : 'Active File: none',
        selectedSnippet ? `Active File Content (truncated):\n${selectedSnippet}` : '',
        relatedOpenTabSnippets ? `Related Open Tab Content (truncated):\n${relatedOpenTabSnippets}` : '',
        useLightweightContext
          ? `Open Tabs Count: ${openTabs.length}`
          : `Open Tabs: ${openTabs.length > 0 ? openTabs.slice(0, 4).join(', ') : 'none'}`,
        `Recent Conversation:\n${recentConversation}`,
        '',
        projectContext,
        '',
        `User Request: ${currentInput}`,
      ]
        .filter(Boolean)
        .join('\n');

      const prompt =
        resolvedMode === 'agent'
          ? [
              'You are an enterprise modernization coding agent (Stage 7).',
              'Goal: implement concrete modernization changes with minimal token usage.',
              'Output MUST be STRICT JSON:',
              '{"summary":"short text","plan":["step"],"changes":[{"file":"path","diff":"complete replacement file content"}],"validation":["check"],"questions":["needed user input"]}',
              'Rules:',
              '- Prefer direct code changes over explanation.',
              '- Keep summary/plan/validation/questions concise (max 3 each).',
              '- Include only files that must change; "diff" is full file content.',
              '- If blocked, return "changes": [] and one blocker in "questions".',
              '',
              sharedContext,
            ].join('\n')
          : useLightweightContext
            ? [
                'You are an enterprise modernization AI pair-programmer (Stage 7).',
                'The user sent a short conversational turn.',
                'Respond in one concise sentence.',
                'Do not return JSON unless the user explicitly requests code edits.',
                '',
                sharedContext,
              ].join('\n')
            : [
                'You are an enterprise modernization AI pair-programmer (Stage 7).',
                'Goal: minimal-token guidance.',
                'When edits are needed, return STRICT JSON:',
                '{"content":"short summary","changes":[{"file":"path","diff":"complete replacement file content"}]}',
                'Keep output concise and include only required file changes.',
                '',
                sharedContext,
              ].join('\n');

      const raw = await runAIText({
        project,
        stageIndex: 7,
        action: 'chat',
        llmRole: 'primary',
        prompt,
      });

      let payload = parseAssistantPayload(raw, resolvedMode);
      let normalizedChanges = payload.changes.map((change) => ({
        file: normalizeFilePath(change.file),
        diff: change.diff,
      }));

      if (
        resolvedMode === 'agent' &&
        normalizedChanges.length === 0 &&
        hasActionableIntent(currentInput)
      ) {
        const retryPrompt = [
          'Retry in execution-only mode.',
          'Previous response had no actionable file changes.',
          'Return STRICT JSON only:',
          '{"summary":"short text","plan":["step"],"changes":[{"file":"path","diff":"complete replacement file content"}],"validation":["check"],"questions":["needed user input"]}',
          'Include concrete file changes when feasible. No markdown.',
          '',
          `Original User Request: ${currentInput}`,
          `Previous Assistant Response (truncated): ${compactPromptText(raw, 360)}`,
          '',
          sharedContext,
        ].join('\n');

        const retryRaw = await runAIText({
          project,
          stageIndex: 7,
          action: 'chat',
          llmRole: 'primary',
          prompt: retryPrompt,
        });
        payload = parseAssistantPayload(retryRaw, 'agent');
        normalizedChanges = payload.changes.map((change) => ({
          file: normalizeFilePath(change.file),
          diff: change.diff,
        }));
      }

      const botMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: payload.content,
        timestamp: new Date().toISOString(),
        mode: resolvedMode,
        codeChanges: normalizedChanges,
      };
      setMessages((previous) => [...previous, botMessage]);

      if (normalizedChanges.length > 0 && activeProjectId) {
        let updated = [...workingFiles];
        normalizedChanges.forEach((change) => {
          updated = applyFileChangeToCodeFiles(updated, change.file, change.diff);
        });

        setWorkingFiles(updated);
        setModernizedFiles(activeProjectId, updated);
        setEditorBuffers((prev) => {
          const next = { ...prev };
          normalizedChanges.forEach((change) => {
            next[change.file] = change.diff;
          });
          return next;
        });
        setDirtyFiles((prev) => {
          const next = { ...prev };
          normalizedChanges.forEach((change) => {
            next[change.file] = false;
          });
          return next;
        });
        setOpenTabs((prev) => {
          const next = [...prev];
          normalizedChanges.forEach((change) => {
            if (!next.includes(change.file)) next.push(change.file);
          });
          return next;
        });
        setSelectedFile(normalizedChanges[0].file);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI request failed.';
      if (activeProjectId) {
        logStageFailure(activeProjectId, 7, message);
      }
      notifyStageFailed(7, message);
      toast({
        title: 'Assistant request failed',
        description: message,
        variant: 'destructive',
      });
      setMessages((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content:
            'I could not reach the configured project model. Check Project Settings -> LLM Providers and model selection.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  }, [
    activeProjectId,
    editorBuffers,
    input,
    isTyping,
    configuredModelOptions.length,
    messages,
    logStageFailure,
    notifyStageFailed,
    openTabs,
    project,
    selectedFile,
    selectedModel,
    setModernizedFiles,
    totalFileCount,
    workingFiles,
  ]);

  return (
    <div className="space-y-4 max-w-full">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Continuous Modernization</h2>
          <p className="text-sm text-muted-foreground">
            IDE mode for iterative modernization. Edit files directly or pair with AI.
          </p>
        </div>
        {project?.completed && (
          <div className="flex items-center gap-2">
            {githubSyncStatus === 'success' && (
              <Badge className="bg-success/10 text-success border-success/20">GitHub Synced</Badge>
            )}
            {githubSyncStatus === 'failed' && (
              <Badge variant="outline" className="text-destructive border-destructive/30">
                Last GitHub Sync Failed
              </Badge>
            )}
            <Button type="button" size="sm" onClick={() => setGitDialogOpen(true)}>
              GitHub Sync
            </Button>
          </div>
        )}
      </div>

      {project?.completed && (
        <Dialog open={gitDialogOpen} onOpenChange={setGitDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>GitHub Integration</DialogTitle>
              <DialogDescription>
                Configure GitHub sync to pull latest code or push modernization changes.
              </DialogDescription>
            </DialogHeader>

            <div className="grid md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <Label className="text-xs">GitHub Personal Access Token</Label>
                <Input
                  type="password"
                  value={githubToken}
                  onChange={(event) => {
                    const value = event.target.value;
                    setGitHubToken(value);
                    setGitHubAuthUser('');
                  }}
                  placeholder="github_pat_..."
                  className="mt-1 text-xs"
                />
              </div>
              <div className="md:col-span-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    void handleAuthenticateGitHub();
                  }}
                  disabled={isAuthenticatingGitHub || syncingGitHubAction !== null || !githubToken.trim()}
                >
                  {isAuthenticatingGitHub ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                      Authenticating...
                    </>
                  ) : (
                    'Authenticate GitHub'
                  )}
                </Button>
                {githubAuthUser ? (
                  <Badge className="bg-success/10 text-success border-success/20">
                    Authenticated: {githubAuthUser}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground">
                    Authentication Required
                  </Badge>
                )}
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">Repository URL</Label>
                <Input
                  value={githubRepoUrl}
                  onChange={(event) => {
                    const value = event.target.value;
                    setGitHubRepoUrl(value);
                    setGitHubAuthUser('');
                    persistGitHubSyncDraft({ githubRepoUrl: value });
                  }}
                  placeholder="https://github.com/org/repo.git"
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Branch (optional)</Label>
                <Input
                  value={githubBranch}
                  onChange={(event) => {
                    const value = event.target.value;
                    setGitHubBranch(value);
                    persistGitHubSyncDraft({ githubBranch: value });
                  }}
                  placeholder="main"
                  className="mt-1 text-xs"
                />
              </div>
              <div className="md:col-span-1">
                <Label className="text-xs">Commit Message (optional)</Label>
                <Input
                  value={githubCommitMessage}
                  onChange={(event) => {
                    const value = event.target.value;
                    setGitHubCommitMessage(value);
                    persistGitHubSyncDraft({ githubCommitMessage: value });
                  }}
                  placeholder="chore(modernization): apply modernization updates"
                  className="mt-1 text-xs"
                />
              </div>
            </div>

            {githubSyncSummary && (
              <p className="text-xs text-muted-foreground whitespace-pre-wrap">{githubSyncSummary}</p>
            )}
            {githubSyncLastAt && (
              <p className="text-[11px] text-muted-foreground">
                Last attempt: {new Date(githubSyncLastAt).toLocaleString()}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handlePullFromGitHub}
                disabled={syncingGitHubAction !== null || isAuthenticatingGitHub || !githubToken.trim() || !githubRepoUrl.trim()}
              >
                {syncingGitHubAction === 'pull' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                    Pulling...
                  </>
                ) : (
                  'Pull from GitHub'
                )}
              </Button>
              <Button
                type="button"
                onClick={handlePushToGitHub}
                disabled={syncingGitHubAction !== null || isAuthenticatingGitHub || !githubToken.trim() || !githubRepoUrl.trim()}
              >
                {syncingGitHubAction === 'push' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                    Pushing...
                  </>
                ) : (
                  'Push to GitHub'
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setGitDialogOpen(false)}
                disabled={syncingGitHubAction !== null}
              >
                Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <div className="flex flex-col xl:flex-row gap-3 h-[calc(100vh-220px)] min-h-[560px]">
        <div className="flex-1 flex flex-col border rounded-lg overflow-hidden bg-card min-h-[420px]">
          <div className="flex flex-1 overflow-hidden">
            <div className="w-64 border-r flex flex-col shrink-0">
              <div className="px-3 py-2 border-b bg-muted/30 flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Explorer</span>
                <Button size="sm" variant="outline" className="h-7 px-2" onClick={handleCreateFile}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="p-2 border-b">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
                  <Input
                    value={explorerQuery}
                    onChange={(event) => setExplorerQuery(event.target.value)}
                    placeholder="Search files..."
                    className="h-8 text-xs pl-7"
                  />
                </div>
              </div>
              <ScrollArea className="flex-1">
                <div className="p-1">
                  {filteredFiles.length === 0 ? (
                    <p className="text-xs text-muted-foreground px-2 py-3">No files match the current filter.</p>
                  ) : (
                    filteredFiles.map((node, index) => (
                      <FileTreeNode
                        key={`${node.name}-${index}`}
                        node={node}
                        depth={0}
                        selectedFile={selectedFile}
                        onSelect={(path) => openFileInEditor(path)}
                      />
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>

            <div className="flex-1 flex flex-col overflow-hidden">
              {selectedFile ? (
                <>
                  <div className="px-2 py-1 border-b bg-muted/20 flex items-center gap-1 overflow-x-auto">
                    {openTabs.map((tabPath) => (
                      <button
                        key={tabPath}
                        onClick={() => openFileInEditor(tabPath)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs border whitespace-nowrap ${
                          tabPath === selectedFile
                            ? 'bg-primary/15 border-primary/30 text-primary'
                            : 'bg-background border-border hover:bg-muted'
                        }`}
                      >
                        <FileCode className="h-3 w-3" />
                        <span>{tabPath.split('/').pop() || tabPath}</span>
                        {dirtyFiles[tabPath] && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
                        <span
                          onClick={(event) => {
                            event.stopPropagation();
                            closeEditorTab(tabPath);
                          }}
                          className="inline-flex items-center justify-center rounded hover:bg-muted-foreground/20"
                        >
                          <X className="h-3 w-3" />
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="px-3 py-1.5 border-b bg-muted/30 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <FileCode className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="text-xs font-mono text-muted-foreground truncate">{selectedFile}</span>
                      <Badge variant="outline" className="text-[10px] uppercase">{currentLanguage}</Badge>
                      {dirtyFiles[selectedFile] && (
                        <Badge variant="outline" className="text-[10px] text-warning border-warning/30">
                          Unsaved
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Badge variant="outline" className="text-[10px]">Edit</Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs px-2"
                        onClick={handleDiscardCurrent}
                        disabled={!dirtyFiles[selectedFile]}
                      >
                        Discard
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs px-2"
                        onClick={handleSaveCurrent}
                        disabled={!dirtyFiles[selectedFile]}
                      >
                        <Save className="h-3.5 w-3.5 mr-1" /> Save
                      </Button>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0">
                    <div className="relative h-full bg-zinc-50">
                      <div ref={highlightContainerRef} className="absolute inset-0 overflow-auto pointer-events-none">
                        <HighlightedCodePreview content={currentEditorValue} language={currentLanguage} />
                      </div>
                      <Textarea
                        value={currentEditorValue}
                        onChange={(event) => handleEditorChange(event.target.value)}
                        onScroll={syncHighlightScroll}
                        spellCheck={false}
                        wrap="off"
                        style={{
                          paddingLeft: `${CODE_EDITOR_LEFT_PADDING}px`,
                          paddingRight: `${CODE_EDITOR_RIGHT_PADDING}px`,
                        }}
                        className="absolute inset-0 h-full w-full resize-none rounded-none border-0 bg-transparent pt-4 pb-4 overflow-x-auto font-mono text-xs leading-5 text-transparent caret-zinc-900 focus-visible:ring-0 selection:bg-primary/25 selection:text-transparent"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-muted-foreground">
                  <div className="text-center">
                    <FileCode className="h-10 w-10 mx-auto mb-3 opacity-30" />
                    <p className="text-sm">Select or create a file to start editing.</p>
                    <p className="text-xs mt-1">Use Ctrl/Cmd+S to save from the editor.</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="h-7 border-t bg-muted/50 flex items-center px-3 gap-3 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-success" />
              IDE Session Ready
            </span>
            <Separator orientation="vertical" className="h-3" />
            <span>{totalFileCount} files</span>
            <Separator orientation="vertical" className="h-3" />
            <span>{unsavedCount} unsaved</span>
            <Separator orientation="vertical" className="h-3" />
            <span>Shortcut: Ctrl/Cmd+S</span>
          </div>
        </div>

        <div className="xl:w-[26rem] flex flex-col border rounded-lg overflow-hidden bg-card min-h-[420px]">
          <div className="px-4 py-3 border-b bg-muted/30 space-y-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold">AI Engineer</span>
            </div>
            <div className="flex items-center gap-2">
              <Settings2 className="h-3 w-3 text-muted-foreground" />
              <Select
                value={configuredModelOptions.length > 0 ? selectedModel : ''}
                onValueChange={(value) => {
                  if (!project) return;
                  if (value === project.settings.validationAiModel) {
                    const nextValidationModel =
                      (project.settings.primaryAiModel &&
                      project.settings.primaryAiModel !== value
                        ? project.settings.primaryAiModel
                        : configuredModelOptions.find((model) => model.id !== value)?.id) || '';

                    if (!nextValidationModel) {
                      toast({
                        title: 'Need one more model',
                        description:
                          'Add at least two models in Project Settings so execution and validation can stay different.',
                        variant: 'destructive',
                      });
                      return;
                    }

                    updateSettings(project.id, {
                      primaryAiModel: value,
                      validationAiModel: nextValidationModel,
                    });
                    toast({
                      title: 'Models updated',
                      description: 'Execution model changed. Validation model was auto-adjusted to remain different.',
                    });
                    return;
                  }
                  updateSettings(project.id, { primaryAiModel: value });
                }}
                disabled={configuredModelOptions.length === 0}
              >
                <SelectTrigger className="h-7 text-xs flex-1">
                  <SelectValue placeholder={configuredModelOptions.length === 0 ? 'No configured models' : 'Select model'} />
                </SelectTrigger>
                <SelectContent>
                  {configuredModelOptions.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      <span className="flex items-center gap-1.5 text-xs">
                        <Badge variant="outline" className="text-[9px] px-1">{model.provider}</Badge>
                        {model.label}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {configuredModelOptions.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Add providers/models in Project Settings -&gt; LLM Providers to use the assistant.
              </p>
            )}
            {unsavedCount > 0 && (
              <Button size="sm" variant="outline" className="h-7 text-xs px-2 w-full" onClick={handleSaveAll}>
                <Save className="h-3.5 w-3.5 mr-1" /> Save All Unsaved Files
              </Button>
            )}
          </div>

          <ScrollArea className="flex-1 p-3">
            <div className="space-y-4">
              {messages.map((message) => (
                <div key={message.id} className={`flex gap-2 ${message.role === 'user' ? 'justify-end' : ''}`}>
                  {message.role === 'assistant' && (
                    <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="h-4 w-4 text-primary" />
                    </div>
                  )}
                  <div className={`max-w-[85%] space-y-2 ${message.role === 'user' ? 'text-right' : ''}`}>
                    <div
                      className={`inline-block rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                        message.role === 'user'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted'
                      }`}
                    >
                      {message.content}
                    </div>
                    {message.codeChanges && message.codeChanges.length > 0 && (
                      <div className="space-y-1">
                        {message.codeChanges.map((change, index) => (
                          <button
                            key={`${message.id}-change-${index}`}
                            className="flex items-center gap-1.5 text-xs text-primary hover:underline"
                            onClick={() => openFileInEditor(change.file, change.diff)}
                          >
                            <FileCode className="h-3 w-3" />
                            {change.file}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </p>
                  </div>
                  {message.role === 'user' && (
                    <div className="h-7 w-7 rounded-full bg-accent flex items-center justify-center shrink-0 mt-0.5">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))}
              {isTyping && (
                <div className="flex gap-2">
                  <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <Bot className="h-4 w-4 text-primary" />
                  </div>
                  <div className="bg-muted rounded-lg px-3 py-2">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          </ScrollArea>

          <div className="p-3 border-t">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleSend();
              }}
              className="flex gap-2"
            >
              <Input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask AI Engineer to implement modernization code changes..."
                className="text-sm"
                disabled={isTyping}
              />
              <Button type="submit" size="icon" disabled={!input.trim() || isTyping}>
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
