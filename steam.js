(function attachSteamClient(global) {
  const SEARCH_TTL_MS = 10 * 60 * 1000;
  const DETAILS_TTL_MS = 30 * 60 * 1000;
  const STORAGE_PREFIX = 'gameClubSteamCache:v1:';

  function readStorage_(key, ttlMs) {
    try {
      const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - Number(parsed.ts || 0) > ttlMs) {
        sessionStorage.removeItem(STORAGE_PREFIX + key);
        return null;
      }
      return parsed.value;
    } catch (_) {
      return null;
    }
  }

  function writeStorage_(key, value) {
    try {
      sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify({ ts: Date.now(), value }));
    } catch (_) {}
  }

  function createSteamClient({ apiUrl, getToken }) {
    const memorySearch = new Map();
    const memoryDetails = new Map();
    let activeSearchController = null;
    let activeDetailsController = null;

    async function postSteam_(action, payload, signal) {
      const token = typeof getToken === 'function' ? getToken() : '';
      const res = await fetch(apiUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, payload, idToken: token }),
        signal
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch (_) {
        throw new Error(`Non-JSON response (HTTP ${res.status}) from ${action}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status} Steam error`);
      }
      return json.data;
    }

    async function search(query) {
      const norm = String(query || '').trim().toLowerCase();
      if (norm.length < 2) return [];

      if (memorySearch.has(norm)) return memorySearch.get(norm);
      const cached = readStorage_('search:' + norm, SEARCH_TTL_MS);
      if (cached) {
        memorySearch.set(norm, cached);
        return cached;
      }

      if (activeSearchController) activeSearchController.abort();
      const controller = new AbortController();
      activeSearchController = controller;

      try {
        const items = await postSteam_('steamSearch', { query: query.trim() }, controller.signal);
        const list = Array.isArray(items) ? items : [];
        memorySearch.set(norm, list);
        writeStorage_('search:' + norm, list);
        return list;
      } finally {
        if (activeSearchController === controller) activeSearchController = null;
      }
    }

    async function getDetails(appId) {
      const id = String(appId || '').trim();
      if (!id) return null;

      if (memoryDetails.has(id)) return memoryDetails.get(id);
      const cached = readStorage_('details:' + id, DETAILS_TTL_MS);
      if (cached) {
        memoryDetails.set(id, cached);
        return cached;
      }

      if (activeDetailsController) activeDetailsController.abort();
      const controller = new AbortController();
      activeDetailsController = controller;

      try {
        const details = await postSteam_('steamDetails', { appId: id }, controller.signal);
        memoryDetails.set(id, details);
        writeStorage_('details:' + id, details);
        return details;
      } finally {
        if (activeDetailsController === controller) activeDetailsController = null;
      }
    }

    function cancelPending() {
      if (activeSearchController) activeSearchController.abort();
      if (activeDetailsController) activeDetailsController.abort();
    }

    return { search, getDetails, cancelPending };
  }

  global.createSteamClient = createSteamClient;
})(window);