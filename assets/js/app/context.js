// Shared runtime state for the owner workspace.
export const app = {
  adapter: null,
  store: null,
  user: null,
  /** a view sets this to a function returning true when it has unsaved changes */
  guard: null,
  currency() { return this.store?.setting('currency', '') || ''; },
};

export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

/** change the URL without re-rendering the view (e.g. after first save) */
export function replaceHash(hash) {
  history.replaceState(null, '', hash);
}
