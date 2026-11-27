// In-memory cache of the owner's workspace + every write operation.
// All writes go through the adapter, so the backend (RLS) has the last word.
import { TABLES, flatten, unflatten } from './schema.js';
import { uid, safeFileName, clone } from './util.js';

export const BUCKET_PRIVATE = 'private-files';
export const BUCKET_PUBLISHED = 'published-media';

const WORKSPACE_TABLES = ['industries', 'projects', 'experiments', 'change_log', 'creatives', 'research', 'insights',
  'attachments', 'record_links', 'settings', 'case_study_versions', 'published_case_studies', 'client_shares', 'client_share_items'];

// which attachment column points at each owner type
export const OWNER_COL = {
  industries: 'industry_id', projects: 'project_id', experiments: 'experiment_id', creatives: 'creative_id',
  research: 'research_id', insights: 'insight_id', change_log: 'change_log_id',
};
// record_links type names
export const LINK_TYPE = { industries: 'industry', projects: 'project', experiments: 'experiment', creatives: 'creative', research: 'research', insights: 'insight' };
export const TYPE_TABLE = Object.fromEntries(Object.entries(LINK_TYPE).map(([t, n]) => [n, t]));

export class Store {
  constructor(adapter) {
    this.a = adapter;
    this.data = {};
    this.listeners = new Set();
    for (const t of WORKSPACE_TABLES) this.data[t] = new Map();
  }

  async loadAll() {
    const res = await Promise.all(WORKSPACE_TABLES.map((t) => this.a.selectAll(t)));
    WORKSPACE_TABLES.forEach((t, i) => { this.data[t] = new Map(res[i].map((r) => [r.id, flatten(t, r)])); });
    this.emit('*');
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(t) { for (const fn of this.listeners) { try { fn(t); } catch (e) { console.error(e); } } }

  all(t) { return [...this.data[t].values()]; }
  get(t, id) { return id ? this.data[t].get(id) || null : null; }
  title(t, id) {
    const r = this.get(t, id);
    return r ? r[TABLES[t].title] || `Untitled ${TABLES[t].label.toLowerCase()}` : '';
  }

  /** insert or update; updates are guarded against overwriting a newer version */
  async save(t, rec, { force = false } = {}) {
    const row = unflatten(t, rec);
    let saved;
    const cur = rec.id ? this.data[t].get(rec.id) : null;
    if (cur) {
      const { id, ...patch } = row;
      saved = await this.a.update(t, rec.id, patch, force ? null : cur.updated_at);
    } else {
      saved = await this.a.insert(t, row);
    }
    const flat = flatten(t, saved);
    this.data[t].set(flat.id, flat);
    this.emit(t);
    return flat;
  }

  async patch(t, id, partial) {
    const cur = this.get(t, id);
    if (!cur) throw new Error('Record not found');
    return this.save(t, { ...cur, ...partial });
  }

  /** re-read one table from the backend (used after a conflict) */
  async reload(t) {
    const rows = await this.a.selectAll(t);
    this.data[t] = new Map(rows.map((r) => [r.id, flatten(t, r)]));
    this.emit(t);
  }

  async rawRemove(t, id) {
    await this.a.remove(t, id);
    this.data[t].delete(id);
    if (LINK_TYPE[t]) {
      for (const l of this.all('record_links')) {
        if ((l.a_type === LINK_TYPE[t] && l.a_id === id) || (l.b_type === LINK_TYPE[t] && l.b_id === id)) this.data.record_links.delete(l.id);
      }
    }
    this.emit(t);
  }

  // ------------------------------------------------------------- settings --
  setting(key, fallback) {
    const r = this.get('settings', key);
    return r && r.value !== undefined ? r.value : fallback;
  }
  async setSetting(key, value) {
    return this.save('settings', { ...(this.get('settings', key) || {}), id: key, value });
  }

  // ---------------------------------------------------------------- links --
  links(table, id) {
    const type = LINK_TYPE[table];
    const out = [];
    for (const l of this.all('record_links')) {
      if (l.a_type === type && l.a_id === id) out.push({ table: TYPE_TABLE[l.b_type], id: l.b_id, linkId: l.id });
      else if (l.b_type === type && l.b_id === id) out.push({ table: TYPE_TABLE[l.a_type], id: l.a_id, linkId: l.id });
    }
    return out.filter((x) => x.table && this.get(x.table, x.id));
  }
  linked(table, id, otherTable) {
    return this.links(table, id).filter((x) => x.table === otherTable).map((x) => this.get(otherTable, x.id));
  }
  async link(aTable, aId, bTable, bId) {
    if (aTable === bTable && aId === bId) return;
    if (this.links(aTable, aId).some((x) => x.table === bTable && x.id === bId)) return;
    await this.save('record_links', { a_type: LINK_TYPE[aTable], a_id: aId, b_type: LINK_TYPE[bTable], b_id: bId });
  }
  async unlink(aTable, aId, bTable, bId) {
    const l = this.links(aTable, aId).find((x) => x.table === bTable && x.id === bId);
    if (l) await this.rawRemove('record_links', l.linkId);
  }
  /** make the links of one type match exactly the given id list */
  async setLinks(aTable, aId, bTable, ids) {
    const cur = this.links(aTable, aId).filter((x) => x.table === bTable).map((x) => x.id);
    for (const id of ids) if (!cur.includes(id)) await this.link(aTable, aId, bTable, id);
    for (const id of cur) if (!ids.includes(id)) await this.unlink(aTable, aId, bTable, id);
  }

  // ---------------------------------------------------------- attachments --
  attachments(table, id, section) {
    const col = OWNER_COL[table];
    return this.all('attachments')
      .filter((a) => a[col] === id && (section === undefined || a.section === section))
      .sort((x, y) => (x.order ?? 0) - (y.order ?? 0) || String(x.created_at).localeCompare(String(y.created_at)));
  }

  async uploadFile(file, meta) {
    const ownerTable = Object.keys(OWNER_COL).find((t) => meta[OWNER_COL[t]] && t !== 'change_log') || 'misc';
    const ownerId = meta[OWNER_COL[ownerTable]] || 'misc';
    const path = `${ownerTable}/${ownerId}/${uid()}-${safeFileName(file.name)}`;
    await this.a.upload(BUCKET_PRIVATE, path, file, file.type);
    try {
      return await this.save('attachments', {
        kind: 'file', storage_path: path, file_name: file.name || 'file', mime_type: file.type || 'application/octet-stream',
        size_bytes: file.size ?? null, ...meta,
      });
    } catch (e) {
      await this.a.removeFiles(BUCKET_PRIVATE, [path]).catch(() => {});
      throw e;
    }
  }

  async addLink(url, meta) {
    return this.save('attachments', { kind: 'link', url, file_name: meta.title || url, section: 'reference', ...meta });
  }

  async replaceFile(att, file) {
    const dir = att.storage_path ? att.storage_path.split('/').slice(0, 2).join('/') : 'misc/misc';
    const path = `${dir}/${uid()}-${safeFileName(file.name)}`;
    await this.a.upload(BUCKET_PRIVATE, path, file, file.type);
    const old = att.storage_path;
    const saved = await this.save('attachments', {
      ...att, storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size,
      replaced: [...(att.replaced || []), { file_name: att.file_name, at: new Date().toISOString() }],
    });
    if (old) await this.a.removeFiles(BUCKET_PRIVATE, [old]).catch(() => {});
    return saved;
  }

  async deleteAttachment(att) {
    if (att.storage_path) await this.a.removeFiles(BUCKET_PRIVATE, [att.storage_path]).catch((e) => console.warn(e));
    await this.rawRemove('attachments', att.id);
  }

  async fileUrls(atts) {
    const paths = atts.filter((a) => a && a.storage_path).map((a) => a.storage_path);
    if (!paths.length) return {};
    const byPath = await this.a.signedUrls(BUCKET_PRIVATE, paths);
    const out = {};
    for (const a of atts) if (a && byPath[a.storage_path]) out[a.id] = byPath[a.storage_path];
    return out;
  }

  // ------------------------------------------------------------ deletion --
  /** what would be removed — shown in confirmation dialogs */
  impact(table, id) {
    const exps = table === 'industries' ? this.all('experiments').filter((e) => e.industry_id === id)
      : table === 'experiments' ? [this.get('experiments', id)] : [];
    const expIds = new Set(exps.map((e) => e.id));
    const projects = table === 'industries' ? this.all('projects').filter((p) => p.industry_id === id) : [];
    const projIds = new Set(projects.map((p) => p.id));
    const files = this.all('attachments').filter((a) =>
      expIds.has(a.experiment_id) || projIds.has(a.project_id) || a[OWNER_COL[table]] === id);
    const versions = this.all('case_study_versions').filter((v) => expIds.has(v.experiment_id) || (table === 'insights' && v.insight_id === id));
    return {
      experiments: exps.length, projects: projects.length, files: files.length,
      changes: this.all('change_log').filter((c) => expIds.has(c.experiment_id)).length,
      versions: versions.length, published: versions.filter((v) => this.get('published_case_studies', v.id)).length,
      unlinkedExperiments: table === 'projects' ? this.all('experiments').filter((e) => e.project_id === id).length : 0,
      unlinked: table === 'industries'
        ? ['creatives', 'research', 'insights'].reduce((n, t) => n + this.all(t).filter((r) => r.industry_id === id).length, 0) : 0,
    };
  }

  async deleteVersion(versionId) {
    if (this.get('published_case_studies', versionId)) await this.unpublish(versionId);
    for (const i of this.all('client_share_items').filter((x) => x.version_id === versionId)) await this.rawRemove('client_share_items', i.id);
    await this.rawRemove('case_study_versions', versionId);
  }

  async deleteRecord(table, id) {
    if (table === 'experiments') {
      for (const v of this.all('case_study_versions').filter((x) => x.experiment_id === id)) await this.deleteVersion(v.id);
      for (const a of this.attachments('experiments', id)) await this.deleteAttachment(a);
      for (const c of this.all('change_log').filter((x) => x.experiment_id === id)) await this.rawRemove('change_log', c.id);
    } else if (table === 'projects') {
      for (const e of this.all('experiments').filter((x) => x.project_id === id)) await this.patch('experiments', e.id, { project_id: null });
      for (const t of ['creatives', 'research']) for (const r of this.all(t).filter((x) => x.project_id === id)) await this.patch(t, r.id, { project_id: null });
      for (const a of this.attachments('projects', id)) await this.deleteAttachment(a);
    } else if (table === 'industries') {
      for (const e of this.all('experiments').filter((x) => x.industry_id === id)) await this.deleteRecord('experiments', e.id);
      for (const p of this.all('projects').filter((x) => x.industry_id === id)) await this.deleteRecord('projects', p.id);
      for (const t of ['creatives', 'research', 'insights']) for (const r of this.all(t).filter((x) => x.industry_id === id)) await this.patch(t, r.id, { industry_id: null });
      for (const a of this.attachments('industries', id)) await this.deleteAttachment(a);
    } else if (table === 'insights') {
      for (const v of this.all('case_study_versions').filter((x) => x.insight_id === id)) await this.deleteVersion(v.id);
      for (const a of this.attachments(table, id)) await this.deleteAttachment(a);
    } else if (table === 'change_log') {
      // keep the screenshots: they stay on the experiment, just no longer tied to this entry
      for (const a of this.attachments('change_log', id)) await this.patch('attachments', a.id, { change_log_id: null });
    } else if (table === 'client_shares') {
      for (const i of this.all('client_share_items').filter((x) => x.share_id === id)) await this.rawRemove('client_share_items', i.id);
    } else if (OWNER_COL[table]) {
      for (const a of this.attachments(table, id)) await this.deleteAttachment(a);
    }
    await this.rawRemove(table, id);
  }

  // ---------------------------------------------------------- duplication --
  async duplicate(table, id) {
    const src = clone(this.get(table, id));
    const t = TABLES[table].title;
    delete src.id; delete src.created_at; delete src.updated_at;
    src[t] = `Copy of ${src[t] || 'untitled'}`;
    if (table === 'experiments') {
      Object.assign(src, { status: 'draft', visibility: 'private', conclusion: null, duplicated_from: id });
    }
    if ('archived' in src) src.archived = false;
    return this.save(table, src);
  }

  // ----------------------------------------------------------- publishing --
  /** copy approved images into the published bucket and write the snapshot row */
  async publish(versionId, snapshot) {
    const old = this.get('published_case_studies', versionId);
    const copied = [];
    try {
      const media = [];
      for (const m of snapshot.media) {
        const att = this.get('attachments', m.attachment_id);
        if (!att || !att.storage_path) continue;
        const blob = await this.a.download(BUCKET_PRIVATE, att.storage_path);
        const ext = (att.file_name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
        const path = `${versionId}/${uid()}.${ext}`;
        await this.a.upload(BUCKET_PUBLISHED, path, blob, att.mime_type);
        copied.push(path);
        const { attachment_id, ...pub } = m; // never expose internal ids
        media.push({ ...pub, path, mime_type: att.mime_type });
      }
      const row = { ...snapshot.row, id: versionId, media, published_at: new Date().toISOString() };
      let saved;
      if (old) {
        const { id, ...patch } = row;
        saved = await this.a.update('published_case_studies', versionId, patch);
      } else {
        saved = await this.a.insert('published_case_studies', row);
      }
      this.data.published_case_studies.set(versionId, flatten('published_case_studies', saved));
      if (old) {
        const oldPaths = (old.media || []).map((m) => m.path).filter(Boolean);
        await this.a.removeFiles(BUCKET_PUBLISHED, oldPaths).catch((e) => console.warn(e));
      }
    } catch (e) {
      await this.a.removeFiles(BUCKET_PUBLISHED, copied).catch(() => {});
      throw e;
    }
    await this.patch('case_study_versions', versionId, { status: 'published', published_at: new Date().toISOString() });
    this.emit('published_case_studies');
  }

  async unpublish(versionId) {
    const pub = this.get('published_case_studies', versionId);
    if (pub) {
      await this.a.remove('published_case_studies', versionId);
      this.data.published_case_studies.delete(versionId);
      const paths = (pub.media || []).map((m) => m.path).filter(Boolean);
      await this.a.removeFiles(BUCKET_PUBLISHED, paths).catch((e) => console.warn(e));
    }
    if (this.get('case_study_versions', versionId)) await this.patch('case_study_versions', versionId, { status: 'unpublished' });
    this.emit('published_case_studies');
  }
}
