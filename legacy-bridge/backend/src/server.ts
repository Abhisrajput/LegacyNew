import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Pool } from 'pg';
import { createClient, type RedisClientType } from 'redis';
import { z } from 'zod';
import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

dotenv.config();

const NODE_ENV = process.env.NODE_ENV || 'development';
const PORT = Number(process.env.PORT || 8787);
const POSTGRES_URL = process.env.POSTGRES_URL || 'postgres://legacy:legacy@localhost:5432/legacy_bridge';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const MINIO_ENDPOINT = process.env.MINIO_ENDPOINT || 'http://localhost:9000';
const MINIO_ACCESS_KEY = process.env.MINIO_ACCESS_KEY || 'minioadmin';
const MINIO_SECRET_KEY = process.env.MINIO_SECRET_KEY || 'minioadmin';
const MINIO_BUCKET = process.env.MINIO_BUCKET || 'legacy-bridge-artifacts';
const MINIO_REGION = process.env.MINIO_REGION || 'us-east-1';
const MINIO_FORCE_PATH_STYLE = (process.env.MINIO_FORCE_PATH_STYLE || 'true').toLowerCase() === 'true';

type UserRole = 'admin' | 'sme' | 'developer' | 'architect';
type AuthMode = 'otp' | 'both';
type ProjectMemberRole = 'sme' | 'developer' | 'architect';

type UserRow = {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  auth_mode: AuthMode;
  created_at: string;
};

type ProjectRow = {
  id: string;
  name: string;
  description: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  current_stage: number;
  completed: boolean;
  stages: unknown;
  settings: unknown;
  task_config: unknown;
  stage_prompts: unknown;
  prompt_history: unknown;
  codebase_source: unknown;
  supporting_documents: unknown;
  folder_structure: unknown;
  applied_template: string | null;
  custom_models: unknown;
  modernized_files: unknown;
  files_processed: number;
  lines_analyzed: number;
  lines_after_migration: number;
  tokens_used: number;
};

type ProjectMemberRow = {
  id: string;
  project_id: string;
  user_email: string;
  name: string;
  role: ProjectMemberRole;
  added_at: string;
};

const pool = new Pool({
  connectionString: POSTGRES_URL,
});

let redisClient: RedisClientType | null = null;
let redisAvailable = false;
const inMemoryOtp = new Map<string, { code: string; expiresAt: number }>();

const s3Client = new S3Client({
  region: MINIO_REGION,
  endpoint: MINIO_ENDPOINT,
  forcePathStyle: MINIO_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: MINIO_ACCESS_KEY,
    secretAccessKey: MINIO_SECRET_KEY,
  },
});

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeRole(role: unknown): UserRole {
  if (role === 'admin' || role === 'sme' || role === 'architect' || role === 'developer') return role;
  return 'developer';
}

function normalizeMemberRole(role: unknown): ProjectMemberRole {
  if (role === 'sme' || role === 'architect' || role === 'developer') return role;
  return 'developer';
}

function authModeForRole(role: UserRole): AuthMode {
  return role === 'admin' ? 'both' : 'otp';
}

function passwordHash(rawPassword: string): string {
  return crypto.createHash('sha256').update(rawPassword).digest('hex');
}

function randomOtp(): string {
  return `${Math.floor(100000 + Math.random() * 900000)}`;
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function initializeSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'sme', 'developer', 'architect')),
      auth_mode TEXT NOT NULL CHECK (auth_mode IN ('otp', 'both')),
      password_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS projects (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      current_stage INTEGER NOT NULL DEFAULT 0,
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      stages JSONB NOT NULL DEFAULT '[]'::jsonb,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      task_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      stage_prompts JSONB NOT NULL DEFAULT '{}'::jsonb,
      prompt_history JSONB NOT NULL DEFAULT '{}'::jsonb,
      codebase_source JSONB,
      supporting_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
      folder_structure JSONB NOT NULL DEFAULT '[]'::jsonb,
      applied_template TEXT,
      custom_models JSONB NOT NULL DEFAULT '[]'::jsonb,
      modernized_files JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS codebase_source JSONB;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS supporting_documents JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS folder_structure JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS applied_template TEXT;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS custom_models JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS modernized_files JSONB NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS project_members (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('sme', 'developer', 'architect')),
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, user_email)
    );

    CREATE TABLE IF NOT EXISTS project_metrics (
      project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      files_processed INTEGER NOT NULL DEFAULT 0,
      lines_analyzed INTEGER NOT NULL DEFAULT 0,
      lines_after_migration INTEGER NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS project_artifacts (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      object_key TEXT NOT NULL,
      bucket_name TEXT NOT NULL,
      content_type TEXT,
      size_bytes BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function seedAdminUser(): Promise<void> {
  const email = 'admin@legacymod.local';
  await pool.query(
    `
      INSERT INTO users (id, email, username, role, auth_mode, password_hash, created_at)
      VALUES ($1, $2, $3, 'admin', 'both', $4, NOW())
      ON CONFLICT (email) DO UPDATE
      SET username = EXCLUDED.username,
          role = 'admin',
          auth_mode = 'both'
    `,
    [crypto.randomUUID(), email, 'Platform Admin', passwordHash('admin123')],
  );
}

async function initializeRedis(): Promise<void> {
  try {
    redisClient = createClient({ url: REDIS_URL });
    redisClient.on('error', () => {
      redisAvailable = false;
    });
    await redisClient.connect();
    redisAvailable = true;
  } catch {
    redisClient = null;
    redisAvailable = false;
  }
}

async function initializeBucket(): Promise<void> {
  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: MINIO_BUCKET }));
  } catch {
    try {
      await s3Client.send(new CreateBucketCommand({ Bucket: MINIO_BUCKET }));
    } catch {
      // Bucket init failure should not block API startup.
    }
  }
}

async function setOtpChallenge(email: string, otp: string, ttlSeconds: number): Promise<void> {
  const key = `otp:${normalizeEmail(email)}`;
  if (redisAvailable && redisClient) {
    await redisClient.setEx(key, ttlSeconds, otp);
    return;
  }
  inMemoryOtp.set(key, {
    code: otp,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

async function getOtpChallenge(email: string): Promise<string | null> {
  const key = `otp:${normalizeEmail(email)}`;
  if (redisAvailable && redisClient) {
    const value = (await redisClient.get(key)) as string | null;
    return value || null;
  }
  const challenge = inMemoryOtp.get(key);
  if (!challenge) return null;
  if (Date.now() > challenge.expiresAt) {
    inMemoryOtp.delete(key);
    return null;
  }
  return challenge.code;
}

async function clearOtpChallenge(email: string): Promise<void> {
  const key = `otp:${normalizeEmail(email)}`;
  if (redisAvailable && redisClient) {
    await redisClient.del(key);
    return;
  }
  inMemoryOtp.delete(key);
}

async function ensureUserForMember(name: string, email: string, role: ProjectMemberRole): Promise<void> {
  const normalizedEmail = normalizeEmail(email);
  const normalizedRole = normalizeRole(role);
  const desiredAuthMode = authModeForRole(normalizedRole);

  const existing = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE email = $1`,
    [normalizedEmail],
  );

  if (existing.rowCount === 0) {
    await pool.query(
      `
        INSERT INTO users (id, email, username, role, auth_mode, password_hash, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW())
      `,
      [
        crypto.randomUUID(),
        normalizedEmail,
        name.trim() || normalizedEmail.split('@')[0] || 'User',
        normalizedRole,
        desiredAuthMode,
        passwordHash(crypto.randomUUID()),
      ],
    );
    return;
  }

  const user = existing.rows[0];
  if (user.role === 'admin') return;

  await pool.query(
    `
      UPDATE users
      SET username = $1, role = $2, auth_mode = $3
      WHERE email = $4
    `,
    [
      name.trim() || user.username,
      normalizedRole,
      authModeForRole(normalizedRole),
      normalizedEmail,
    ],
  );
}

function toPublicUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    authMode: row.auth_mode,
    createdAt: row.created_at,
  };
}

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      ok: true,
      services: {
        postgres: 'up',
        redis: redisAvailable ? 'up' : 'degraded',
        objectStorage: 'configured',
      },
      timestamp: nowIso(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Health check failed';
    res.status(500).json({ ok: false, error: message, timestamp: nowIso() });
  }
});

app.post('/api/auth/password/signin', async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const query = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE email = $1`,
    [email],
  );
  if (query.rowCount === 0) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = query.rows[0];
  if (user.auth_mode === 'otp') {
    res.status(400).json({ error: 'This account uses OTP sign-in only.' });
    return;
  }

  const passwordQuery = await pool.query<{ password_hash: string | null }>(
    `SELECT password_hash FROM users WHERE email = $1`,
    [email],
  );
  const hash = passwordQuery.rows[0]?.password_hash || null;
  if (!hash || hash !== passwordHash(parsed.data.password)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  res.json({ user: toPublicUser(user) });
});

app.post('/api/auth/otp/request', async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const query = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE email = $1`,
    [email],
  );
  if (query.rowCount === 0) {
    res.status(404).json({ error: 'No user found with that email.' });
    return;
  }

  const user = query.rows[0];
  if (user.auth_mode !== 'otp' && user.auth_mode !== 'both') {
    res.status(400).json({ error: 'OTP is not enabled for this account.' });
    return;
  }

  const otp = randomOtp();
  await setOtpChallenge(email, otp, 600);
  res.json({
    ok: true,
    message: 'OTP generated.',
    ...(NODE_ENV !== 'production' ? { debugCode: otp } : {}),
  });
});

app.post('/api/auth/otp/verify', async (req, res) => {
  const parsed = z.object({ email: z.string().email(), otp: z.string().min(4).max(8) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const expected = await getOtpChallenge(email);
  if (!expected || expected !== parsed.data.otp.trim()) {
    res.status(401).json({ error: 'Invalid or expired OTP.' });
    return;
  }
  await clearOtpChallenge(email);

  const query = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE email = $1`,
    [email],
  );
  if (query.rowCount === 0) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  res.json({ user: toPublicUser(query.rows[0]) });
});

app.get('/api/users', async (_req, res) => {
  const users = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users ORDER BY created_at DESC`,
  );
  res.json({
    users: users.rows.map((row) => toPublicUser(row)),
  });
});

app.post('/api/users/invite', async (req, res) => {
  const parsed = z
    .object({
      email: z.string().email(),
      username: z.string().trim().min(1).optional(),
      role: z.enum(['admin', 'sme', 'developer', 'architect']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const role = normalizeRole(parsed.data.role || 'developer');
  const authMode = authModeForRole(role);
  const email = normalizeEmail(parsed.data.email);

  const existing = await pool.query(`SELECT id FROM users WHERE email = $1`, [email]);
  if (existing.rowCount > 0) {
    res.status(409).json({ error: 'User already exists.' });
    return;
  }

  const tempPassword = `Temp-${crypto.randomBytes(4).toString('hex')}`;
  const inserted = await pool.query<UserRow>(
    `
      INSERT INTO users (id, email, username, role, auth_mode, password_hash, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING id, email, username, role, auth_mode, created_at
    `,
    [
      crypto.randomUUID(),
      email,
      parsed.data.username?.trim() || email.split('@')[0] || 'User',
      role,
      authMode,
      passwordHash(tempPassword),
    ],
  );

  res.status(201).json({
    user: toPublicUser(inserted.rows[0]),
    ...(authMode === 'both' && NODE_ENV !== 'production' ? { tempPassword } : {}),
  });
});

app.put('/api/users/:userId', async (req, res) => {
  const userId = req.params.userId;
  const parsed = z
    .object({
      username: z.string().trim().min(1).optional(),
      role: z.enum(['admin', 'sme', 'developer', 'architect']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const existing = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE id = $1`,
    [userId],
  );
  if (existing.rowCount === 0) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const current = existing.rows[0];
  const nextRole = normalizeRole(parsed.data.role || current.role);
  if (current.role === 'admin' && nextRole !== 'admin') {
    const adminCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users WHERE role = 'admin'`,
    );
    if (Number(adminCount.rows[0]?.count || '0') <= 1) {
      res.status(400).json({ error: 'At least one admin account is required.' });
      return;
    }
  }

  const updated = await pool.query<UserRow>(
    `
      UPDATE users
      SET username = $1,
          role = $2,
          auth_mode = $3
      WHERE id = $4
      RETURNING id, email, username, role, auth_mode, created_at
    `,
    [
      parsed.data.username?.trim() || current.username,
      nextRole,
      authModeForRole(nextRole),
      userId,
    ],
  );

  res.json({ user: toPublicUser(updated.rows[0]) });
});

app.delete('/api/users/:userId', async (req, res) => {
  const userId = req.params.userId;
  const existing = await pool.query<UserRow>(
    `SELECT id, email, username, role, auth_mode, created_at FROM users WHERE id = $1`,
    [userId],
  );
  if (existing.rowCount === 0) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const user = existing.rows[0];
  if (user.role === 'admin') {
    const adminCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users WHERE role = 'admin'`,
    );
    if (Number(adminCount.rows[0]?.count || '0') <= 1) {
      res.status(400).json({ error: 'At least one admin account is required.' });
      return;
    }
  }

  await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
  await pool.query(`DELETE FROM project_members WHERE user_email = $1`, [user.email]);
  await clearOtpChallenge(user.email);
  res.json({ ok: true, removedEmail: user.email });
});

app.get('/api/projects', async (req, res) => {
  const memberEmailParam = typeof req.query.memberEmail === 'string' ? normalizeEmail(req.query.memberEmail) : null;

  const projectsQuery = await pool.query<ProjectRow>(
    `
      SELECT
        p.id,
        p.name,
        p.description,
        p.created_by,
        p.created_at,
        p.updated_at,
        p.current_stage,
        p.completed,
        p.stages,
        p.settings,
        p.task_config,
        p.stage_prompts,
        p.prompt_history,
        p.codebase_source,
        p.supporting_documents,
        p.folder_structure,
        p.applied_template,
        p.custom_models,
        p.modernized_files,
        COALESCE(m.files_processed, 0) AS files_processed,
        COALESCE(m.lines_analyzed, 0) AS lines_analyzed,
        COALESCE(m.lines_after_migration, 0) AS lines_after_migration,
        COALESCE(m.tokens_used, 0) AS tokens_used
      FROM projects p
      LEFT JOIN project_metrics m ON m.project_id = p.id
      WHERE ($1::text IS NULL OR EXISTS (
        SELECT 1
        FROM project_members pm
        WHERE pm.project_id = p.id
          AND LOWER(pm.user_email) = $1
      ))
      ORDER BY p.updated_at DESC
    `,
    [memberEmailParam],
  );

  const projectIds = projectsQuery.rows.map((row) => row.id);
  let members: ProjectMemberRow[] = [];
  if (projectIds.length > 0) {
    const membersQuery = await pool.query<ProjectMemberRow>(
      `
        SELECT id, project_id, user_email, name, role, added_at
        FROM project_members
        WHERE project_id = ANY($1::uuid[])
        ORDER BY added_at ASC
      `,
      [projectIds],
    );
    members = membersQuery.rows;
  }

  const membersByProject = new Map<string, ProjectMemberRow[]>();
  members.forEach((member) => {
    const current = membersByProject.get(member.project_id) || [];
    current.push(member);
    membersByProject.set(member.project_id, current);
  });

  const payload = projectsQuery.rows.map((project) => ({
    id: project.id,
    name: project.name,
    description: project.description,
    createdBy: project.created_by,
    createdAt: project.created_at,
    updatedAt: project.updated_at,
    currentStage: project.current_stage,
    completed: project.completed,
    stages: project.stages,
    settings: project.settings,
    taskConfig: project.task_config,
    stagePrompts: project.stage_prompts,
    promptHistory: project.prompt_history,
    codebaseSource: project.codebase_source,
    supportingDocuments: project.supporting_documents,
    folderStructure: project.folder_structure,
    appliedTemplate: project.applied_template,
    customModels: project.custom_models,
    modernizedFiles: project.modernized_files,
    members: (membersByProject.get(project.id) || []).map((member) => ({
      id: member.id,
      name: member.name,
      email: member.user_email,
      role: member.role,
      addedAt: member.added_at,
    })),
    metrics: {
      filesProcessed: project.files_processed,
      linesAnalyzed: project.lines_analyzed,
      linesAfterMigration: project.lines_after_migration,
      tokensUsed: project.tokens_used,
    },
  }));

  res.json({ projects: payload });
});

app.post('/api/projects', async (req, res) => {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1),
      description: z.string().optional(),
      createdBy: z.string().trim().min(1).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const projectId = parsed.data.id || crypto.randomUUID();
  await pool.query(
    `
      INSERT INTO projects (
        id, name, description, created_by, created_at, updated_at,
        current_stage, completed, stages, settings, task_config, stage_prompts, prompt_history,
        codebase_source, supporting_documents, folder_structure, applied_template, custom_models, modernized_files
      )
      VALUES (
        $1, $2, $3, $4, NOW(), NOW(),
        0, FALSE, '[]'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb,
        NULL, '[]'::jsonb, '[]'::jsonb, NULL, '[]'::jsonb, '[]'::jsonb
      )
      ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description,
          created_by = EXCLUDED.created_by,
          updated_at = NOW()
    `,
    [
      projectId,
      parsed.data.name.trim(),
      (parsed.data.description || '').trim(),
      parsed.data.createdBy?.trim() || 'Current User',
    ],
  );

  await pool.query(
    `
      INSERT INTO project_metrics (project_id, files_processed, lines_analyzed, lines_after_migration, tokens_used)
      VALUES ($1, 0, 0, 0, 0)
    `,
    [projectId],
  );

  res.status(201).json({ id: projectId });
});

app.put('/api/projects/:projectId/state', async (req, res) => {
  const projectId = req.params.projectId;
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1),
      description: z.string().optional(),
      currentStage: z.number().int().nonnegative().optional(),
      stages: z.any().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
      createdBy: z.string().trim().min(1).optional(),
      codebaseSource: z.any().optional().nullable(),
      supportingDocuments: z.any().optional(),
      settings: z.any().optional(),
      taskConfig: z.any().optional(),
      completed: z.boolean().optional(),
      members: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string().trim().min(1),
            email: z.string().email(),
            role: z.enum(['sme', 'developer', 'architect']),
            addedAt: z.string().optional(),
          }),
        )
        .optional(),
      metrics: z
        .object({
          filesProcessed: z.number().int().nonnegative().optional(),
          linesAnalyzed: z.number().int().nonnegative().optional(),
          linesAfterMigration: z.number().int().nonnegative().optional(),
          tokensUsed: z.number().int().nonnegative().optional(),
        })
        .optional(),
      folderStructure: z.any().optional(),
      stagePrompts: z.any().optional(),
      promptHistory: z.any().optional(),
      appliedTemplate: z.string().optional().nullable(),
      customModels: z.any().optional(),
      modernizedFiles: z.any().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid project state payload.' });
    return;
  }

  const data = parsed.data;
  if (data.id && data.id !== projectId) {
    res.status(400).json({ error: 'Project ID mismatch between path and payload.' });
    return;
  }

  const createdAt = data.createdAt && !Number.isNaN(Date.parse(data.createdAt)) ? data.createdAt : nowIso();
  const updatedAt = data.updatedAt && !Number.isNaN(Date.parse(data.updatedAt)) ? data.updatedAt : nowIso();

  await pool.query(
    `
      INSERT INTO projects (
        id, name, description, created_by, created_at, updated_at,
        current_stage, completed, stages, settings, task_config, stage_prompts, prompt_history,
        codebase_source, supporting_documents, folder_structure, applied_template, custom_models, modernized_files
      )
      VALUES (
        $1, $2, $3, $4, $5::timestamptz, $6::timestamptz,
        $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb,
        $14::jsonb, $15::jsonb, $16::jsonb, $17, $18::jsonb, $19::jsonb
      )
      ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description,
          created_by = EXCLUDED.created_by,
          updated_at = EXCLUDED.updated_at,
          current_stage = EXCLUDED.current_stage,
          completed = EXCLUDED.completed,
          stages = EXCLUDED.stages,
          settings = EXCLUDED.settings,
          task_config = EXCLUDED.task_config,
          stage_prompts = EXCLUDED.stage_prompts,
          prompt_history = EXCLUDED.prompt_history,
          codebase_source = EXCLUDED.codebase_source,
          supporting_documents = EXCLUDED.supporting_documents,
          folder_structure = EXCLUDED.folder_structure,
          applied_template = EXCLUDED.applied_template,
          custom_models = EXCLUDED.custom_models,
          modernized_files = EXCLUDED.modernized_files
    `,
    [
      projectId,
      data.name.trim(),
      (data.description || '').trim(),
      data.createdBy?.trim() || 'Current User',
      createdAt,
      updatedAt,
      data.currentStage ?? 0,
      Boolean(data.completed),
      JSON.stringify(data.stages || []),
      JSON.stringify(data.settings || {}),
      JSON.stringify(data.taskConfig || {}),
      JSON.stringify(data.stagePrompts || {}),
      JSON.stringify(data.promptHistory || {}),
      data.codebaseSource ? JSON.stringify(data.codebaseSource) : null,
      JSON.stringify(data.supportingDocuments || []),
      JSON.stringify(data.folderStructure || []),
      data.appliedTemplate || null,
      JSON.stringify(data.customModels || []),
      JSON.stringify(data.modernizedFiles || []),
    ],
  );

  const metrics = data.metrics || {};
  await pool.query(
    `
      INSERT INTO project_metrics (
        project_id, files_processed, lines_analyzed, lines_after_migration, tokens_used
      )
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (project_id) DO UPDATE
      SET files_processed = EXCLUDED.files_processed,
          lines_analyzed = EXCLUDED.lines_analyzed,
          lines_after_migration = EXCLUDED.lines_after_migration,
          tokens_used = EXCLUDED.tokens_used
    `,
    [
      projectId,
      metrics.filesProcessed ?? 0,
      metrics.linesAnalyzed ?? 0,
      metrics.linesAfterMigration ?? 0,
      metrics.tokensUsed ?? 0,
    ],
  );

  if (Array.isArray(data.members)) {
    await pool.query(`DELETE FROM project_members WHERE project_id = $1`, [projectId]);
    for (const member of data.members) {
      const normalizedEmail = normalizeEmail(member.email);
      const normalizedRole = normalizeMemberRole(member.role);
      await ensureUserForMember(member.name, normalizedEmail, normalizedRole);
      await pool.query(
        `
          INSERT INTO project_members (id, project_id, user_email, name, role, added_at)
          VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
        `,
        [
          member.id || crypto.randomUUID(),
          projectId,
          normalizedEmail,
          member.name.trim(),
          normalizedRole,
          member.addedAt && !Number.isNaN(Date.parse(member.addedAt)) ? member.addedAt : nowIso(),
        ],
      );
    }
  }

  res.json({ ok: true });
});

app.delete('/api/projects/:projectId', async (req, res) => {
  const projectId = req.params.projectId;
  const existing = await pool.query(`SELECT id FROM projects WHERE id = $1`, [projectId]);
  if (existing.rowCount === 0) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  await pool.query(`DELETE FROM projects WHERE id = $1`, [projectId]);
  res.json({ ok: true });
});

app.post('/api/projects/:projectId/members', async (req, res) => {
  const projectId = req.params.projectId;
  const parsed = z
    .object({
      name: z.string().trim().min(1),
      email: z.string().email(),
      role: z.enum(['sme', 'developer', 'architect']),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const project = await pool.query(`SELECT id FROM projects WHERE id = $1`, [projectId]);
  if (project.rowCount === 0) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  const normalizedRole = normalizeMemberRole(parsed.data.role);
  await ensureUserForMember(parsed.data.name, normalizedEmail, normalizedRole);

  const memberId = crypto.randomUUID();
  const upserted = await pool.query<ProjectMemberRow>(
    `
      INSERT INTO project_members (id, project_id, user_email, name, role, added_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      ON CONFLICT (project_id, user_email) DO UPDATE
      SET name = EXCLUDED.name,
          role = EXCLUDED.role
      RETURNING id, project_id, user_email, name, role, added_at
    `,
    [memberId, projectId, normalizedEmail, parsed.data.name.trim(), normalizedRole],
  );

  await pool.query(`UPDATE projects SET updated_at = NOW() WHERE id = $1`, [projectId]);

  const member = upserted.rows[0];
  res.status(201).json({
    member: {
      id: member.id,
      name: member.name,
      email: member.user_email,
      role: member.role,
      addedAt: member.added_at,
    },
  });
});

app.delete('/api/projects/:projectId/members/:memberId', async (req, res) => {
  const { projectId, memberId } = req.params;
  const deleted = await pool.query(
    `DELETE FROM project_members WHERE project_id = $1 AND id = $2 RETURNING id`,
    [projectId, memberId],
  );
  if (deleted.rowCount === 0) {
    res.status(404).json({ error: 'Project member not found.' });
    return;
  }
  await pool.query(`UPDATE projects SET updated_at = NOW() WHERE id = $1`, [projectId]);
  res.json({ ok: true });
});

app.patch('/api/projects/:projectId/metrics', async (req, res) => {
  const projectId = req.params.projectId;
  const parsed = z
    .object({
      filesProcessed: z.number().int().nonnegative().optional(),
      linesAnalyzed: z.number().int().nonnegative().optional(),
      linesAfterMigration: z.number().int().nonnegative().optional(),
      tokensUsed: z.number().int().nonnegative().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid metrics payload.' });
    return;
  }

  const existing = await pool.query(`SELECT project_id FROM project_metrics WHERE project_id = $1`, [projectId]);
  if (existing.rowCount === 0) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const data = parsed.data;
  await pool.query(
    `
      UPDATE project_metrics
      SET files_processed = COALESCE($1, files_processed),
          lines_analyzed = COALESCE($2, lines_analyzed),
          lines_after_migration = COALESCE($3, lines_after_migration),
          tokens_used = COALESCE($4, tokens_used)
      WHERE project_id = $5
    `,
    [data.filesProcessed, data.linesAnalyzed, data.linesAfterMigration, data.tokensUsed, projectId],
  );
  await pool.query(`UPDATE projects SET updated_at = NOW() WHERE id = $1`, [projectId]);
  res.json({ ok: true });
});

app.post('/api/storage/presign-upload', async (req, res) => {
  const parsed = z
    .object({
      projectId: z.string().uuid(),
      fileName: z.string().trim().min(1),
      contentType: z.string().trim().min(1).optional(),
      sizeBytes: z.number().int().nonnegative().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid upload request.' });
    return;
  }

  const safeName = sanitizeFileName(parsed.data.fileName);
  const key = `${parsed.data.projectId}/${Date.now()}-${safeName}`;
  const command = new PutObjectCommand({
    Bucket: MINIO_BUCKET,
    Key: key,
    ContentType: parsed.data.contentType || 'application/octet-stream',
  });
  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 600 });

  await pool.query(
    `
      INSERT INTO project_artifacts (id, project_id, object_key, bucket_name, content_type, size_bytes, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
    `,
    [
      crypto.randomUUID(),
      parsed.data.projectId,
      key,
      MINIO_BUCKET,
      parsed.data.contentType || 'application/octet-stream',
      parsed.data.sizeBytes ?? null,
    ],
  );

  res.json({
    uploadUrl,
    objectKey: key,
    bucket: MINIO_BUCKET,
    expiresIn: 600,
    method: 'PUT',
  });
});

app.get('/api/storage/presign-download', async (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';
  if (!key) {
    res.status(400).json({ error: 'Query param "key" is required.' });
    return;
  }
  const command = new GetObjectCommand({
    Bucket: MINIO_BUCKET,
    Key: key,
  });
  const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn: 600 });
  res.json({
    downloadUrl,
    objectKey: key,
    bucket: MINIO_BUCKET,
    expiresIn: 600,
    method: 'GET',
  });
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : 'Internal server error';
  res.status(500).json({ error: message });
});

async function startServer(): Promise<void> {
  await initializeSchema();
  await seedAdminUser();
  await initializeRedis();
  await initializeBucket();

  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Storage API listening on http://localhost:${PORT}`);
  });
}

startServer().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  // eslint-disable-next-line no-console
  console.error('Failed to start storage API:', message);
  process.exit(1);
});
