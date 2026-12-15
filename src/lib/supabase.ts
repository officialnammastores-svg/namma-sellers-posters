import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const supabaseUrl = env?.VITE_SUPABASE_URL?.trim() || '';
const supabasePublishableKey = env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || '';

export const supabaseBrowserUrl = supabaseUrl;
export const isSupabaseBrowserConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabaseClient: SupabaseClient | null = isSupabaseBrowserConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;
