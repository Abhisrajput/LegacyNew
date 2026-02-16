import React, { useCallback, useMemo, useState } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FileTree } from '@/components/shared/FileTree';
import { ValidationResults } from '@/components/shared/ValidationResults';
import { ApprovalGate } from '@/components/shared/ApprovalGate';
import { Sparkles, Loader2, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { StagePromptBanner } from '@/components/shared/StagePromptBanner';
import { useStageNotifications } from '@/hooks/useStageNotifications';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  buildProjectContext,
  extractJsonArray,
  extractJsonObject,
  generateValidationResult,
  runAIText,
} from '@/lib/stageAI';
import { CodeFile, flattenFiles } from '@/data/mockFiles';
import { Project } from '@/types/project';
import { toast } from '@/hooks/use-toast';

interface TraceabilityRow {
  requirement: string;
  component: string;
  status: 'implemented' | 'partial' | 'missing';
}

interface GeneratedFilePayload {
  path: string;
  language?: string;
  content: string;
}

interface CoCreatePlannedFile {
  path: string;
  language?: string;
  purpose?: string;
}

const EXTENSION_TO_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  json: 'json',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  sql: 'sql',
  py: 'python',
  java: 'java',
};

const COCREATE_MIN_CONFIDENCE = 80;
const COCREATE_MAX_REFINEMENT_ATTEMPTS = 2;
const FILE_CONTEXT_LIMIT = 8;
const FILE_CONTEXT_CHAR_LIMIT = 220;
const COCREATE_RECOVERY_RAW_LIMIT = 3600;
const COCREATE_MAX_GENERATE_ATTEMPTS = 3;
const COCREATE_MIN_FILE_TARGET = 12;
const COCREATE_MAX_FILE_PLAN_ITEMS = 24;
const COCREATE_PRIMARY_CONTEXT_LIMIT = 2300;
const COCREATE_SUPPLEMENTAL_CONTEXT_LIMIT = 1200;
const COCREATE_EXISTING_PATHS_LIMIT = 24;
const COCREATE_GENERATION_STEPS = [
  'Scaffolding modern project structure...',
  'Migrating services into target stack...',
  'Adding data and API contracts...',
  'Writing tests and validation assets...',
  'Finalizing modernization output...',
];

function compactText(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars)}...`;
}

function sanitizePath(path: string): string {
  return path
    .trim()
    .replace(/^[`'"]+|[`'"]+$/g, '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^[/:]+/, '')
    .replace(/[),;:.]+$/, '');
}

function inferLanguageFromPath(path: string): string {
  const ext = path.includes('.') ? path.split('.').pop()?.toLowerCase() || '' : '';
  return EXTENSION_TO_LANG[ext] || 'text';
}

function normalizeLanguage(hint: string | undefined, path: string): string {
  const normalized = (hint || '').trim().toLowerCase();
  if (!normalized) return inferLanguageFromPath(path);
  if (normalized.includes('/') || normalized.includes('\\')) return inferLanguageFromPath(path);
  if (normalized.startsWith('.')) {
    const ext = normalized.slice(1);
    return EXTENSION_TO_LANG[ext] || inferLanguageFromPath(path);
  }
  return normalized;
}

function pathLooksLikeFile(path: string): boolean {
  if (!path || path.endsWith('/')) return false;
  if (path.includes('.')) return true;
  const leaf = path.split('/').pop()?.toLowerCase() || '';
  return leaf === 'dockerfile' || leaf === 'makefile' || leaf === 'jenkinsfile';
}

function upsertFile(
  tree: CodeFile[],
  path: string,
  content: string,
  language?: string,
  basePath = '',
): CodeFile[] {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return tree;

  if (parts.length === 1) {
    const fileName = parts[0];
    const fullPath = basePath ? `${basePath}/${fileName}` : fileName;
    const lang = normalizeLanguage(language, fullPath);
    const existing = tree.find((node) => node.type === 'file' && node.name === fileName);
    if (existing) {
      return tree.map((node) =>
        node === existing
          ? {
              ...node,
              path: fullPath,
              content,
              language: lang,
              lines: content.split('\n').length,
              size: content.length,
            }
          : node,
      );
    }

    return [
      ...tree,
      {
        name: fileName,
        path: fullPath,
        type: 'file',
        language: lang,
        content,
        lines: content.split('\n').length,
        size: content.length,
      },
    ];
  }

  const [head, ...rest] = parts;
  const dirName = `${head}/`;
  const dirPath = basePath ? `${basePath}/${dirName}` : dirName;
  const nextBasePath = basePath ? `${basePath}/${head}` : head;
  const restPath = rest.join('/');
  const existingDir = tree.find(
    (node) =>
      node.type === 'dir' &&
      (node.name.replace(/\/+$/, '') === head || node.path.replace(/\/+$/, '') === nextBasePath),
  );

  if (!existingDir) {
    return [
      ...tree,
      {
        name: dirName,
        path: dirPath,
        type: 'dir',
        children: upsertFile([], restPath, content, language, nextBasePath),
      },
    ];
  }

  return tree.map((node) =>
    node === existingDir
      ? { ...node, path: dirPath, children: upsertFile(node.children || [], restPath, content, language, nextBasePath) }
      : node,
  );
}

function normalizeGeneratedFiles(rawFiles: unknown): GeneratedFilePayload[] {
  const byPath = new Map<string, GeneratedFilePayload>();

  const normalizedArray: unknown[] = Array.isArray(rawFiles)
    ? rawFiles
    : rawFiles && typeof rawFiles === 'object'
      ? Object.entries(rawFiles as Record<string, unknown>).map(([path, value]) => {
          if (value && typeof value === 'object') {
            return {
              ...(value as Record<string, unknown>),
              path: (value as Record<string, unknown>).path ?? path,
            };
          }
          return { path, content: value };
        })
      : [];

  normalizedArray.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const source = entry as Record<string, unknown>;
    const rawPath =
      typeof source.path === 'string'
        ? source.path
        : typeof source.file === 'string'
          ? source.file
          : typeof source.filename === 'string'
          ? source.filename
          : typeof source.filePath === 'string'
            ? source.filePath
            : typeof source.file_path === 'string'
              ? source.file_path
              : typeof source.targetPath === 'string'
                ? source.targetPath
                : typeof source.target_path === 'string'
                  ? source.target_path
            : typeof source.name === 'string'
              ? source.name
              : '';
    const path = sanitizePath(rawPath);
    if (!pathLooksLikeFile(path)) return;

    const content =
      typeof source.content === 'string'
        ? source.content
        : typeof source.code === 'string'
          ? source.code
          : typeof source.fileContent === 'string'
            ? source.fileContent
            : typeof source.file_content === 'string'
              ? source.file_content
          : typeof source.source === 'string'
            ? source.source
            : typeof source.body === 'string'
              ? source.body
              : typeof source.text === 'string'
                ? source.text
                : typeof source.value === 'string'
                  ? source.value
          : typeof source.diff === 'string'
            ? source.diff
            : Array.isArray(source.content)
              ? source.content.map((item) => String(item)).join('\n')
              : '';
    if (!content.trim()) return;

    const languageHint =
      typeof source.language === 'string'
        ? source.language
        : typeof source.lang === 'string'
          ? source.lang
          : undefined;

    byPath.set(path, {
      path,
      language: normalizeLanguage(languageHint, path),
      content: content.replace(/\s+$/, ''),
    });
  });

  return [...byPath.values()];
}

function mergeGeneratedFiles(base: GeneratedFilePayload[], incoming: GeneratedFilePayload[]): GeneratedFilePayload[] {
  const byPath = new Map<string, GeneratedFilePayload>();
  [...base, ...incoming].forEach((file) => {
    const path = sanitizePath(file.path || '');
    if (!pathLooksLikeFile(path)) return;
    const content = typeof file.content === 'string' ? file.content.replace(/\s+$/, '') : '';
    if (!content.trim()) return;
    byPath.set(path, {
      path,
      language: normalizeLanguage(file.language, path),
      content,
    });
  });
  return [...byPath.values()];
}

function parseCoCreateFilePlan(raw: string): CoCreatePlannedFile[] {
  const collect = (source: unknown): CoCreatePlannedFile[] => {
    if (!Array.isArray(source)) return [];
    const items = source
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const candidate = entry as Record<string, unknown>;
        const rawPath =
          typeof candidate.path === 'string'
            ? candidate.path
            : typeof candidate.file === 'string'
              ? candidate.file
              : typeof candidate.filename === 'string'
                ? candidate.filename
                : '';
        const path = sanitizePath(rawPath);
        if (!pathLooksLikeFile(path)) return null;
        return {
          path,
          language:
            typeof candidate.language === 'string'
              ? candidate.language
              : typeof candidate.lang === 'string'
                ? candidate.lang
                : undefined,
          purpose: typeof candidate.purpose === 'string' ? candidate.purpose : undefined,
        };
      })
      .filter(Boolean) as CoCreatePlannedFile[];
    return items.slice(0, COCREATE_MAX_FILE_PLAN_ITEMS);
  };

  const jsonText = extractJsonObject(raw);
  if (jsonText) {
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const files =
        [collect(parsed.files), collect(parsed.plan), collect(parsed.filePlan), collect(parsed.artifacts)].find(
          (items) => items.length > 0,
        ) || [];
      if (files.length > 0) return files;
    } catch {
      // Continue to array parse fallback
    }
  }

  const jsonArray = extractJsonArray(raw);
  if (jsonArray) {
    try {
      const parsed = JSON.parse(jsonArray) as unknown;
      return collect(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

function mergePlannedFiles(primary: CoCreatePlannedFile[], fallback: CoCreatePlannedFile[]): CoCreatePlannedFile[] {
  const byPath = new Map<string, CoCreatePlannedFile>();
  primary.forEach((item) => {
    const path = sanitizePath(item.path);
    if (!pathLooksLikeFile(path)) return;
    byPath.set(path, {
      path,
      language: item.language,
      purpose: item.purpose,
    });
  });
  fallback.forEach((item) => {
    const path = sanitizePath(item.path);
    if (!pathLooksLikeFile(path)) return;
    if (byPath.has(path)) {
      const existing = byPath.get(path)!;
      byPath.set(path, {
        path,
        language: existing.language || item.language,
        purpose: existing.purpose || item.purpose,
      });
      return;
    }
    byPath.set(path, {
      path,
      language: item.language,
      purpose: item.purpose,
    });
  });
  return [...byPath.values()];
}

function buildDefaultPlan(project: Project, existingFiles: GeneratedFilePayload[]): CoCreatePlannedFile[] {
  const existingExtensions = new Set(
    existingFiles.map((file) => file.path.split('.').pop()?.toLowerCase()).filter(Boolean),
  );
  const context = `${buildProjectContext(project, 5)}\n${buildApproachContext(project)}`.toLowerCase();
  const looksPython =
    existingExtensions.has('py') || /\bpython\b|\bfastapi\b|\bflask\b/.test(context);
  const looksJava = existingExtensions.has('java') || /\bspring\b|\bjava\b/.test(context);
  const looksTs =
    existingExtensions.has('ts') || existingExtensions.has('tsx') || /\btypescript\b|\bnestjs\b|\bnode\b/.test(context);

  if (looksPython) {
    return [
      { path: 'app.py', language: 'python', purpose: 'Main API entrypoint with key routes.' },
      { path: 'requirements.txt', language: 'text', purpose: 'Runtime dependencies.' },
      { path: 'db/migrations/001_init.sql', language: 'sql', purpose: 'Schema migration for core entities.' },
      { path: 'db/session.py', language: 'python', purpose: 'Database session factory and connection wiring.' },
      { path: 'models/account.py', language: 'python', purpose: 'Account persistence model.' },
      { path: 'models/transaction.py', language: 'python', purpose: 'Transaction persistence model.' },
      { path: 'schemas/account.py', language: 'python', purpose: 'Request/response DTO schemas for account operations.' },
      { path: 'services/account_service.py', language: 'python', purpose: 'Domain service for business rules.' },
      { path: 'repositories/account_repository.py', language: 'python', purpose: 'Persistence repository abstraction.' },
      { path: 'routers/account_router.py', language: 'python', purpose: 'HTTP routing layer for account endpoints.' },
      { path: 'core/config.py', language: 'python', purpose: 'Application configuration and environment settings.' },
      { path: 'tests/test_app.py', language: 'python', purpose: 'Behavior tests for core endpoints.' },
      { path: 'tests/test_account_service.py', language: 'python', purpose: 'Domain service tests for deposit/withdraw flows.' },
      { path: 'Dockerfile', language: 'dockerfile', purpose: 'Containerization config.' },
      { path: 'docker-compose.yml', language: 'yaml', purpose: 'Local runtime composition for app + database.' },
      { path: 'README.md', language: 'markdown', purpose: 'Runbook and modernization notes.' },
    ];
  }

  if (looksJava) {
    return [
      { path: 'build.gradle', language: 'gradle', purpose: 'Build and dependency configuration.' },
      { path: 'src/main/java/com/modernized/Application.java', language: 'java', purpose: 'Spring Boot entrypoint.' },
      { path: 'src/main/java/com/modernized/controller/AccountController.java', language: 'java', purpose: 'REST endpoints.' },
      { path: 'src/main/java/com/modernized/service/AccountService.java', language: 'java', purpose: 'Domain service for account operations.' },
      { path: 'src/main/java/com/modernized/service/TransactionService.java', language: 'java', purpose: 'Transaction orchestration service.' },
      { path: 'src/main/java/com/modernized/repository/AccountRepository.java', language: 'java', purpose: 'Account repository interface.' },
      { path: 'src/main/java/com/modernized/entity/AccountEntity.java', language: 'java', purpose: 'JPA account entity.' },
      { path: 'src/main/java/com/modernized/entity/TransactionEntity.java', language: 'java', purpose: 'JPA transaction entity.' },
      { path: 'src/main/resources/application.yml', language: 'yaml', purpose: 'Runtime configuration.' },
      { path: 'src/main/resources/db/migration/V1__init.sql', language: 'sql', purpose: 'Database migration.' },
      { path: 'src/main/resources/db/migration/V2__seed_reference_data.sql', language: 'sql', purpose: 'Reference/seed data migration.' },
      { path: 'src/test/java/com/modernized/AccountControllerTest.java', language: 'java', purpose: 'Controller tests.' },
      { path: 'src/test/java/com/modernized/AccountServiceTest.java', language: 'java', purpose: 'Service unit tests for business rules.' },
      { path: 'src/test/java/com/modernized/TransactionIntegrationTest.java', language: 'java', purpose: 'Persistence integration tests.' },
      { path: 'Dockerfile', language: 'dockerfile', purpose: 'Container image definition.' },
      { path: 'README.md', language: 'markdown', purpose: 'Runbook and migration notes.' },
    ];
  }

  if (looksTs) {
    return [
      { path: 'package.json', language: 'json', purpose: 'Dependencies and scripts.' },
      { path: 'src/main.ts', language: 'typescript', purpose: 'Application entrypoint.' },
      { path: 'src/app.module.ts', language: 'typescript', purpose: 'Module wiring.' },
      { path: 'src/modules/account/account.controller.ts', language: 'typescript', purpose: 'REST endpoints.' },
      { path: 'src/modules/account/account.service.ts', language: 'typescript', purpose: 'Business service logic.' },
      { path: 'src/modules/account/account.entity.ts', language: 'typescript', purpose: 'Persistence model/entity for account.' },
      { path: 'src/modules/account/account.repository.ts', language: 'typescript', purpose: 'Repository abstraction for account storage.' },
      { path: 'src/modules/transaction/transaction.service.ts', language: 'typescript', purpose: 'Transaction orchestration logic.' },
      { path: 'src/modules/transaction/transaction.entity.ts', language: 'typescript', purpose: 'Persistence model/entity for transactions.' },
      { path: 'src/modules/common/configuration.ts', language: 'typescript', purpose: 'Config and environment loading.' },
      { path: 'src/modules/common/database.module.ts', language: 'typescript', purpose: 'Database connectivity module.' },
      { path: 'src/modules/health/health.controller.ts', language: 'typescript', purpose: 'Health endpoint and readiness checks.' },
      { path: 'test/account.e2e-spec.ts', language: 'typescript', purpose: 'Core flow tests.' },
      { path: 'test/account.service.spec.ts', language: 'typescript', purpose: 'Service unit tests.' },
      { path: 'test/transaction.integration.spec.ts', language: 'typescript', purpose: 'Integration tests for transaction persistence.' },
      { path: 'Dockerfile', language: 'dockerfile', purpose: 'Container image definition.' },
      { path: 'README.md', language: 'markdown', purpose: 'Runbook and migration notes.' },
    ];
  }

  return [
    { path: 'README.md', language: 'markdown', purpose: 'Modernized architecture and run instructions.' },
    { path: 'src/main.txt', language: 'text', purpose: 'Main modernization entrypoint placeholder.' },
    { path: 'src/domain/core.txt', language: 'text', purpose: 'Domain model scaffold.' },
    { path: 'src/application/service.txt', language: 'text', purpose: 'Application service layer scaffold.' },
    { path: 'src/infrastructure/persistence.txt', language: 'text', purpose: 'Persistence adapter scaffold.' },
    { path: 'src/interfaces/http.txt', language: 'text', purpose: 'Interface/API layer scaffold.' },
    { path: 'src/interfaces/events.txt', language: 'text', purpose: 'Event boundary scaffold.' },
    { path: 'config/app.yaml', language: 'yaml', purpose: 'Configuration scaffold.' },
    { path: 'config/logging.yaml', language: 'yaml', purpose: 'Logging configuration scaffold.' },
    { path: 'config/security.yaml', language: 'yaml', purpose: 'Security configuration scaffold.' },
    { path: 'db/migrations/001_init.sql', language: 'sql', purpose: 'Schema migration scaffold.' },
    { path: 'db/migrations/002_seed.sql', language: 'sql', purpose: 'Seed/reference migration scaffold.' },
    { path: 'tests/core_flow.txt', language: 'text', purpose: 'Core behavior test notes.' },
    { path: 'tests/regression_matrix.txt', language: 'text', purpose: 'Regression matrix scaffold.' },
    { path: 'Dockerfile', language: 'dockerfile', purpose: 'Container build scaffold.' },
    { path: 'docker-compose.yml', language: 'yaml', purpose: 'Local composition scaffold.' },
  ];
}

async function generateSupplementalFiles({
  project,
  existingFiles,
  neededCount,
  onProgress,
}: {
  project: Project;
  existingFiles: GeneratedFilePayload[];
  neededCount: number;
  onProgress?: (completed: number, total: number) => void;
}): Promise<GeneratedFilePayload[]> {
  if (neededCount <= 0) return [];

  const existingPaths = new Set(existingFiles.map((file) => sanitizePath(file.path)));
  const context = buildCoCreateContext(project, 'supplemental');
  const knownPathsForPlan = existingFiles
    .map((file) => sanitizePath(file.path))
    .filter(Boolean)
    .slice(-COCREATE_EXISTING_PATHS_LIMIT);
  const planPrompt = [
    'Plan missing Stage 5 modernization artifacts.',
    'Return STRICT JSON only:',
    '{"files":[{"path":"string","language":"optional string","purpose":"string"}]}',
    `Return between ${Math.max(neededCount, 8)} and ${Math.min(COCREATE_MAX_FILE_PLAN_ITEMS, Math.max(neededCount + 8, 14))} file entries.`,
    'Each path must be relative and include extension.',
    '',
    'Context:',
    context,
    '',
    'Already generated file paths:',
    knownPathsForPlan.map((path) => `- ${path}`).join('\n') || '(none)',
  ].join('\n');

  let plannedFiles = parseCoCreateFilePlan(
    await runAIText({
      project,
      stageIndex: 5,
      action: 'generate',
      llmRole: 'primary',
      prompt: planPrompt,
    }),
  );

  if (plannedFiles.length === 0) {
    plannedFiles = buildDefaultPlan(project, existingFiles);
  } else {
    plannedFiles = mergePlannedFiles(plannedFiles, buildDefaultPlan(project, existingFiles));
  }

  const uniquePlan: CoCreatePlannedFile[] = [];
  const seenPlanPaths = new Set<string>();
  plannedFiles.forEach((item) => {
    const path = sanitizePath(item.path);
    if (!pathLooksLikeFile(path) || existingPaths.has(path) || seenPlanPaths.has(path)) return;
    seenPlanPaths.add(path);
    uniquePlan.push({
      path,
      language: item.language,
      purpose: item.purpose,
    });
  });

  const selected = uniquePlan.slice(0, Math.min(uniquePlan.length, neededCount));
  const generated: GeneratedFilePayload[] = [];

  for (let i = 0; i < selected.length; i++) {
    const item = selected[i];
    const knownPathsForFile = [...existingPaths, ...generated.map((file) => file.path)]
      .map((path) => sanitizePath(path))
      .filter(Boolean)
      .slice(-COCREATE_EXISTING_PATHS_LIMIT);
    const prompt = [
      'Generate one modernization file for Stage 5.',
      'Return STRICT JSON only:',
      '{"path":"string","language":"optional string","content":"string"}',
      `Target path: ${item.path}`,
      item.language ? `Language: ${item.language}` : '',
      item.purpose ? `Purpose: ${item.purpose}` : '',
      'Output complete compile-ready file content.',
      '',
      'Context:',
      context,
      '',
      'Known file paths (do not duplicate):',
      knownPathsForFile.map((path) => `- ${path}`).join('\n') || '(none)',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const raw = await runAIText({
        project,
        stageIndex: 5,
        action: 'generate',
        llmRole: 'primary',
        prompt,
      });
      const payload = parseCoCreatePayload(raw);
      const candidate =
        payload.files.find((file) => sanitizePath(file.path) === item.path) ||
        payload.files.find((file) => pathLooksLikeFile(sanitizePath(file.path)));
      if (candidate) {
        const normalizedPath = item.path || sanitizePath(candidate.path);
        if (!existingPaths.has(normalizedPath)) {
          generated.push({
            path: normalizedPath,
            language: normalizeLanguage(candidate.language || item.language, normalizedPath),
            content: candidate.content,
          });
          existingPaths.add(normalizedPath);
        }
      }
    } catch {
      // Continue with next planned file.
    }
    onProgress?.(i + 1, selected.length);
  }

  return mergeGeneratedFiles([], generated);
}

function extractPathToken(text: string): string {
  const match = text.match(/([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.[A-Za-z0-9._-]+)/);
  return match ? sanitizePath(match[1]) : '';
}

function extractMarkdownFiles(raw: string): GeneratedFilePayload[] {
  const lines = raw.replace(/\r/g, '').split('\n');
  const files: GeneratedFilePayload[] = [];
  let pendingPath = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const pathHint =
      line.match(/(?:^|\s)(?:file|path)\s*[:=-]\s*`?([A-Za-z0-9._/-]+\.[A-Za-z0-9._-]+)`?/i)?.[1] ||
      line.match(/^\s*(?:#+\s*|[-*]\s+)?`?([A-Za-z0-9._/-]+\.[A-Za-z0-9._-]+)`?\s*:?$/)?.[1] ||
      line.match(/`([A-Za-z0-9._/-]+\.[A-Za-z0-9._-]+)`/)?.[1] ||
      line.trim().match(/^([A-Za-z0-9._/-]+\.[A-Za-z0-9._-]+)$/)?.[1];
    if (pathHint) {
      pendingPath = sanitizePath(pathHint);
    }

    const fence = line.match(/^```(.*)$/);
    if (!fence) continue;

    const info = fence[1].trim();
    const infoPath = extractPathToken(info);
    const infoTokens = info.split(/\s+/).filter(Boolean);
    const languageHint = infoTokens.length > 0 && infoTokens[0] !== infoPath ? infoTokens[0] : undefined;

    const contentLines: string[] = [];
    i += 1;
    while (i < lines.length && !lines[i].startsWith('```')) {
      contentLines.push(lines[i]);
      i += 1;
    }

    const filePath = infoPath || pendingPath;
    if (!filePath) continue;
    const content = contentLines.join('\n').replace(/\s+$/, '');
    if (!content.trim()) continue;

    files.push({
      path: filePath,
      language: normalizeLanguage(languageHint, filePath),
      content,
    });
    pendingPath = '';
  }

  return normalizeGeneratedFiles(files);
}

function extractLooseFileBlocks(raw: string): GeneratedFilePayload[] {
  const lines = raw.replace(/\r/g, '').split('\n');
  const files: GeneratedFilePayload[] = [];
  let i = 0;

  const markerRegex = /^\s*(?:#+\s*)?(?:file|path)\s*[:=-]\s*`?([A-Za-z0-9._/-]+\.[A-Za-z0-9._-]+)`?\s*$/i;
  while (i < lines.length) {
    const marker = lines[i].match(markerRegex);
    if (!marker) {
      i += 1;
      continue;
    }

    const filePath = sanitizePath(marker[1] || '');
    i += 1;
    const contentLines: string[] = [];
    while (i < lines.length && !markerRegex.test(lines[i])) {
      contentLines.push(lines[i]);
      i += 1;
    }

    const content = contentLines
      .join('\n')
      .replace(/^```[^\n]*\n?/g, '')
      .replace(/\n?```\s*$/g, '')
      .replace(/\s+$/, '');
    if (!pathLooksLikeFile(filePath) || !content.trim()) {
      continue;
    }

    files.push({
      path: filePath,
      language: inferLanguageFromPath(filePath),
      content,
    });
  }

  return normalizeGeneratedFiles(files);
}

function extractRootFileMap(parsed: Record<string, unknown>): GeneratedFilePayload[] {
  const entries = Object.entries(parsed).filter(([key, value]) => {
    if (!pathLooksLikeFile(sanitizePath(key))) return false;
    if (typeof value === 'string') return true;
    if (!value || typeof value !== 'object') return false;
    const source = value as Record<string, unknown>;
    return ['content', 'code', 'source', 'body', 'text', 'value', 'diff'].some(
      (field) => typeof source[field] === 'string',
    );
  });

  if (entries.length === 0) return [];
  return normalizeGeneratedFiles(
    entries.map(([path, value]) =>
      value && typeof value === 'object'
        ? { ...(value as Record<string, unknown>), path }
        : { path, content: value },
    ),
  );
}

function extractFilesFromTruncatedJson(raw: string): GeneratedFilePayload[] {
  const filesKeyMatch = raw.match(/"files"\s*:\s*\[/i);
  if (!filesKeyMatch || filesKeyMatch.index === undefined) return [];

  const start = filesKeyMatch.index + filesKeyMatch[0].length;
  const fragment = raw.slice(start);
  const objects: Record<string, unknown>[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objectStart = -1;

  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) objectStart = i;
      depth += 1;
      continue;
    }

    if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && objectStart >= 0) {
        const candidate = fragment.slice(objectStart, i + 1);
        try {
          const parsed = JSON.parse(candidate) as Record<string, unknown>;
          objects.push(parsed);
        } catch {
          // Ignore partial object parse failures and continue scanning.
        }
        objectStart = -1;
      }
      continue;
    }

    if (ch === ']' && depth === 0) {
      break;
    }
  }

  if (objects.length === 0) return [];
  return normalizeGeneratedFiles(objects);
}

function decodePossiblyTruncatedJsonString(input: string): string {
  let out = '';
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      switch (ch) {
        case 'n':
          out += '\n';
          break;
        case 'r':
          out += '\r';
          break;
        case 't':
          out += '\t';
          break;
        case 'b':
          out += '\b';
          break;
        case 'f':
          out += '\f';
          break;
        case '"':
        case '\\':
        case '/':
          out += ch;
          break;
        case 'u': {
          const hex = input.slice(i + 1, i + 5);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
          } else {
            out += 'u';
          }
          break;
        }
        default:
          out += ch;
          break;
      }
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      break;
    }
    out += ch;
  }

  return out;
}

function extractPartialFilesFromTruncatedJson(raw: string): GeneratedFilePayload[] {
  const pathRegex = /"path"\s*:\s*"([^"]+)"/gi;
  const files: GeneratedFilePayload[] = [];
  let match: RegExpExecArray | null;

  while ((match = pathRegex.exec(raw)) !== null) {
    const path = sanitizePath(match[1] || '');
    if (!pathLooksLikeFile(path)) continue;

    const fromPath = raw.slice(match.index);
    const languageMatch = fromPath.match(/"language"\s*:\s*"([^"]+)"/i);
    const contentMatch = fromPath.match(/"content"\s*:\s*"/i);
    if (!contentMatch || contentMatch.index === undefined) continue;

    const contentStart = contentMatch.index + contentMatch[0].length;
    const contentSource = fromPath.slice(contentStart);
    const content = decodePossiblyTruncatedJsonString(contentSource).replace(/\s+$/, '');
    if (!content.trim()) continue;

    files.push({
      path,
      language: normalizeLanguage(languageMatch?.[1], path),
      content,
    });
  }

  return normalizeGeneratedFiles(files);
}

function summarizeCoCreateText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Modernized artifacts generated.';
  const summaryMatch = trimmed.match(/"summary"\s*:\s*"([\s\S]*)/i);
  if (summaryMatch?.[1]) {
    const decoded = decodePossiblyTruncatedJsonString(summaryMatch[1]).trim();
    if (decoded) return decoded;
  }
  const firstFence = trimmed.indexOf('```');
  if (firstFence === -1) return trimmed;
  const summary = trimmed.slice(0, firstFence).trim();
  return summary || 'Modernized artifacts generated.';
}

function parseCoCreatePayload(raw: string): { summary: string; files: GeneratedFilePayload[] } {
  const summaryFallback = summarizeCoCreateText(raw);
  const jsonText = extractJsonObject(raw);
  if (jsonText) {
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const containerFiles = normalizeGeneratedFiles(
        parsed.files ??
        parsed.generatedFiles ??
        parsed.modernizedFiles ??
        parsed.artifacts ??
        parsed.changes ??
        parsed.edits ??
        parsed.outputs ??
        parsed.codebase,
      );
      const singleObjectFiles = normalizeGeneratedFiles([parsed]);
      const rootFileMapFiles = extractRootFileMap(parsed);
      const fileCandidates =
        containerFiles.length > 0
          ? containerFiles
          : singleObjectFiles.length > 0
            ? singleObjectFiles
            : rootFileMapFiles;
      const summaryCandidate =
        typeof parsed.summary === 'string'
          ? parsed.summary
          : typeof parsed.cocreateSummary === 'string'
            ? parsed.cocreateSummary
            : typeof parsed.message === 'string'
              ? parsed.message
              : summaryFallback;
      if (fileCandidates.length > 0) {
        return {
          summary: summaryCandidate.trim() || summaryFallback,
          files: fileCandidates,
        };
      }
    } catch {
      // Continue to fallback parsers
    }
  }

  const jsonArray = extractJsonArray(raw);
  if (jsonArray) {
    try {
      const parsedArray = JSON.parse(jsonArray) as unknown;
      const files = normalizeGeneratedFiles(parsedArray);
      if (files.length > 0) {
        return {
          summary: summaryFallback,
          files,
        };
      }
    } catch {
      // Continue to fallback parsers
    }
  }

  const truncatedJsonFiles = extractFilesFromTruncatedJson(raw);
  if (truncatedJsonFiles.length > 0) {
    return {
      summary: summaryFallback,
      files: truncatedJsonFiles,
    };
  }

  const partialTruncatedFiles = extractPartialFilesFromTruncatedJson(raw);
  if (partialTruncatedFiles.length > 0) {
    return {
      summary: summaryFallback,
      files: partialTruncatedFiles,
    };
  }

  const markdownFiles = extractMarkdownFiles(raw);
  if (markdownFiles.length > 0) {
    return {
      summary: summaryFallback,
      files: markdownFiles,
    };
  }

  const looseFiles = extractLooseFileBlocks(raw);
  if (looseFiles.length > 0) {
    return {
      summary: summaryFallback,
      files: looseFiles,
    };
  }

  return { summary: summaryFallback, files: [] };
}

function applyGeneratedFiles(base: CodeFile[], files: GeneratedFilePayload[]): CodeFile[] {
  let next = [...base];
  files.forEach((file) => {
    if (!file.path || typeof file.content !== 'string') return;
    next = upsertFile(next, file.path, file.content, file.language);
  });
  return next;
}

function buildModernizedFileContext(files: CodeFile[]): string {
  const flat = flattenFiles(files).slice(0, FILE_CONTEXT_LIMIT);
  if (flat.length === 0) return 'No generated files available.';
  return flat
    .map((file) => {
      const snippet = compactText(file.content || '', FILE_CONTEXT_CHAR_LIMIT);
      return `- ${file.path}\n${snippet || '(empty file)'}`;
    })
    .join('\n\n');
}

function buildApproachContext(project: Project): string {
  const intentDraft = (project.stages[1]?.draftData || {}) as { requirementsText?: string };
  const capabilityDraft = (project.stages[3]?.draftData || {}) as { capabilityMapText?: string };
  const approachDraft = (project.stages[4]?.draftData || {}) as {
    approachDoc?: string;
    architectureMermaid?: string;
  };

  return [
    intentDraft.requirementsText
      ? `Stage 1 Intent Summary:\n${compactText(intentDraft.requirementsText, 1400)}`
      : '',
    capabilityDraft.capabilityMapText
      ? `Stage 3 Capability Summary:\n${compactText(capabilityDraft.capabilityMapText, 1200)}`
      : '',
    approachDraft.approachDoc
      ? `Stage 4 Approved Approach:\n${compactText(approachDraft.approachDoc, 2200)}`
      : '',
    approachDraft.architectureMermaid
      ? `Stage 4 Architecture Diagram Source:\n${compactText(approachDraft.architectureMermaid, 1000)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildCoCreateContext(project: Project, mode: 'primary' | 'supplemental' = 'primary'): string {
  const limit =
    mode === 'primary' ? COCREATE_PRIMARY_CONTEXT_LIMIT : COCREATE_SUPPLEMENTAL_CONTEXT_LIMIT;
  const combined = [
    `Project Context: ${buildProjectContext(project, 5)}`,
    `Approved Modernization Context: ${buildApproachContext(project)}`,
  ].join('\n\n');
  return compactText(combined, limit);
}

async function generateTraceabilityRows({
  project,
  summary,
  files,
}: {
  project: Project;
  summary: string;
  files: CodeFile[];
}): Promise<TraceabilityRow[]> {
  const prompt = [
    'Validate Stage 5 output and produce traceability rows.',
    'Return STRICT JSON only:',
    '{"rows":[{"requirement":"string","component":"string","status":"implemented|partial|missing"}]}',
    'Focus on migration completeness and target-stack alignment.',
    '',
    'Context:',
    buildCoCreateContext(project, 'supplemental'),
    '',
    'CoCreate Summary:',
    compactText(summary, 1200),
    '',
    'Generated File Snapshot:',
    buildModernizedFileContext(files),
  ].join('\n');

  const raw = await runAIText({
    project,
    stageIndex: 5,
    action: 'review',
    llmRole: 'primary',
    prompt,
  });

  const jsonText = extractJsonObject(raw);
  if (!jsonText) return [];

  try {
    const parsed = JSON.parse(jsonText) as { rows?: TraceabilityRow[] };
    return (parsed.rows || []).filter((row) =>
      row.requirement &&
      row.component &&
      (row.status === 'implemented' || row.status === 'partial' || row.status === 'missing'),
    );
  } catch {
    return [];
  }
}

function buildValidationStageOutput(summary: string, rows: TraceabilityRow[], files: CodeFile[]): string {
  return [
    'CoCreate Summary:',
    summary,
    '',
    'Traceability:',
    JSON.stringify(rows, null, 2),
    '',
    'Generated Files:',
    buildModernizedFileContext(files),
  ].join('\n');
}

export const CoCreateStage: React.FC = () => {
  const {
    activeProjectId,
    setStageStatus,
    setStageProgress,
    setValidationResult,
    setStageDraft,
    clearStageDraft,
    approveStage,
    setModernizedFiles,
    getActiveProject,
    rerunStage,
    skipStage,
    logStageFailure,
  } = useProjectStore();
  const project = getActiveProject();
  const stage = project?.stages[5];
  const stageDraft = (stage?.draftData || {}) as {
    cocreateSummary?: string;
    traceabilityRows?: TraceabilityRow[];
  };
  const { notifyStageFailed } = useStageNotifications();

  const [phase, setPhase] = useState<'idle' | 'generating' | 'generated' | 'validating' | 'done'>(
    stage?.approved
      ? 'done'
      : (stageDraft.traceabilityRows || []).length > 0
        ? 'done'
        : stageDraft.cocreateSummary
          ? 'generated'
          : 'idle',
  );
  const [progress, setProgress] = useState(0);
  const [genStep, setGenStep] = useState('');
  const [cocreateSummary, setCocreateSummary] = useState(stageDraft.cocreateSummary || '');
  const [traceabilityRows, setTraceabilityRows] = useState<TraceabilityRow[]>(stageDraft.traceabilityRows || []);

  const targetConfidence = useMemo(
    () => Math.max(COCREATE_MIN_CONFIDENCE, project?.settings.confidenceThreshold || 0),
    [project?.settings.confidenceThreshold],
  );
  const latestConfidence = stage?.validationResult?.confidenceScore ?? 0;
  const confidenceMet = latestConfidence >= targetConfidence;

  const handleGenerate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('generating');
    setCocreateSummary('');
    setTraceabilityRows([]);
    setStageDraft(activeProjectId, 5, {
      cocreateSummary: '',
      traceabilityRows: [],
    });
    setStageStatus(activeProjectId, 5, 'in-progress');
    setProgress(5);
    setStageProgress(activeProjectId, 5, 5);

    try {
      const coCreateContext = buildCoCreateContext(project, 'primary');
      const prompt = [
        'Stage 5 CoCreate: generate modernized implementation artifacts.',
        'Return STRICT JSON only:',
        '{"summary":"string","files":[{"path":"string","language":"optional string","content":"string"}]}',
        'Requirements:',
        '- Align to approved Stage 4 target stack.',
        '- Preserve Stage 1/2 behavior.',
        '- Produce complete compile-ready files.',
        '',
        'Context:',
        coCreateContext,
      ].join('\n');

      const raw = await runAIText({
        project,
        stageIndex: 5,
        action: 'generate',
        llmRole: 'primary',
        prompt,
        onDelta: (text) => {
          const pct = Math.min(80, Math.max(5, Math.floor(text.length / 40)));
          setProgress(pct);
          setStageProgress(activeProjectId, 5, pct);
          setGenStep(
            COCREATE_GENERATION_STEPS[
              Math.min(
                COCREATE_GENERATION_STEPS.length - 1,
                Math.floor((pct / 80) * COCREATE_GENERATION_STEPS.length),
              )
            ] || COCREATE_GENERATION_STEPS[0],
          );
        },
      });

      let payload = parseCoCreatePayload(raw);
      let lastRawOutput = raw;
      if (payload.files.length === 0) {
        const recoveryPrompt = [
          'Recover Stage 5 CoCreate payload.',
          'Return STRICT JSON only:',
          '{"summary":"string","files":[{"path":"string","language":"optional string","content":"string"}]}',
          'Use only file content already present in the raw output.',
          '',
          'Raw output to normalize:',
          raw.slice(0, COCREATE_RECOVERY_RAW_LIMIT),
        ].join('\n');
        const recoveryRaw = await runAIText({
          project,
          stageIndex: 5,
          action: 'review',
          llmRole: 'primary',
          prompt: recoveryPrompt,
        });
        lastRawOutput = recoveryRaw;
        const recovered = parseCoCreatePayload(recoveryRaw);
        if (recovered.files.length > 0) {
          payload = {
            summary: recovered.summary.trim() || payload.summary,
            files: recovered.files,
          };
        }
      }

      for (
        let attempt = 2;
        attempt <= COCREATE_MAX_GENERATE_ATTEMPTS && payload.files.length === 0;
        attempt++
      ) {
        const fallbackPrompt = [
          'Stage 5 fallback generation. Previous response was not parseable.',
          'Return STRICT JSON only (no markdown/prose):',
          '{"summary":"string","files":[{"path":"string","language":"optional string","content":"string"}]}',
          'Requirements:',
          '- Generate exactly 4 critical files.',
          '- Each path must be relative and include extension.',
          '- Each content must be compile-ready source.',
          '- Keep files concise.',
          '',
          'Context:',
          coCreateContext,
        ].join('\n');

        const fallbackRaw = await runAIText({
          project,
          stageIndex: 5,
          action: 'generate',
          llmRole: 'primary',
          prompt: fallbackPrompt,
        });
        lastRawOutput = fallbackRaw;
        const fallbackPayload = parseCoCreatePayload(fallbackRaw);
        if (fallbackPayload.files.length > 0) {
          payload = {
            summary: fallbackPayload.summary.trim() || payload.summary,
            files: fallbackPayload.files,
          };
          break;
        }
      }

      for (let round = 1; round <= 3; round++) {
        const supplementalNeeded = Math.max(0, COCREATE_MIN_FILE_TARGET - payload.files.length);
        if (supplementalNeeded <= 0) break;
        setGenStep(`Expanding generated codebase (pass ${round})...`);
        const supplementalFiles = await generateSupplementalFiles({
          project,
          existingFiles: payload.files,
          neededCount: supplementalNeeded,
          onProgress: (completed, total) => {
            const pct = Math.min(96, 80 + Math.floor((completed / Math.max(1, total)) * 16));
            setProgress(pct);
            setStageProgress(activeProjectId, 5, pct);
          },
        });
        if (supplementalFiles.length === 0) {
          continue;
        }
        payload = {
          summary: payload.summary,
          files: mergeGeneratedFiles(payload.files, supplementalFiles),
        };
      }

      if (payload.files.length === 0) {
        const preview = compactText(lastRawOutput || '', 240).replace(/\n/g, ' ');
        throw new Error(
          `CoCreate output could not be parsed into files after recovery attempts. Preview: ${preview || '(empty output)'}`,
        );
      }

      const existingFiles = project.modernizedFiles || [];
      const nextFiles = applyGeneratedFiles(existingFiles, payload.files);
      const generatedFileCount = flattenFiles(nextFiles).length;
      if (generatedFileCount === 0) {
        throw new Error('CoCreate did not produce any modernized files. Adjust Stage 4 approach or rerun.');
      }

      if (payload.files.length > 0) {
        setModernizedFiles(activeProjectId, nextFiles);
      }

      setCocreateSummary(payload.summary);
      setStageDraft(activeProjectId, 5, {
        cocreateSummary: payload.summary,
        traceabilityRows: [],
      });
      setProgress(80);
      setStageProgress(activeProjectId, 5, 80);
      setPhase('generated');
    } catch (error) {
      setPhase('idle');
      setProgress(0);
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 5, message);
      notifyStageFailed(5, message);
      toast({
        title: 'CoCreate failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [
    activeProjectId,
    project,
    setStageDraft,
    setStageProgress,
    setStageStatus,
    setModernizedFiles,
    logStageFailure,
    notifyStageFailed,
  ]);

  const handleValidate = useCallback(async () => {
    if (!activeProjectId || !project) return;
    setPhase('validating');

    try {
      let currentSummary = cocreateSummary;
      let currentFiles = project.modernizedFiles || [];
      let currentRows = await generateTraceabilityRows({
        project,
        summary: currentSummary,
        files: currentFiles,
      });

      let validation = await generateValidationResult({
        project,
        stageIndex: 5,
        stageOutput: buildValidationStageOutput(currentSummary, currentRows, currentFiles),
      });

      for (
        let attempt = 1;
        attempt <= COCREATE_MAX_REFINEMENT_ATTEMPTS && validation.confidenceScore < targetConfidence;
        attempt++
      ) {
        setProgress(Math.min(96, 82 + attempt * 6));
        setStageProgress(activeProjectId, 5, Math.min(96, 82 + attempt * 6));

        const improvePrompt = [
          'Improve Stage 5 migration output to increase validation confidence.',
          'Return STRICT JSON only:',
          '{"summary":"string","files":[{"path":"string","language":"optional string","content":"string"}]}',
          'Requirements:',
          '- Keep target modern stack.',
          '- Address listed validation findings.',
          '- Return complete file content for changed files only.',
          '',
          `Current confidence: ${validation.confidenceScore}; required minimum: ${targetConfidence}.`,
          'Validation findings (top):',
          compactText(JSON.stringify(validation.findings.slice(0, 4)), 900),
          '',
          'Context:',
          buildCoCreateContext(project, 'supplemental'),
          '',
          'Current summary:',
          compactText(currentSummary, 900),
          '',
          'Current generated files:',
          buildModernizedFileContext(currentFiles),
        ].join('\n');

        const improveRaw = await runAIText({
          project,
          stageIndex: 5,
          action: 'generate',
          llmRole: 'primary',
          prompt: improvePrompt,
        });

        const improvePayload = parseCoCreatePayload(improveRaw);
        if (improvePayload.summary.trim()) currentSummary = improvePayload.summary.trim();
        if (improvePayload.files.length > 0) {
          currentFiles = applyGeneratedFiles(currentFiles, improvePayload.files);
          setModernizedFiles(activeProjectId, currentFiles);
        }

        currentRows = await generateTraceabilityRows({
          project,
          summary: currentSummary,
          files: currentFiles,
        });

        validation = await generateValidationResult({
          project,
          stageIndex: 5,
          stageOutput: buildValidationStageOutput(currentSummary, currentRows, currentFiles),
        });
      }

      setCocreateSummary(currentSummary);
      setTraceabilityRows(currentRows);
      setStageDraft(activeProjectId, 5, {
        cocreateSummary: currentSummary,
        traceabilityRows: currentRows,
      });
      setValidationResult(activeProjectId, 5, validation);
      setProgress(100);
      setStageProgress(activeProjectId, 5, 100);
      setPhase('done');

      if (validation.confidenceScore < targetConfidence) {
        const message = `CoCreate confidence ${validation.confidenceScore}% is below required ${targetConfidence}%. Regenerate/refine before approval.`;
        logStageFailure(activeProjectId, 5, message);
        toast({
          title: 'Confidence threshold not met',
          description: message,
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'CoCreate validated',
          description: `Confidence ${validation.confidenceScore}% meets required threshold (${targetConfidence}%).`,
        });
      }
    } catch (error) {
      setPhase('generated');
      const message = error instanceof Error ? error.message : 'AI request failed.';
      logStageFailure(activeProjectId, 5, message);
      notifyStageFailed(5, message);
      toast({
        title: 'Validation failed',
        description: message,
        variant: 'destructive',
      });
    }
  }, [
    activeProjectId,
    cocreateSummary,
    logStageFailure,
    notifyStageFailed,
    project,
    setModernizedFiles,
    setStageDraft,
    setStageProgress,
    setValidationResult,
    targetConfidence,
  ]);

  const statusIcon = (status: string) =>
    status === 'implemented' ? <CheckCircle2 className="h-4 w-4 text-success" /> :
    status === 'partial' ? <AlertTriangle className="h-4 w-4 text-warning" /> :
    <XCircle className="h-4 w-4 text-destructive" />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold">CoCreate</h2>
        <p className="text-sm text-muted-foreground">
          Generate migration-ready modernized code aligned to the approved target stack.
        </p>
      </div>
      <StagePromptBanner stageIndex={5} />

      {phase === 'idle' && (
        <Button onClick={handleGenerate}><Sparkles className="h-4 w-4 mr-1" /> Generate Modernized Code</Button>
      )}

      {phase === 'generating' && (
        <div className="space-y-3">
          <Progress value={progress} className="h-2" />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {genStep}
          </div>
        </div>
      )}

      {(phase === 'generated' || phase === 'validating' || phase === 'done') && (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">CoCreate Summary</CardTitle></CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-sm terminal-font">{cocreateSummary}</pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Generated Codebase</CardTitle></CardHeader>
            <CardContent>
              <FileTree nodes={project?.modernizedFiles || []} />
            </CardContent>
          </Card>

          {phase === 'generated' && (
            <Button onClick={handleValidate}><Sparkles className="h-4 w-4 mr-1" /> Validate & Harden</Button>
          )}

          {phase === 'validating' && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Validating and hardening migration output...
            </div>
          )}
        </>
      )}

      {phase === 'done' && (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Traceability Matrix</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Requirement</TableHead>
                    <TableHead>Component</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {traceabilityRows.map((row, index) => (
                    <TableRow key={index}>
                      <TableCell className="text-sm">{row.requirement}</TableCell>
                      <TableCell className="terminal-font text-xs">{row.component}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {statusIcon(row.status)}
                          <span className="text-xs capitalize">{row.status}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {stage?.validationResult && <ValidationResults result={stage.validationResult} />}

          {!confidenceMet && (
            <Card className="border-warning/40 bg-warning/10">
              <CardContent className="p-4 text-sm text-warning-foreground">
                Confidence is {latestConfidence}% and required minimum is {targetConfidence}%. Approval is blocked until threshold is met.
              </CardContent>
            </Card>
          )}

          <ApprovalGate
            approved={stage?.approved ?? false}
            history={stage?.approvalHistory ?? []}
            onApprove={(comment) => activeProjectId && approveStage(activeProjectId, 5, 'approved', undefined, false, comment)}
            onReject={(comment) => {
              if (activeProjectId) {
                approveStage(activeProjectId, 5, 'rejected', undefined, false, comment);
                clearStageDraft(activeProjectId, 5);
                setPhase('idle');
              }
            }}
            stageIndex={5}
            onRerun={() => {
              if (activeProjectId) {
                clearStageDraft(activeProjectId, 5);
                rerunStage(activeProjectId, 5);
                setPhase('idle');
              }
            }}
            onSkip={() => { if (activeProjectId) skipStage(activeProjectId, 5); }}
          />

          {!confidenceMet && (
            <Button onClick={handleGenerate} variant="outline">
              <Sparkles className="h-4 w-4 mr-1" /> Regenerate for Higher Confidence
            </Button>
          )}
        </>
      )}
    </div>
  );
};
