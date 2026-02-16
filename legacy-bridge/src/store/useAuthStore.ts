import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  getPlatformApiErrorMessage,
  isPlatformApiError,
  platformDeleteUser,
  platformInviteUser,
  platformListUsers,
  platformRequestOtp,
  platformSignInWithPassword,
  platformUpdateUser,
  platformVerifyOtp,
  type PlatformApiUser,
} from '@/lib/platformApi';

export interface AuthSession {
  userId: string;
  issuedAt: string;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: 'admin' | 'sme' | 'developer' | 'architect';
  authMode?: 'password' | 'otp' | 'both';
  avatarUrl?: string;
  createdAt: string;
}

interface LocalAuthUserRecord extends AuthUser {
  password: string;
}

interface InviteResult {
  error?: string;
  tempPassword?: string;
}

interface OtpRequestResult {
  error?: string;
  debugCode?: string;
}

interface OtpVerifyResult {
  error?: string;
}

interface UserUpdateInput {
  username?: string;
  role?: AuthUser['role'];
  authMode?: AuthUser['authMode'];
}

interface EnsureProjectUserInput {
  name: string;
  email: string;
  role: 'sme' | 'developer' | 'architect';
}

interface OtpChallengeRecord {
  email: string;
  code: string;
  expiresAt: string;
  issuedAt: string;
}

interface AuthStore {
  user: AuthUser | null;
  session: AuthSession | null;
  usersCache: AuthUser[];
  loading: boolean;
  initialized: boolean;
  isPasswordRecovery: boolean;
  recoveryEmail: string | null;

  // Actions
  initialize: () => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ error?: string }>;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  requestSignInOtp: (email: string) => Promise<OtpRequestResult>;
  verifySignInOtp: (email: string, otp: string) => Promise<OtpVerifyResult>;
  signOut: () => Promise<void>;
  setSession: (session: AuthSession | null) => void;
  clearPasswordRecovery: () => void;
  requestPasswordReset: (email: string) => Promise<{ error?: string }>;
  updatePasswordWithRecovery: (password: string) => Promise<{ error?: string }>;

  // Platform user management
  listUsers: () => AuthUser[];
  inviteUser: (
    inputOrEmail: string | { email: string; role?: AuthUser['role']; authMode?: AuthUser['authMode']; username?: string },
    role?: AuthUser['role'],
  ) => Promise<InviteResult>;
  updateUser: (userId: string, updates: UserUpdateInput) => Promise<{ error?: string }>;
  deleteUser: (userId: string) => Promise<{ error?: string; removedEmail?: string }>;
  ensureProjectUser: (input: EnsureProjectUserInput) => void;

  // Legacy compat
  login: (user: AuthUser) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
  isAdmin: () => boolean;
}

const AUTH_USERS_KEY = 'legacy-mod-auth-users';
const AUTH_OTP_KEY = 'legacy-mod-auth-otp';

function readUsers(): LocalAuthUserRecord[] {
  if (typeof window === 'undefined') return [];

  try {
    const raw = window.localStorage.getItem(AUTH_USERS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as LocalAuthUserRecord[];
  } catch {
    return [];
  }
}

function writeUsers(users: LocalAuthUserRecord[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(users));
}

function readOtpChallenges(): OtpChallengeRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AUTH_OTP_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as OtpChallengeRecord[];
  } catch {
    return [];
  }
}

function writeOtpChallenges(challenges: OtpChallengeRecord[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(AUTH_OTP_KEY, JSON.stringify(challenges));
}

function toAuthUser(record: LocalAuthUserRecord): AuthUser {
  const { password: _password, ...user } = record;
  return user;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeRole(role: unknown): AuthUser['role'] {
  if (role === 'admin' || role === 'sme' || role === 'architect' || role === 'developer') return role;
  return 'developer';
}

function normalizeAuthMode(_mode: unknown, role: AuthUser['role']): AuthUser['authMode'] {
  if (role === 'admin') {
    return 'both';
  }
  return 'otp';
}

function looksLikeEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return /\S+@\S+\.\S+/.test(value.trim());
}

function normalizeUserRecord(raw: unknown): LocalAuthUserRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const rawEmail = source.email ?? source.user_id ?? '';
  if (!looksLikeEmail(rawEmail)) return null;

  const email = normalizeEmail(String(rawEmail));
  const role = normalizeRole(source.role ?? (Array.isArray(source.roles) ? source.roles[0] : undefined));
  const authMode = normalizeAuthMode(source.authMode ?? source.auth_mode, role);
  const username =
    (typeof source.username === 'string' && source.username.trim()) ||
    (typeof source.display_name === 'string' && source.display_name.trim()) ||
    email.split('@')[0] ||
    'User';

  return {
    id:
      (typeof source.id === 'string' && source.id.trim()) ||
      (typeof source.user_id === 'string' && source.user_id.trim()) ||
      crypto.randomUUID(),
    username,
    email,
    role,
    authMode,
    password:
      (typeof source.password === 'string' && source.password) ||
      (authMode === 'otp' ? generateTempPassword() : 'changeme123'),
    createdAt:
      (typeof source.createdAt === 'string' && source.createdAt) ||
      (typeof source.created_at === 'string' && source.created_at) ||
      new Date().toISOString(),
    avatarUrl: typeof source.avatarUrl === 'string' ? source.avatarUrl : undefined,
  };
}

function localRecordFromApiUser(apiUser: PlatformApiUser, existing?: LocalAuthUserRecord): LocalAuthUserRecord {
  return {
    id: apiUser.id,
    username: apiUser.username,
    email: normalizeEmail(apiUser.email),
    role: normalizeRole(apiUser.role),
    authMode: apiUser.authMode,
    password: existing?.password || (apiUser.role === 'admin' ? 'admin123' : generateTempPassword()),
    createdAt: apiUser.createdAt || existing?.createdAt || new Date().toISOString(),
    avatarUrl: existing?.avatarUrl,
  };
}

async function syncUsersFromPlatformApi(): Promise<LocalAuthUserRecord[]> {
  const localUsers = ensureSeedUsers();
  const byEmail = new Map(localUsers.map((user) => [user.email, user]));
  const remoteUsers = await platformListUsers();
  if (!remoteUsers.length) return localUsers;

  const merged = remoteUsers.map((remoteUser) => localRecordFromApiUser(remoteUser, byEmail.get(normalizeEmail(remoteUser.email))));
  writeUsers(merged);
  return merged;
}

function shouldFallbackToLocalAuth(error: unknown): boolean {
  if (!isPlatformApiError(error)) return true;
  if (typeof error.status !== 'number') return true;
  return error.status >= 500;
}

function ensureSeedUsers(): LocalAuthUserRecord[] {
  const existing = readUsers();
  const normalized = existing
    .map((entry) => normalizeUserRecord(entry))
    .filter((entry): entry is LocalAuthUserRecord => !!entry);

  if (!normalized.some((entry) => entry.role === 'admin')) {
    normalized.unshift({
      id: crypto.randomUUID(),
      username: 'Platform Admin',
      email: 'admin@legacymod.local',
      role: 'admin',
      authMode: 'both',
      password: 'admin123',
      createdAt: new Date().toISOString(),
    });
  }

  writeUsers(normalized);
  return normalized;
}

function generateTempPassword(): string {
  const token = Math.random().toString(36).slice(2, 10);
  return `Temp-${token}`;
}

function generateOtpCode(): string {
  return `${Math.floor(100000 + Math.random() * 900000)}`;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      session: null,
      usersCache: [],
      loading: true,
      initialized: false,
      isPasswordRecovery: false,
      recoveryEmail: null,

      clearPasswordRecovery: () =>
        set({
          isPasswordRecovery: false,
          recoveryEmail: null,
        }),

      initialize: async () => {
        if (get().initialized) {
          if (get().loading) set({ loading: false });
          return;
        }

        set({ initialized: true });

        try {
          let users = ensureSeedUsers();
          set({ usersCache: users.map(toAuthUser) });

          try {
            users = await syncUsersFromPlatformApi();
            set({ usersCache: users.map(toAuthUser) });
          } catch {
            // Platform API unavailable; continue with local users.
          }

          const current = get().user;
          if (current) {
            const fresh =
              users.find((user) => user.id === current.id) ||
              users.find((user) => normalizeEmail(user.email) === normalizeEmail(current.email));
            if (!fresh) {
              set({ user: null, session: null });
            } else {
              set({ user: toAuthUser(fresh) });
            }
          }
        } catch (err) {
          console.error('Auth initialization error:', err);
        } finally {
          set({ loading: false });
        }
      },

      signUp: async (email, password, displayName) => {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) return { error: 'Email is required.' };
        if (!password) return { error: 'Password is required.' };

        const users = ensureSeedUsers();
        const exists = users.some((user) => user.email === normalizedEmail);
        if (exists) return { error: 'Account already exists for this email.' };

        const created: LocalAuthUserRecord = {
          id: crypto.randomUUID(),
          username: displayName.trim() || normalizedEmail.split('@')[0] || 'User',
          email: normalizedEmail,
          role: 'developer',
          authMode: 'otp',
          password: generateTempPassword(),
          createdAt: new Date().toISOString(),
        };

        const nextUsers = [...users, created];
        writeUsers(nextUsers);
        set({ usersCache: nextUsers.map(toAuthUser) });
        return {};
      },

      signIn: async (email, password) => {
        set({ loading: true });

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !password) {
          set({ loading: false });
          return { error: 'Email and password are required.' };
        }

        try {
          const signedInUser = await platformSignInWithPassword(normalizedEmail, password);
          let users = ensureSeedUsers();
          const existing = users.find((candidate) => candidate.email === normalizedEmail);
          if (!existing) {
            const created = localRecordFromApiUser(signedInUser, {
              id: signedInUser.id,
              username: signedInUser.username,
              email: normalizedEmail,
              role: signedInUser.role,
              authMode: signedInUser.authMode,
              password,
              createdAt: signedInUser.createdAt,
            });
            users = [...users, created];
          } else {
            users = users.map((candidate) =>
              candidate.email === normalizedEmail
                ? {
                    ...candidate,
                    id: signedInUser.id,
                    username: signedInUser.username,
                    role: signedInUser.role,
                    authMode: signedInUser.authMode,
                  }
                : candidate,
            );
          }
          writeUsers(users);

          set({
            user: {
              id: signedInUser.id,
              username: signedInUser.username,
              email: signedInUser.email,
              role: signedInUser.role,
              authMode: signedInUser.authMode,
              createdAt: signedInUser.createdAt,
            },
            usersCache: users.map(toAuthUser),
            session: {
              userId: signedInUser.id,
              issuedAt: new Date().toISOString(),
            },
            loading: false,
            isPasswordRecovery: false,
            recoveryEmail: null,
          });
          return {};
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            set({ loading: false });
            return { error: getPlatformApiErrorMessage(error, 'Sign in failed.') };
          }
        }

        const users = ensureSeedUsers();
        const matched = users.find((candidate) => candidate.email === normalizedEmail);

        if (!matched) {
          set({ loading: false });
          return { error: 'Invalid email or password.' };
        }

        if (matched.authMode === 'otp') {
          set({ loading: false });
          return { error: 'This account uses OTP. Use "Sign in with OTP".' };
        }

        if (matched.password !== password) {
          set({ loading: false });
          return { error: 'Invalid email or password.' };
        }

        set({
          user: toAuthUser(matched),
          usersCache: users.map(toAuthUser),
          session: {
            userId: matched.id,
            issuedAt: new Date().toISOString(),
          },
          loading: false,
          isPasswordRecovery: false,
          recoveryEmail: null,
        });

        return {};
      },

      requestSignInOtp: async (email) => {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) return { error: 'Email is required.' };

        try {
          const response = await platformRequestOtp(normalizedEmail);
          return { debugCode: response.debugCode };
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            return { error: getPlatformApiErrorMessage(error, 'OTP request failed.') };
          }
        }

        const users = ensureSeedUsers();
        const matched = users.find((candidate) => candidate.email === normalizedEmail);
        if (!matched) return { error: 'No user found with that email.' };

        const mode = matched.authMode || 'both';
        if (mode === 'password') {
          return { error: 'This account is password-only. Use password sign in.' };
        }

        const code = generateOtpCode();
        const now = Date.now();
        const challenges = readOtpChallenges().filter(
          (challenge) => challenge.email !== normalizedEmail && new Date(challenge.expiresAt).getTime() > now,
        );
        challenges.push({
          email: normalizedEmail,
          code,
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
        });
        writeOtpChallenges(challenges);
        return { debugCode: code };
      },

      verifySignInOtp: async (email, otp) => {
        set({ loading: true });

        const normalizedEmail = normalizeEmail(email);
        const normalizedOtp = otp.trim();
        if (!normalizedEmail || !normalizedOtp) {
          set({ loading: false });
          return { error: 'Email and OTP are required.' };
        }

        try {
          const signedInUser = await platformVerifyOtp(normalizedEmail, normalizedOtp);
          let users = ensureSeedUsers();
          const existing = users.find((candidate) => candidate.email === normalizedEmail);
          if (!existing) {
            users = [...users, localRecordFromApiUser(signedInUser)];
          } else {
            users = users.map((candidate) =>
              candidate.email === normalizedEmail
                ? {
                    ...candidate,
                    id: signedInUser.id,
                    username: signedInUser.username,
                    role: signedInUser.role,
                    authMode: signedInUser.authMode,
                  }
                : candidate,
            );
          }
          writeUsers(users);

          set({
            user: {
              id: signedInUser.id,
              username: signedInUser.username,
              email: signedInUser.email,
              role: signedInUser.role,
              authMode: signedInUser.authMode,
              createdAt: signedInUser.createdAt,
            },
            usersCache: users.map(toAuthUser),
            session: {
              userId: signedInUser.id,
              issuedAt: new Date().toISOString(),
            },
            loading: false,
            isPasswordRecovery: false,
            recoveryEmail: null,
          });

          return {};
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            set({ loading: false });
            return { error: getPlatformApiErrorMessage(error, 'OTP verification failed.') };
          }
        }

        const users = ensureSeedUsers();
        const matchedUser = users.find((candidate) => candidate.email === normalizedEmail);
        if (!matchedUser) {
          set({ loading: false });
          return { error: 'No user found with that email.' };
        }

        const now = Date.now();
        const challenges = readOtpChallenges().filter(
          (challenge) => new Date(challenge.expiresAt).getTime() > now,
        );
        const challenge = challenges.find((entry) => entry.email === normalizedEmail);
        if (!challenge) {
          set({ loading: false });
          writeOtpChallenges(challenges);
          return { error: 'OTP expired or not found. Request a new OTP.' };
        }

        if (challenge.code !== normalizedOtp) {
          set({ loading: false });
          writeOtpChallenges(challenges);
          return { error: 'Invalid OTP code.' };
        }

        writeOtpChallenges(challenges.filter((entry) => entry.email !== normalizedEmail));

        set({
          user: toAuthUser(matchedUser),
          usersCache: users.map(toAuthUser),
          session: {
            userId: matchedUser.id,
            issuedAt: new Date().toISOString(),
          },
          loading: false,
          isPasswordRecovery: false,
          recoveryEmail: null,
        });

        return {};
      },

      signOut: async () => {
        set({
          user: null,
          session: null,
          isPasswordRecovery: false,
          recoveryEmail: null,
        });
      },

      setSession: (session) => set({ session }),

      requestPasswordReset: async (email) => {
        const normalizedEmail = normalizeEmail(email);
        const users = ensureSeedUsers();
        const matched = users.find((user) => user.email === normalizedEmail);
        if (!matched) return { error: 'No user found with that email.' };
        if ((matched.authMode || normalizeAuthMode(undefined, matched.role)) === 'otp') {
          return { error: 'This account uses OTP sign-in only.' };
        }

        set({
          isPasswordRecovery: true,
          recoveryEmail: normalizedEmail,
        });
        return {};
      },

      updatePasswordWithRecovery: async (password) => {
        const recoveryEmail = get().recoveryEmail;
        if (!recoveryEmail) return { error: 'No password recovery session found.' };
        if (password.length < 6) return { error: 'Password must be at least 6 characters.' };

        const users = ensureSeedUsers();
        const matched = users.find((candidate) => candidate.email === recoveryEmail);
        if (!matched) return { error: 'No user found for recovery email.' };
        if ((matched.authMode || normalizeAuthMode(undefined, matched.role)) === 'otp') {
          return { error: 'This account uses OTP sign-in only.' };
        }
        const next = users.map((candidate) =>
          candidate.email === recoveryEmail
            ? { ...candidate, password }
            : candidate,
        );
        writeUsers(next);

        set({
          usersCache: next.map(toAuthUser),
          isPasswordRecovery: false,
          recoveryEmail: null,
          user: null,
          session: null,
        });
        return {};
      },

      listUsers: () => {
        const cached = get().usersCache;
        if (cached.length > 0) return cached;
        const users = ensureSeedUsers().map(toAuthUser);
        set({ usersCache: users });
        return users;
      },

      inviteUser: async (inputOrEmail, role = 'developer') => {
        const payload =
          typeof inputOrEmail === 'string'
            ? { email: inputOrEmail, role }
            : inputOrEmail;
        const normalizedEmail = normalizeEmail(payload.email);
        if (!normalizedEmail) return { error: 'Email is required.' };

        try {
          const response = await platformInviteUser({
            email: normalizedEmail,
            username: payload.username?.trim() || undefined,
            role: normalizeRole(payload.role ?? role),
          });
          const users = ensureSeedUsers();
          const nextUsers = [
            ...users.filter((user) => user.email !== normalizedEmail),
            localRecordFromApiUser(response.user, users.find((user) => user.email === normalizedEmail)),
          ];
          writeUsers(nextUsers);
          set({ usersCache: nextUsers.map(toAuthUser) });
          return { tempPassword: response.tempPassword };
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            return { error: getPlatformApiErrorMessage(error, 'Invite failed.') };
          }
        }

        const users = ensureSeedUsers();
        const exists = users.some((user) => user.email === normalizedEmail);
        if (exists) return { error: 'User already exists.' };

        const tempPassword = generateTempPassword();
        const resolvedRole = normalizeRole(payload.role ?? role);
        const resolvedAuthMode = normalizeAuthMode(payload.authMode, resolvedRole);
        const created: LocalAuthUserRecord = {
          id: crypto.randomUUID(),
          username: payload.username?.trim() || normalizedEmail.split('@')[0] || 'Invited User',
          email: normalizedEmail,
          role: resolvedRole,
          authMode: resolvedAuthMode,
          password: tempPassword,
          createdAt: new Date().toISOString(),
        };

        const nextUsers = [...users, created];
        writeUsers(nextUsers);
        set({ usersCache: nextUsers.map(toAuthUser) });
        return { tempPassword };
      },

      updateUser: async (userId, updates) => {
        const users = ensureSeedUsers();
        const existing = users.find((entry) => entry.id === userId);
        if (!existing) return { error: 'User not found.' };
        if (existing.role === 'admin' && updates.role && updates.role !== 'admin') {
          const adminCount = users.filter((entry) => entry.role === 'admin').length;
          if (adminCount <= 1) return { error: 'At least one admin account is required.' };
        }

        try {
          const response = await platformUpdateUser(userId, {
            username: updates.username?.trim() || undefined,
            role: updates.role ? normalizeRole(updates.role) : undefined,
          });
          const nextUsers = users.map((entry) =>
            entry.id === userId ? localRecordFromApiUser(response.user, entry) : entry,
          );
          writeUsers(nextUsers);
          const current = get().user;
          if (current?.id === userId) {
            const refreshed = nextUsers.find((entry) => entry.id === userId);
            if (refreshed) {
              set({ user: toAuthUser(refreshed), usersCache: nextUsers.map(toAuthUser) });
            } else {
              set({ usersCache: nextUsers.map(toAuthUser) });
            }
          } else {
            set({ usersCache: nextUsers.map(toAuthUser) });
          }
          return {};
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            return { error: getPlatformApiErrorMessage(error, 'Failed to update user.') };
          }
        }

        const nextUsers = users.map((entry) => {
          if (entry.id !== userId) return entry;
          const nextRole = updates.role ? normalizeRole(updates.role) : entry.role;
          const nextAuthMode = updates.authMode ? normalizeAuthMode(updates.authMode, nextRole) : normalizeAuthMode(entry.authMode, nextRole);
          return {
            ...entry,
            username: updates.username?.trim() || entry.username,
            role: nextRole,
            authMode: nextAuthMode,
          };
        });
        writeUsers(nextUsers);

        const current = get().user;
        if (current?.id === userId) {
          const refreshed = nextUsers.find((entry) => entry.id === userId);
          if (refreshed) {
            set({ user: toAuthUser(refreshed), usersCache: nextUsers.map(toAuthUser) });
          } else {
            set({ usersCache: nextUsers.map(toAuthUser) });
          }
        } else {
          set({ usersCache: nextUsers.map(toAuthUser) });
        }
        return {};
      },

      deleteUser: async (userId) => {
        const users = ensureSeedUsers();
        const target = users.find((entry) => entry.id === userId);
        if (!target) return { error: 'User not found.' };
        if (target.role === 'admin') {
          const adminCount = users.filter((entry) => entry.role === 'admin').length;
          if (adminCount <= 1) return { error: 'At least one admin account is required.' };
        }

        try {
          const response = await platformDeleteUser(userId);
          const removedEmail = normalizeEmail(response.removedEmail || target.email);
          const remaining = users.filter((entry) => normalizeEmail(entry.email) !== removedEmail);
          writeUsers(remaining);
          const remainingOtps = readOtpChallenges().filter(
            (challenge) => challenge.email !== removedEmail,
          );
          writeOtpChallenges(remainingOtps);
          const current = get().user;
          if (current?.id === userId || normalizeEmail(current?.email || '') === removedEmail) {
            set({
              usersCache: remaining.map(toAuthUser),
              user: null,
              session: null,
              isPasswordRecovery: false,
              recoveryEmail: null,
            });
          } else {
            set({ usersCache: remaining.map(toAuthUser) });
          }
          return { removedEmail };
        } catch (error) {
          if (!shouldFallbackToLocalAuth(error)) {
            return { error: getPlatformApiErrorMessage(error, 'Delete user failed.') };
          }
        }

        const remaining = users.filter((entry) => entry.id !== userId);
        writeUsers(remaining);
        const remainingOtps = readOtpChallenges().filter(
          (challenge) => challenge.email !== target.email,
        );
        writeOtpChallenges(remainingOtps);

        const current = get().user;
        if (current?.id === userId) {
          set({
            usersCache: remaining.map(toAuthUser),
            user: null,
            session: null,
            isPasswordRecovery: false,
            recoveryEmail: null,
          });
        } else {
          set({ usersCache: remaining.map(toAuthUser) });
        }
        return { removedEmail: target.email };
      },

      ensureProjectUser: (input) => {
        const normalizedEmail = normalizeEmail(input.email);
        if (!normalizedEmail) return;
        const normalizedRole = normalizeRole(input.role);
        const users = ensureSeedUsers();
        const existing = users.find((entry) => entry.email === normalizedEmail);
        if (!existing) {
          const created: LocalAuthUserRecord = {
            id: crypto.randomUUID(),
            username: input.name.trim() || normalizedEmail.split('@')[0] || 'User',
            email: normalizedEmail,
            role: normalizedRole,
            authMode: normalizeAuthMode(undefined, normalizedRole),
            password: generateTempPassword(),
            createdAt: new Date().toISOString(),
          };
          const nextUsers = [...users, created];
          writeUsers(nextUsers);
          set({ usersCache: nextUsers.map(toAuthUser) });
          return;
        }

        if (existing.role === 'admin') return;

        const nextUsers = users.map((entry) =>
          entry.id === existing.id
            ? {
                ...entry,
                username: input.name.trim() || entry.username,
                role: normalizedRole,
                authMode: normalizeAuthMode(entry.authMode, normalizedRole),
              }
            : entry,
        );
        writeUsers(nextUsers);
        set({ usersCache: nextUsers.map(toAuthUser) });
      },

      // Legacy compat
      login: (user) =>
        set({
          user,
          session: {
            userId: user.id,
            issuedAt: new Date().toISOString(),
          },
        }),
      logout: () => {
        get().signOut();
      },
      isAuthenticated: () => !!get().user,
      isAdmin: () => get().user?.role === 'admin',
    }),
    {
      name: 'legacy-mod-auth',
      partialize: (state) => ({
        user: state.user,
        session: state.session,
        isPasswordRecovery: state.isPasswordRecovery,
        recoveryEmail: state.recoveryEmail,
      }),
    },
  ),
);
