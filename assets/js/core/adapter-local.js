// Local mode: IndexedDB in this browser only. Used when no Supabase project is
// configured (trying the app, offline demos, automated tests). It is clearly
// labelled in the UI, provides no access control, and data is lost if the
// browser's site data is cleared — export a backup or connect Supabase.
import { TABLE_ORDER } from './schema.js';
import { ConflictError } from './errors.js';

const DB_NAME = 'hcsl-local';
const STORES = [...TABLE_ORDER, 'experiment_revisions'];

function req(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

// monotonic timestamps so optimistic-concurrency checks never collide
let lastTs = 0;
function stamp() {
  let t = Date.now();
  if (t <= lastTs) t = lastTs + 1;
  lastTs = t;
  return new Date(t).toISOString();
}

const LINKED = { industries: 'industry', projects: 'project', experiments: 'experiment', creatives: 'creative', research: 'research', insights: 'insight' };

export function createLocalAdapter() {
  const dbp = openDb();
  const urls = new Map();
  const tx = async (stores, mode = 'readonly') => (await dbp).transaction(stores, mode);

  const api = {
    mode: 'local',
    async session() { return { user: { id: 'local', email: 'Local workspace' } }; },
    async role() { return 'owner'; },
    async signOut() {},
    onAuthChange() { return { data: { subscription: { unsubscribe() {} } } }; },

    async selectAll(table, { eq, order = 'created_at', ascending = true } = {}) {
      const t = await tx([table]);
      let rows = await req(t.objectStore(table).getAll());
      if (eq) rows = rows.filter((r) => Object.entries(eq).every(([k, v]) => r[k] === v));
      rows.sort((a, b) => String(a[order] ?? '').localeCompare(String(b[order] ?? '')) * (ascending ? 1 : -1));
      return rows;
    },
    async get(table, id) {
      const t = await tx([table]);
      return req(t.objectStore(table).get(id));
    },
    async insert(table, row) {
      const ts = stamp();
      const r = { created_at: ts, updated_at: ts, ...row, id: row.id || crypto.randomUUID() };
      const t = await tx([table], 'readwrite');
      const existing = await req(t.objectStore(table).get(r.id));
      if (existing) throw new Error(`duplicate key: ${table} ${r.id}`);
      await req(t.objectStore(table).add(r));
      return r;
    },
    async update(table, id, patch, expectUpdatedAt) {
      const cur = await this.get(table, id);
      if (!cur) throw new Error('Record not found');
      if (expectUpdatedAt && cur.updated_at !== expectUpdatedAt) throw new ConflictError();
      // mirror the database trigger: keep the previous experiment version (max one per 10 minutes)
      if (table === 'experiments') {
        const revs = await this.revisions(id);
        if (!revs.length || Date.now() - new Date(revs[0].created_at).getTime() > 600000) {
          const t0 = await tx(['experiment_revisions'], 'readwrite');
          await req(t0.objectStore('experiment_revisions').add({ id: crypto.randomUUID(), experiment_id: id, snapshot: cur, created_at: stamp() }));
        }
      }
      const next = { ...cur, ...patch, id, created_at: cur.created_at, updated_at: stamp() };
      const t = await tx([table], 'readwrite');
      await req(t.objectStore(table).put(next));
      return next;
    },
    async upsert(table, row) {
      const cur = row.id ? await this.get(table, row.id) : null;
      return cur ? this.update(table, row.id, row) : this.insert(table, row);
    },
    async remove(table, id) {
      const t = await tx([table], 'readwrite');
      await req(t.objectStore(table).delete(id));
      if (LINKED[table]) {
        const type = LINKED[table];
        const links = await this.selectAll('record_links');
        const t2 = await tx(['record_links'], 'readwrite');
        for (const l of links) if ((l.a_type === type && l.a_id === id) || (l.b_type === type && l.b_id === id)) t2.objectStore('record_links').delete(l.id);
      }
      if (table === 'experiments') {
        const revs = await this.revisions(id);
        const t3 = await tx(['experiment_revisions'], 'readwrite');
        for (const r of revs) t3.objectStore('experiment_revisions').delete(r.id);
      }
    },
    async removeWhere(table, col, val) {
      const rows = await this.selectAll(table, { eq: { [col]: val } });
      for (const r of rows) await this.remove(table, r.id);
    },
    async revisions(experimentId) {
      const rows = await this.selectAll('experiment_revisions', { eq: { experiment_id: experimentId }, order: 'created_at', ascending: false });
      return rows;
    },

    async upload(bucket, path, blob, contentType) {
      const key = `${bucket}/${path}`;
      const t = await tx(['files'], 'readwrite');
      const existing = await req(t.objectStore('files').get(key));
      if (existing) throw new Error('The resource already exists');
      const b = blob instanceof Blob ? blob : new Blob([blob], { type: contentType });
      await req(t.objectStore('files').put({ key, blob: b, type: contentType || b.type }));
    },
    async download(bucket, path) {
      const t = await tx(['files']);
      const r = await req(t.objectStore('files').get(`${bucket}/${path}`));
      if (!r) throw new Error('Object not found');
      return r.blob;
    },
    async removeFiles(bucket, paths) {
      const t = await tx(['files'], 'readwrite');
      for (const p of paths) {
        t.objectStore('files').delete(`${bucket}/${p}`);
        const k = `${bucket}/${p}`;
        if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); }
      }
    },
    async signedUrls(bucket, paths) {
      const out = {};
      for (const p of paths) {
        const k = `${bucket}/${p}`;
        if (!urls.has(k)) {
          try { urls.set(k, URL.createObjectURL(await this.download(bucket, p))); } catch { continue; }
        }
        out[p] = urls.get(k);
      }
      return out;
    },
    async wipe() {
      const db = await dbp;
      const t = db.transaction([...STORES, 'files'], 'readwrite');
      for (const s of [...STORES, 'files']) t.objectStore(s).clear();
      await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
    },
  };
  return api;
}
