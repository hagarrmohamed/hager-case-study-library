// Chooses the backend. assets/js/config.js (generated at deploy time from
// repository variables, or locally from .env) sets window.HCSL_CONFIG.
// Only the Supabase URL and the public "anon" key belong there — both are
// designed to be public; Row Level Security is what protects the data.

export function getConfig() {
  const c = window.HCSL_CONFIG || {};
  return c.supabaseUrl && c.supabaseAnonKey ? c : null;
}

export async function createAdapter() {
  const cfg = getConfig();
  if (cfg) {
    const m = await import('./adapter-supabase.js');
    return m.createSupabaseAdapter(cfg);
  }
  const m = await import('./adapter-local.js');
  return m.createLocalAdapter();
}

export const SITE_NAME = 'Hager Case Study Library';
