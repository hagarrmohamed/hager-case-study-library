// Supabase backend. Every query runs with the signed-in user's JWT, so Row
// Level Security in the database decides what is returned — not this file.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { ConflictError } from './errors.js';

const PAGE = 1000;

function check({ data, error }) {
  if (error) throw new Error(error.message || String(error));
  return data;
}

export function createSupabaseAdapter(cfg) {
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const urlCache = new Map();

  return {
    mode: 'supabase',
    client: sb,

    // ------------------------------------------------------------ auth ----
    async session() {
      const { data } = await sb.auth.getSession();
      return data.session ? { user: { id: data.session.user.id, email: data.session.user.email } } : null;
    },
    async signIn(email, password) {
      check(await sb.auth.signInWithPassword({ email, password }));
    },
    async sendMagicLink(email, redirectTo) {
      // shouldCreateUser:false — never creates accounts; only invited users can sign in
      check(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } }));
    },
    async sendPasswordReset(email, redirectTo) {
      check(await sb.auth.resetPasswordForEmail(email, { redirectTo }));
    },
    async updatePassword(password) {
      check(await sb.auth.updateUser({ password }));
    },
    async signOut() { await sb.auth.signOut(); urlCache.clear(); },
    onAuthChange(cb) { return sb.auth.onAuthStateChange((evt, s) => cb(evt, s)); },
    async role() {
      const s = await this.session();
      if (!s) return 'anon';
      const { data, error } = await sb.from('workspace_owner').select('user_id').eq('user_id', s.user.id).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? 'owner' : 'client';
    },

    // ------------------------------------------------------------ rows ----
    async selectAll(table, { eq, order = 'created_at', ascending = true, columns = '*' } = {}) {
      const all = [];
      for (let from = 0; ; from += PAGE) {
        let q = sb.from(table).select(columns).order(order, { ascending }).range(from, from + PAGE - 1);
        if (eq) for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
        const rows = check(await q);
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      return all;
    },
    async insert(table, row) {
      return check(await sb.from(table).insert(row).select().single());
    },
    async update(table, id, patch, expectUpdatedAt) {
      let q = sb.from(table).update(patch).eq('id', id);
      if (expectUpdatedAt) q = q.eq('updated_at', expectUpdatedAt);
      const rows = check(await q.select());
      if (!rows.length) {
        if (expectUpdatedAt) throw new ConflictError();
        throw new Error('Record not found or not permitted');
      }
      return rows[0];
    },
    async upsert(table, row) {
      return check(await sb.from(table).upsert(row).select().single());
    },
    async remove(table, id) {
      check(await sb.from(table).delete().eq('id', id));
    },
    async removeWhere(table, col, val) {
      check(await sb.from(table).delete().eq(col, val));
    },
    async revisions(experimentId) {
      return check(await sb.from('experiment_revisions').select('*').eq('experiment_id', experimentId)
        .order('created_at', { ascending: false }).limit(200));
    },

    // --------------------------------------------------------- storage ----
    async upload(bucket, path, blob, contentType) {
      check(await sb.storage.from(bucket).upload(path, blob, { contentType: contentType || blob.type || 'application/octet-stream', upsert: false }));
    },
    async download(bucket, path) {
      return check(await sb.storage.from(bucket).download(path));
    },
    async removeFiles(bucket, paths) {
      if (!paths.length) return;
      check(await sb.storage.from(bucket).remove(paths));
      paths.forEach((p) => urlCache.delete(`${bucket}/${p}`));
    },
    /** short-lived signed URLs; storage policies decide who may get one */
    async signedUrls(bucket, paths) {
      const out = {};
      const need = [];
      const now = Date.now();
      for (const p of paths) {
        const c = urlCache.get(`${bucket}/${p}`);
        if (c && c.exp > now + 60000) out[p] = c.url; else need.push(p);
      }
      for (let i = 0; i < need.length; i += 100) {
        const batch = need.slice(i, i + 100);
        const { data, error } = await sb.storage.from(bucket).createSignedUrls(batch, 3600);
        if (error) throw new Error(error.message);
        for (const r of data || []) {
          if (r.signedUrl) { out[r.path] = r.signedUrl; urlCache.set(`${bucket}/${r.path}`, { url: r.signedUrl, exp: now + 3600000 }); }
        }
      }
      return out;
    },
  };
}
