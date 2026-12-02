// URL-hash sharing for playground state plus the copy-to-clipboard buttons.
// The pure encode/decode/replace helpers are DOM-free where possible so they
// can run under plain Node in scripts/ui-check.mjs.

import { defaultFlags, normalizeState } from './presets.js';

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded) {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function knownIds(registry) {
  return new Set(registry.map((entry) => entry.meta.id));
}

// Only the differences from the shipped defaults are stored.
export function diffState(state, registry) {
  const diff = {};
  const enabled = {};
  for (const { meta } of registry) {
    const value = Boolean(state.enabled && state.enabled[meta.id]);
    if (value !== Boolean(meta.defaultEnabled)) enabled[meta.id] = value ? 1 : 0;
  }
  if (Object.keys(enabled).length > 0) diff.e = enabled;

  const params = {};
  for (const { meta } of registry) {
    const source = state.params && state.params[meta.id];
    if (!source) continue;
    const values = {};
    for (const spec of meta.params || []) {
      const value = source[spec.key];
      if (typeof value === 'number' && Number.isFinite(value) && value !== spec.default) {
        values[spec.key] = value;
      }
    }
    if (Object.keys(values).length > 0) params[meta.id] = values;
  }
  if (Object.keys(params).length > 0) diff.p = params;

  if (state.model && state.model !== 'fox') diff.m = state.model;
  if (state.preset && !['default', 'custom'].includes(state.preset)) diff.pr = state.preset;
  const flags = {};
  for (const [key, defaultValue] of Object.entries(defaultFlags)) {
    const active = state.flags?.[key];
    if (typeof active === 'boolean' && active !== defaultValue) flags[key] = active;
  }
  if (Object.keys(flags).length > 0) diff.f = flags;
  return diff;
}

export function encodeState(state, registry) {
  const diff = diffState(state, registry);
  if (Object.keys(diff).length === 0) return '';
  return `#s=${toBase64Url(JSON.stringify(diff))}`;
}

export function decodeState(encoded, registry) {
  if (typeof encoded !== 'string') return null;
  let text = encoded.trim();
  if (text.startsWith('#')) text = text.slice(1);
  if (text.startsWith('s=')) text = text.slice(2);
  if (text.length === 0) return null;

  let data;
  try {
    data = JSON.parse(fromBase64Url(text));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

  const ids = knownIds(registry);
  const enabled = {};
  const params = {};

  if (data.e && typeof data.e === 'object') {
    for (const [id, value] of Object.entries(data.e)) {
      if (ids.has(id)) enabled[id] = value === 1 || value === true;
    }
  }
  if (data.p && typeof data.p === 'object') {
    for (const { meta } of registry) {
      const source = data.p[meta.id];
      if (!source || typeof source !== 'object') continue;
      params[meta.id] = {};
      for (const spec of meta.params || []) {
        const value = source[spec.key];
        if (typeof value === 'number' && Number.isFinite(value)) {
          params[meta.id][spec.key] = Math.min(spec.max, Math.max(spec.min, value));
        }
      }
    }
  }

  return normalizeState(
    {
      enabled,
      params,
      model: typeof data.m === 'string' ? data.m : undefined,
      flags: data.f,
      preset: typeof data.pr === 'string' ? data.pr : undefined,
    },
    registry,
  );
}

export function readStateFromLocation(registry, locationObject) {
  const location_ =
    locationObject ?? (typeof window !== 'undefined' && window.location ? window.location : null);
  if (!location_ || !location_.hash) return null;
  const params = new URLSearchParams(location_.hash.replace(/^#/, ''));
  const raw = params.get('s');
  if (!raw) return null;
  return decodeState(raw, registry);
}

export function replaceHash(state, registry) {
  if (typeof history === 'undefined' || typeof location === 'undefined') return null;
  const url = shareUrl(state, registry, location);
  history.replaceState(history.state, '', url);
  return url;
}

export function shareUrl(state, registry, locationObject) {
  const location_ =
    locationObject ?? (typeof location !== 'undefined' ? location : null);
  const hash = encodeState(state, registry);
  if (!location_) return hash;
  const url = new URL(`${location_.pathname}${location_.search ?? ''}`, location_.origin);
  url.searchParams.delete('model');
  url.hash = hash;
  return url.href;
}

export async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path.
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

export function wireShareButtons({
  registry,
  getState,
  linkButton,
  jsonButton,
  status,
}) {
  if (!linkButton && typeof document !== 'undefined') {
    linkButton = document.getElementById('share-link');
  }
  if (!jsonButton && typeof document !== 'undefined') {
    jsonButton = document.getElementById('share-json');
  }
  if (!status && typeof document !== 'undefined') {
    status = document.getElementById('share-status');
  }

  let timer = null;
  const report = (message) => {
    if (!status) return;
    status.textContent = message;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      status.textContent = '';
    }, 1600);
  };

  if (linkButton) {
    linkButton.addEventListener('click', async () => {
      const ok = await copyText(shareUrl(getState(), registry));
      report(ok ? 'Copied link.' : 'Copy failed. Copy the address bar URL instead.');
    });
  }
  if (jsonButton) {
    jsonButton.addEventListener('click', async () => {
      const config = normalizeState(getState(), registry);
      const ok = await copyText(JSON.stringify(config, null, 2));
      report(ok ? 'Copied config.' : 'Could not access the clipboard.');
    });
  }
}
