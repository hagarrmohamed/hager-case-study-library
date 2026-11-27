// Evidence galleries, the before/after comparison view and the references list.
import { h, append, btn, clear, toast, errorText, confirmDialog, lightbox, modal, badge } from './dom.js';
import { icon } from './icons.js';
import { autogrow } from './fields.js';
import { debounce, fmtDate, fmtBytes, isImage, isUrl } from '../core/util.js';

const MAX_BYTES = 45 * 1024 * 1024;

function pickFiles({ multiple = true, accept = '' } = {}) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', multiple, accept, hidden: true });
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  });
}

/** fetch signed/object URLs and set them on <img> elements as they arrive */
async function hydrate(store, atts, imgs) {
  try {
    const urls = await store.fileUrls(atts);
    for (const a of atts) {
      const img = imgs.get(a.id);
      if (!img) continue;
      if (urls[a.id]) img.src = urls[a.id];
      else img.replaceWith(h('div', { class: 'thumb-missing' }, icon('alert', 18), 'File not available'));
    }
    return urls;
  } catch (e) {
    console.warn(e);
    return {};
  }
}

export async function openImages(store, atts, startId) {
  const imgs = atts.filter((a) => a.kind === 'file' && isImage(a.mime_type, a.file_name));
  const urls = await store.fileUrls(imgs);
  const items = imgs.filter((a) => urls[a.id]).map((a) => ({
    id: a.id, src: urls[a.id], caption: a.caption || a.file_name,
    sub: [a.taken_on && fmtDate(a.taken_on), a.metric, a.notes].filter(Boolean).join(' · '),
  }));
  if (!items.length) return toast('Image is not available', 'error');
  lightbox(items, Math.max(0, items.findIndex((i) => i.id === startId)));
}

/**
 * @param {object} o
 *  store, owner: {table, id} | null, ensureOwner: async () => ({table,id}),
 *  meta: extra attachment columns (e.g. {experiment_id, change_log_id}),
 *  section, title, text, extra (metric + change link), changes: () => [{id,label}],
 *  filter: (att) => bool, compact
 */
export function evidenceGallery(o) {
  const root = h('section', { class: ['gallery', o.compact && 'gallery-compact'], 'aria-label': o.title });
  const grid = h('div', { class: 'gallery-grid' });
  const countEl = h('span', { class: 'gallery-count' });
  const imgs = new Map();

  const list = () => {
    if (!o.owner) return [];
    const all = o.store.attachments(o.owner.table, o.owner.id, o.section).filter((a) => a.kind === 'file');
    return o.filter ? all.filter(o.filter) : all;
  };

  async function upload(files) {
    files = files.filter(Boolean);
    if (!files.length) return;
    let owner = o.owner;
    if (!owner) {
      owner = await o.ensureOwner?.();
      if (!owner) return;
      o.owner = owner;
    }
    for (const file of files) {
      if (file.size > MAX_BYTES) { toast(`${file.name} is larger than 45 MB`, 'error'); continue; }
      const ph = h('div', { class: 'gallery-card uploading' }, h('div', { class: 'thumb' }, h('span', { class: 'spin' })), h('div', { class: 'card-meta' }, h('strong', null, file.name), h('span', { class: 'muted' }, 'Uploading…')));
      grid.prepend(ph);
      try {
        const metaCols = typeof o.meta === 'function' ? o.meta() : o.meta || {};
        await o.store.uploadFile(file, { ...metaCols, [ownerCol(owner.table)]: owner.id, section: o.section, caption: '', taken_on: new Date().toISOString().slice(0, 10), order: Date.now() });
        ph.remove();
      } catch (e) {
        ph.remove();
        toast(`Upload failed for ${file.name}: ${errorText(e)}`, 'error');
      }
    }
    render();
    o.onUploaded?.();
  }

  const drop = h('div', { class: 'dropzone', tabindex: '0', role: 'button', 'aria-label': `Upload to ${o.title}. Click, drop files or paste a screenshot.`,
    onClick: async () => upload(await pickFiles({ accept: o.accept || 'image/*,application/pdf' })),
    onKeydown: async (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); upload(await pickFiles({ accept: o.accept || 'image/*,application/pdf' })); } },
    onPaste: (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); upload(f); } },
  }, icon('upload', 20), h('div', null, h('strong', null, 'Drop screenshots here, click to choose, or paste'), h('span', null, 'PNG, JPG, WebP, GIF or PDF · several at once')));
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', (e) => upload([...(e.dataTransfer?.files || [])]));

  function card(a) {
    const saveMeta = debounce(async (patch) => {
      try { const s = await o.store.patch('attachments', a.id, patch); Object.assign(a, s); status.textContent = 'Saved'; setTimeout(() => { status.textContent = ''; }, 1500); }
      catch (e) { toast(`Could not save caption: ${errorText(e)}`, 'error'); }
    }, 700);
    const pending = {};
    const upd = (k) => (e) => { pending[k] = e.target.value; status.textContent = 'Saving…'; saveMeta({ ...pending }); };
    const status = h('span', { class: 'save-hint', 'aria-live': 'polite' });
    const image = isImage(a.mime_type, a.file_name);
    let thumb;
    if (image) {
      const img = h('img', { alt: a.caption || a.file_name, loading: 'lazy' });
      imgs.set(a.id, img);
      thumb = h('button', { type: 'button', class: 'thumb', 'aria-label': `View ${a.caption || a.file_name} full size`, onClick: () => openImages(o.store, list(), a.id) }, img);
    } else {
      thumb = h('button', { type: 'button', class: 'thumb thumb-file', onClick: async () => { const u = await o.store.fileUrls([a]); if (u[a.id]) window.open(u[a.id], '_blank', 'noopener'); } },
        icon('file', 28), h('span', null, (a.file_name.split('.').pop() || '').toUpperCase()));
    }
    const changes = o.extra && o.changes ? o.changes() : [];
    return h('article', { class: 'gallery-card', dataset: { id: a.id } },
      thumb,
      h('div', { class: 'card-meta' },
        h('div', { class: 'card-file' }, h('span', { class: 'file-name', title: a.file_name }, a.file_name), h('span', { class: 'muted' }, fmtBytes(a.size_bytes)), status),
        h('label', { class: 'mini-field' }, h('span', null, 'Caption'), h('input', { class: 'input input-sm', value: a.caption || '', placeholder: 'What is this?', onInput: upd('caption') })),
        h('div', { class: 'mini-row' },
          h('label', { class: 'mini-field' }, h('span', null, 'Date'), h('input', { type: 'date', class: 'input input-sm', value: a.taken_on || '', onInput: upd('taken_on') })),
          o.extra ? h('label', { class: 'mini-field' }, h('span', null, 'Metric / observation shown'), h('input', { class: 'input input-sm', value: a.metric || '', placeholder: 'e.g. CPL dropped to $9', onInput: upd('metric') })) : null),
        o.extra && changes.length ? h('label', { class: 'mini-field' }, h('span', null, 'Related change log entry'),
          h('select', { class: 'input input-sm', onChange: async (e) => {
            try { const s = await o.store.patch('attachments', a.id, { change_log_id: e.target.value || null }); Object.assign(a, s); toast('Linked to change', 'success', 1500); }
            catch (err) { toast(errorText(err), 'error'); }
          } }, h('option', { value: '' }, '— none —'), changes.map((c) => h('option', { value: c.id, selected: a.change_log_id === c.id }, c.label)))) : null,
        h('label', { class: 'mini-field' }, h('span', null, o.extra ? 'Explanation' : 'Notes — what does it show?'),
          autogrow(h('textarea', { class: 'input input-sm', rows: 2, placeholder: 'Explain what this screenshot shows and why it matters', onInput: upd('notes') }, a.notes || ''))),
        h('div', { class: 'card-actions' },
          image ? btn('View', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: () => openImages(o.store, list(), a.id) }) : null,
          btn('Replace', { size: 'sm', kind: 'ghost', ic: 'refresh', onClick: async () => {
            const [f] = await pickFiles({ multiple: false, accept: o.accept || 'image/*,application/pdf' });
            if (!f) return;
            try { await o.store.replaceFile(a, f); toast('File replaced'); render(); } catch (e) { toast(errorText(e), 'error'); }
          } }),
          btn('Remove', { size: 'sm', kind: 'ghost-danger', ic: 'trash', onClick: async () => {
            if (!(await confirmDialog({ title: 'Remove this file?', message: `“${a.caption || a.file_name}” will be permanently deleted from storage. This cannot be undone.`, confirmLabel: 'Remove file', danger: true }))) return;
            try { await o.store.deleteAttachment(a); toast('File removed'); render(); o.onUploaded?.(); } catch (e) { toast(errorText(e), 'error'); }
          } }))));
  }

  function render() {
    imgs.clear();
    const items = list();
    countEl.textContent = items.length ? `${items.length} file${items.length > 1 ? 's' : ''}` : '';
    clear(grid);
    if (!items.length) grid.appendChild(h('p', { class: 'muted gallery-empty' }, o.owner ? 'No files yet.' : 'Files are saved with the record. Dropping a file will save the record first.'));
    items.forEach((a) => grid.appendChild(card(a)));
    hydrate(o.store, items.filter((a) => isImage(a.mime_type, a.file_name)), imgs);
  }

  root.append(
    h('header', { class: 'gallery-head' }, h('div', null, h('h3', null, icon('creative', 18), o.title, countEl), o.text ? h('p', { class: 'muted' }, o.text) : null)),
    drop, grid);
  render();
  root.refresh = render;
  root.setOwner = (ow) => { if (!o.owner) o.owner = ow; render(); };
  return root;
}

export function ownerCol(table) {
  return { experiments: 'experiment_id', industries: 'industry_id', projects: 'project_id', creatives: 'creative_id', research: 'research_id', insights: 'insight_id' }[table];
}

// -------------------------------------------------- before/after compare ---
export function compareView(store, expId) {
  const root = h('section', { class: 'compare' });
  const render = async () => {
    clear(root);
    const all = store.attachments('experiments', expId).filter((a) => a.kind === 'file' && isImage(a.mime_type, a.file_name));
    const before = all.filter((a) => ['before', 'before_metrics', 'setup'].includes(a.section));
    const after = all.filter((a) => a.section === 'after');
    root.append(h('header', { class: 'gallery-head' }, h('div', null, h('h3', null, icon('columns', 18), 'Before / after comparison'),
      h('p', { class: 'muted' }, 'Pick one screenshot on each side to compare them at full width.'))));
    if (!before.length || !after.length) {
      root.append(h('p', { class: 'muted compare-empty' }, !before.length && !after.length ? 'Add screenshots under “Evidence Before the Change” and “Evidence after the change” to compare them here.'
        : !before.length ? 'Add at least one “before” screenshot to compare.' : 'Add at least one “after” screenshot to compare.'));
      return;
    }
    const urls = await store.fileUrls([...before, ...after]);
    const side = (label, items, tone) => {
      let current = items[0];
      const big = h('img', { class: 'compare-img', alt: '' });
      const cap = h('div', { class: 'compare-cap' });
      const strip = h('div', { class: 'compare-strip', role: 'listbox', 'aria-label': `${label} screenshots` });
      const show = (a) => {
        current = a;
        big.src = urls[a.id] || ''; big.alt = a.caption || a.file_name;
        append(clear(cap), [h('strong', null, a.caption || a.file_name), h('span', { class: 'muted' }, [a.taken_on && fmtDate(a.taken_on), a.metric].filter(Boolean).join(' · ')), a.notes ? h('p', null, a.notes) : null]);
        strip.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === a.id)));
      };
      items.forEach((a) => strip.appendChild(h('button', { type: 'button', role: 'option', dataset: { id: a.id }, onClick: () => show(a), 'aria-label': a.caption || a.file_name }, h('img', { src: urls[a.id] || '', alt: '' }))));
      const col = h('div', { class: `compare-col compare-${tone}` },
        h('div', { class: 'compare-label' }, badge(label, tone === 'before' ? 'neutral' : 'accent')),
        h('button', { type: 'button', class: 'compare-frame', 'aria-label': 'Open full size', onClick: () => openImages(store, [...before, ...after], current.id) }, big),
        cap, items.length > 1 ? strip : null);
      show(items[0]);
      return col;
    };
    root.append(h('div', { class: 'compare-grid' }, side('Before', before, 'before'), side('After', after, 'after')));
  };
  render();
  root.refresh = render;
  return root;
}

// ---------------------------------------------------------- references ---
const LINK_TYPES = ['Report', 'Google Sheet', 'Website', 'Competitor ad', 'Creative reference', 'Research document', 'Other'];

function parseCsv(text, maxRows = 40) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if ((cell || row.length) && rows.length < maxRows) { row.push(cell); rows.push(row); }
  return rows;
}

export function referencesPanel({ store, owner, ensureOwner, meta = {} }) {
  const root = h('section', { class: 'refs' });
  const listEl = h('div', { class: 'ref-list' });
  let own = owner;

  const items = () => (own ? store.attachments(own.table, own.id, 'reference') : []);
  const ensure = async () => { if (!own) own = await ensureOwner?.(); return own; };

  async function addFiles() {
    const files = await pickFiles({ accept: '' });
    if (!files.length || !(await ensure())) return;
    for (const f of files) {
      if (f.size > MAX_BYTES) { toast(`${f.name} is larger than 45 MB`, 'error'); continue; }
      try { await store.uploadFile(f, { ...meta, [ownerCol(own.table)]: own.id, section: 'reference' }); }
      catch (e) { toast(`Upload failed: ${errorText(e)}`, 'error'); }
    }
    render();
  }

  function addLink() {
    const url = h('input', { class: 'input', type: 'url', placeholder: 'https://…', 'aria-label': 'URL' });
    const title = h('input', { class: 'input', placeholder: 'Title (optional)', 'aria-label': 'Title' });
    const type = h('select', { class: 'input', 'aria-label': 'Type' }, LINK_TYPES.map((t) => h('option', { value: t }, t)));
    const notes = autogrow(h('textarea', { class: 'input', rows: 2, placeholder: 'Notes', 'aria-label': 'Notes' }));
    const err = h('p', { class: 'field-error', hidden: true });
    modal({
      title: 'Add a link', size: 'sm',
      body: h('div', { class: 'form-grid' },
        h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'URL'), url, err),
        h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Title'), title),
        h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Type'), type),
        h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Notes'), notes)),
      actions: [{ label: 'Cancel' }, { label: 'Add link', kind: 'primary', onClick: async (m) => {
        if (!isUrl(url.value.trim())) { err.textContent = 'Enter a full URL starting with https://'; err.hidden = false; url.focus(); return; }
        if (!(await ensure())) return;
        try {
          await store.addLink(url.value.trim(), { ...meta, [ownerCol(own.table)]: own.id, title: title.value.trim(), link_type: type.value, notes: notes.value });
          m.close(); render();
        } catch (e) { toast(errorText(e), 'error'); }
      } }],
    });
  }

  async function previewCsv(a) {
    try {
      const blob = await store.a.download('private-files', a.storage_path);
      const rows = parseCsv(await blob.text());
      modal({ title: a.file_name, size: 'lg', body: h('div', { class: 'table-wrap' }, h('table', { class: 'table table-compact' },
        rows.length ? h('thead', null, h('tr', null, rows[0].map((c) => h('th', null, c)))) : null,
        h('tbody', null, rows.slice(1).map((r) => h('tr', null, r.map((c) => h('td', null, c))))))),
      actions: [{ label: 'Close' }] });
    } catch (e) { toast(errorText(e), 'error'); }
  }

  function row(a) {
    const isLink = a.kind === 'link';
    const ext = (a.file_name || '').split('.').pop().toLowerCase();
    const open = async () => {
      if (isLink) return window.open(a.url, '_blank', 'noopener');
      const u = await store.fileUrls([a]);
      if (u[a.id]) window.open(u[a.id], '_blank', 'noopener'); else toast('File not available', 'error');
    };
    const notes = autogrow(h('textarea', { class: 'input input-sm', rows: 1, placeholder: 'Notes', 'aria-label': `Notes for ${a.file_name}`,
      onInput: debounce(async (e) => { try { await store.patch('attachments', a.id, { notes: e.target.value }); } catch (err) { toast(errorText(err), 'error'); } }, 700) }, a.notes || ''));
    return h('div', { class: 'ref-row' },
      h('div', { class: 'ref-icon' }, icon(isLink ? 'link' : isImage(a.mime_type, a.file_name) ? 'creative' : 'file', 18)),
      h('div', { class: 'ref-main' },
        h('button', { type: 'button', class: 'link-like', onClick: open }, a.title || a.file_name || a.url),
        h('div', { class: 'muted small' }, isLink ? [a.link_type, a.url].filter(Boolean).join(' · ') : [ext.toUpperCase(), fmtBytes(a.size_bytes)].filter(Boolean).join(' · ')),
        notes),
      h('div', { class: 'ref-actions' },
        !isLink && ext === 'csv' ? btn('Preview', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: () => previewCsv(a) }) : null,
        !isLink && isImage(a.mime_type, a.file_name) ? btn('View', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: () => openImages(store, [a], a.id) }) : null,
        btn('Open', { size: 'sm', kind: 'ghost', ic: 'external', onClick: open }),
        btn('', { size: 'sm', kind: 'ghost-danger', ic: 'trash', 'aria-label': `Remove ${a.file_name}`, onClick: async () => {
          if (!(await confirmDialog({ title: isLink ? 'Remove link?' : 'Delete file?', message: isLink ? 'The link will be removed from this record.' : `“${a.file_name}” will be permanently deleted from storage.`, confirmLabel: 'Remove', danger: true }))) return;
          try { await store.deleteAttachment(a); render(); } catch (e) { toast(errorText(e), 'error'); }
        } })));
  }

  function render() {
    clear(listEl);
    const list = items();
    if (!list.length) listEl.appendChild(h('p', { class: 'muted' }, 'No references yet. Add PDFs, CSV exports, research documents, report links, Google Sheets, competitor ads…'));
    list.forEach((a) => listEl.appendChild(row(a)));
  }

  root.append(h('div', { class: 'ref-toolbar' },
    btn('Upload files', { ic: 'upload', size: 'sm', onClick: addFiles }),
    btn('Add link', { ic: 'link', size: 'sm', onClick: addLink })), listEl);
  render();
  return root;
}
