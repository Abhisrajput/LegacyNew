import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { supabase } from '@/integrations/supabase/client';
import type { User, Session } from '@supabase/supabase-js';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: 'admin' | 'sme' | 'developer' | 'architect';
  avatarUrl?: string;
}

interface AuthStore {
  user: AuthUser | null;
  session: Session | null;
  loading: boolean;
  initialized: boolean;
  isPasswordRecovery: boolean;

  // Actions
  initialize: () => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ error?: string }>;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  setSession: (session: Session | null) => void;
  clearPasswordRecovery: () => void;

  // Legacy compat
  login: (user: AuthUser) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
  isAdmin: () => boolean;
}

async function fetchUserProfile(userId: string): Promise<AuthUser | null> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', userId)
    .single();

  const { data: roles } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId);

  if (!profile) return null;

  const role = roles?.[0]?.role as AuthUser['role'] || 'developer';

  return {
    id: userId,
    username: profile.display_name || profile.user_id,
    email: '', // will be set from session
    role,
    avatarUrl: profile.avatar_url || undefined,
  };
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      session: null,
      loading: true,
      initialized: false,
      isPasswordRecovery: false,

      clearPasswordRecovery: () => set({ isPasswordRecovery: false }),

      initialize: async () => {
        if (get().initialized) return;
        set({ initialized: true });

        // Listener for ONGOING auth changes (does NOT control loading)
        supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') {
            set({ isPasswordRecovery: true, session, loading: false });
            return;
          }

          set({ session });

          if (session?.user) {
            // Use setTimeout to avoid deadlock with Supabase internals
            setTimeout(async () => {
              const profile = await fetchUserProfile(session.user.id);
              if (profile) {
                profile.email = session.user.email || '';
                set({ user: profile, session });
              }
            }, 0);
          } else {
            set({ user: null, session: null });
          }
        });

        // INITIAL load (controls loading state)
        try {
          const { data: { session } } = await supabase.auth.getSession();

          if (session?.user) {
            const profile = await fetchUserProfile(session.user.id);
            if (profile) {
              profile.email = session.user.email || '';
              set({ user: profile, session });
            } else {
              set({ user: null, session });
            }
          } else {
            set({ user: null, session: null });
          }
        } catch (err) {
          console.error('Auth initialization error:', err);
        } finally {
          set({ loading: false });
        }
      },

      signUp: async (email, password, displayName) => {
        set({ loading: true });
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: displayName },
          },
        });
        if (error) {
          set({ loading: false });
          return { error: error.message };
        }
        set({ loading: false });
        return {};
      },

      signIn: async (email, password) => {
        set({ loading: true });
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          set({ loading: false });
          return { error: error.message };
        }
        // Auth state change listener will handle the rest
        return {};
      },

      signOut: async () => {
        await supabase.auth.signOut();
        set({ user: null, session: null });
      },

      setSession: (session) => set({ session }),

      // Legacy compat
      login: (user) => set({ user }),
      logout: () => {
        get().signOut();
      },
      isAuthenticated: () => !!get().user,
      isAdmin: () => get().user?.role === 'admin',
    }),
    { 
      name: 'legacy-mod-auth',
      partialize: (state) => ({ user: state.user }),
    }
  )
);
