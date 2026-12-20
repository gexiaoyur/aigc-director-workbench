const clean = (value) => typeof value === "string" ? value.trim() : "";
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : null;
const STORAGE_PREFIX = "aigc:archive-receipt:v1:";
let tokenSequence = 0;

const normalizeScope = (scope) => {
  const projectId = clean(scope?.projectId);
  const kind = clean(scope?.scope);
  const episodeId = kind === "project" ? "" : clean(scope?.episodeId);
  if (!projectId || !["project", "episode"].includes(kind) || (kind === "episode" && !episodeId)) {
    throw new TypeError("归档回执必须明确项目与交付范围，本集交付还需要剧集 ID");
  }
  return { projectId, scope: kind, episodeId };
};

/** Project scope deliberately ignores the currently viewed episode. JSON tuple
 * encoding prevents IDs containing separators from colliding across scopes. */
export function archiveScopeKey(scope) {
  const normalized = normalizeScope(scope);
  return JSON.stringify([normalized.projectId, normalized.scope, normalized.episodeId]);
}

const validIds = (value) => Array.isArray(value) && value.every((id) => clean(id) && typeof id === "string");
const copy = (receipt, persistent) => receipt ? { ...receipt, beforeIds: [...receipt.beforeIds], persistent } : null;

const decode = (raw, expectedScopeKey) => {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const envelope = object(JSON.parse(raw));
    const value = object(envelope?.receipt);
    if (envelope?.version !== 1 || !value || !clean(value.token)
      || !["submitted", "unknown"].includes(value.status)
      || !validIds(value.beforeIds) || !clean(value.startedAt)
      || !Number.isFinite(Date.parse(value.startedAt))) return null;
    const scope = normalizeScope(value);
    const scopeKey = archiveScopeKey(scope);
    if (scopeKey !== expectedScopeKey || value.scopeKey !== scopeKey
      || value.projectId !== scope.projectId || value.scope !== scope.scope
      || value.episodeId !== scope.episodeId || value.token !== clean(value.token)) return null;
    return {
      token: value.token, scopeKey, ...scope,
      startedAt: value.startedAt, beforeIds: [...value.beforeIds], status: value.status,
    };
  } catch { return null; }
};

/** Stores only request receipts, never tasks or results. All persistence is an
 * injected sessionStorage-compatible object; no browser globals, network,
 * timers, POST, automatic retry or expiry are available in this module.
 *
 * After a storage fault this instance stays memory-only. This prevents a later
 * stale read from undoing markUnknown/clear that could not be persisted. */
export function createArchiveReceiptStore(storage = null, {
  now = () => new Date().toISOString(),
  token = () => `archive-${++tokenSequence}-${Math.random().toString(36).slice(2)}`,
} = {}) {
  const receipts = new Map();
  const issuedTokens = new Set();
  let persistent = false;
  try {
    persistent = Boolean(storage && typeof storage.getItem === "function"
      && typeof storage.setItem === "function" && typeof storage.removeItem === "function");
  } catch { /* A denied storage object is memory-only, just like null. */ }

  const read = (scope) => {
    const scopeKey = archiveScopeKey(scope);
    if (persistent) {
      try {
        receipts.set(scopeKey, decode(storage.getItem(`${STORAGE_PREFIX}${scopeKey}`), scopeKey));
      } catch { persistent = false; }
    }
    return copy(receipts.get(scopeKey), persistent);
  };
  const save = (receipt) => {
    receipts.set(receipt.scopeKey, receipt);
    if (persistent) {
      try {
        storage.setItem(`${STORAGE_PREFIX}${receipt.scopeKey}`, JSON.stringify({ version: 1, receipt }));
      } catch { persistent = false; }
    }
    return copy(receipt, persistent);
  };
  const currentFor = (receipt) => {
    if (!object(receipt) || !clean(receipt.token)) return null;
    try {
      const scopeKey = archiveScopeKey(receipt);
      if (receipt.scopeKey !== scopeKey) return null;
      const current = read(receipt);
      return current?.token === receipt.token ? current : null;
    } catch { return null; }
  };

  return {
    read,
    begin(scope, beforeIds) {
      const normalized = normalizeScope(scope);
      if (!validIds(beforeIds)) throw new TypeError("归档开始前必须记录完整的已有交付 ID 列表");
      if (read(normalized)) return null;
      const startedAt = now();
      const receiptToken = clean(token());
      if (!clean(startedAt) || !Number.isFinite(Date.parse(startedAt))
        || !clean(receiptToken) || issuedTokens.has(receiptToken)) {
        throw new TypeError("归档回执需要有效的开始时间和不重复的请求标识");
      }
      issuedTokens.add(receiptToken);
      return save({
        token: receiptToken, scopeKey: archiveScopeKey(normalized), ...normalized,
        startedAt, beforeIds: [...new Set(beforeIds.map(clean))], status: "submitted",
      });
    },
    markUnknown(receipt) {
      const current = currentFor(receipt);
      if (!current) return null;
      const { persistent: ignored, ...saved } = current;
      return save({ ...saved, status: "unknown" });
    },
    clear(receipt) {
      const current = currentFor(receipt);
      if (!current) return false;
      receipts.set(current.scopeKey, null);
      if (persistent) {
        try { storage.removeItem(`${STORAGE_PREFIX}${current.scopeKey}`); }
        catch { persistent = false; }
      }
      return true;
    },
  };
}
