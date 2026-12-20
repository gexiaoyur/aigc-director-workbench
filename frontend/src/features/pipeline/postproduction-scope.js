const cleanId = (value) => String(value ?? "").trim();

const asList = (value) => (Array.isArray(value) ? value : []);

const objectValue = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};

const jsonObject = (value) => {
  if (typeof value !== "string") return objectValue(value);
  try {
    return objectValue(JSON.parse(value));
  } catch {
    return {};
  }
};

const metadataOf = (record) => {
  const normalized = jsonObject(record?.metadata);
  if (Object.keys(normalized).length) return normalized;
  return jsonObject(record?.metadata_json);
};

const byId = (records) =>
  new Map(
    asList(records)
      .map((record) => [cleanId(record?.id), record])
      .filter(([id]) => id),
  );

/**
 * Resolve the episode carried by a pipeline record without assigning an
 * unscoped record to whichever episode happens to be open in the UI.
 */
export function resolveRecordEpisodeId(record, context = {}) {
  const direct = cleanId(record?.episode_id);
  if (direct) return direct;

  const payload = objectValue(record?.payload);
  const payloadEpisode = cleanId(payload.episode_id);
  if (payloadEpisode) return payloadEpisode;

  const shots = context.shotById || byId(context.shots);
  const shot = shots.get(cleanId(record?.shot_id || payload.shot_id));
  const shotEpisode = cleanId(shot?.episode_id);
  if (shotEpisode) return shotEpisode;

  const scenes = context.sceneById || byId(context.scenes);
  const scene = scenes.get(
    cleanId(record?.scene_id || payload.scene_id || shot?.scene_id),
  );
  return cleanId(scene?.episode_id);
}

export function isRecordInEpisode(record, episodeId, context = {}) {
  const targetEpisodeId = cleanId(episodeId);
  return Boolean(
    targetEpisodeId &&
      resolveRecordEpisodeId(record, context) === targetEpisodeId,
  );
}

/**
 * Read a record's explicit aspect. Rough-cut deliveries store it in metadata,
 * and the package delivery emitted by older/current payloads may only expose a
 * run_id, so the linked run is the final compatibility source.
 */
export function resolveRoughCutAspectVersionId(record, roughCutRuns = []) {
  const direct = cleanId(record?.aspect_version_id);
  if (direct) return direct;

  const metadata = metadataOf(record);
  const metadataAspect = cleanId(metadata.aspect_version_id);
  if (metadataAspect) return metadataAspect;

  const runId = cleanId(record?.run_id || metadata.run_id);
  if (!runId) return "";
  const linkedRun = asList(roughCutRuns).find(
    (run) => cleanId(run?.id) === runId,
  );
  return cleanId(linkedRun?.aspect_version_id);
}

/**
 * Only explicit matching aspects can authorize current production. Unscoped
 * historical records are returned separately by selectRoughCutScope.
 */
export function isRoughCutAspectCompatible(
  record,
  aspectVersionId,
  roughCutRuns = [],
) {
  const targetAspectId = cleanId(aspectVersionId);
  if (!targetAspectId) return false;
  const recordAspectId = resolveRoughCutAspectVersionId(record, roughCutRuns);
  return recordAspectId === targetAspectId;
}

const newestRunFirst = (left, right) => {
  const versionDifference =
    Number(right?.version_no || 0) - Number(left?.version_no || 0);
  if (versionDifference) return versionDifference;
  return String(right?.updated_at || right?.created_at || "").localeCompare(
    String(left?.updated_at || left?.created_at || ""),
  );
};

export function selectLatestSucceededRoughCutRun(
  roughCutRuns,
  aspectVersionId = "",
) {
  const allRuns = asList(roughCutRuns);
  const targetAspectId = cleanId(aspectVersionId);
  const candidates = allRuns
    .filter(
      (run) =>
        cleanId(run?.status) === "succeeded" &&
        isRoughCutAspectCompatible(run, targetAspectId, allRuns),
    )
    .sort(newestRunFirst);
  return candidates[0] || null;
}

/**
 * Produce the one authoritative rough-cut view for the active episode/aspect.
 * Returned arrays are copies and never mutate the pipeline snapshot.
 */
export function selectRoughCutScope(
  data = {},
  { episodeId = "", aspectVersionId = "" } = {},
) {
  const targetEpisodeId = cleanId(episodeId);
  const allRuns = asList(data.rough_cut_runs);
  if (!targetEpisodeId) {
    return { runs: [], deliveries: [], legacyRuns: [], legacyDeliveries: [], latestSucceededRun: null };
  }
  const episodeRuns = allRuns
    .filter((run) => cleanId(run?.episode_id) === targetEpisodeId)
    .sort(newestRunFirst);
  const episodeDeliveries = asList(data.deliveries).filter(
    (delivery) =>
      cleanId(delivery?.episode_id) === targetEpisodeId &&
      cleanId(delivery?.delivery_type).startsWith("rough-cut"),
  );
  const runs = episodeRuns.filter((run) => isRoughCutAspectCompatible(run, aspectVersionId, episodeRuns));
  const deliveries = episodeDeliveries.filter((delivery) => isRoughCutAspectCompatible(delivery, aspectVersionId, episodeRuns));
  const legacyRuns = episodeRuns.filter((run) => !resolveRoughCutAspectVersionId(run, episodeRuns));
  const legacyDeliveries = episodeDeliveries.filter((delivery) => !resolveRoughCutAspectVersionId(delivery, episodeRuns));
  const latestSucceededRun = selectLatestSucceededRoughCutRun(
    runs,
    aspectVersionId,
  );

  return { runs, deliveries, legacyRuns, legacyDeliveries, latestSucceededRun };
}

/** Deduplicate one active preflight and discard stale successes/errors/finally
 * callbacks, including A -> B -> A and unmount transitions. All I/O is injected. */
export function createRoughCutPreflightGuard() {
  let currentScope = "";
  let activeRequest = null;
  const keyOf = (scope) => JSON.stringify([
    cleanId(scope?.projectId), cleanId(scope?.episodeId), cleanId(scope?.aspectVersionId),
  ]);
  const guard = {
    setScope(scope) {
      const next = keyOf(scope);
      if (next !== currentScope) {
        currentScope = next;
        activeRequest = null;
      }
      return next;
    },
    invalidate() { activeRequest = null; currentScope = ""; },
    isScope(scope) { return currentScope === keyOf(scope); },
    async run(scope, request, handlers = {}) {
      const key = keyOf(scope);
      if (key !== currentScope || activeRequest || !cleanId(scope?.episodeId) || !cleanId(scope?.aspectVersionId)) return null;
      const token = {};
      activeRequest = token;
      const isCurrent = () => activeRequest === token && currentScope === key;
      handlers.onStart?.();
      try {
        const result = await request();
        if (!isCurrent()) return null;
        if (cleanId(result?.episode_id) !== cleanId(scope.episodeId) || cleanId(result?.aspect_version_id) !== cleanId(scope.aspectVersionId)) {
          throw new Error("预检返回的剧集或画幅与当前选择不一致，请重新执行无损预检");
        }
        handlers.onSuccess?.(result);
        return result;
      } catch (error) {
        if (isCurrent()) handlers.onError?.(error);
        return null;
      } finally {
        if (isCurrent()) {
          activeRequest = null;
          handlers.onFinish?.();
        }
      }
    },
  };
  return guard;
}

export function selectArchiveDeliveries(
  deliveries,
  { scope = "episode", episodeId = "" } = {},
) {
  const records = asList(deliveries);
  if (scope === "project") {
    return records.filter(
      (delivery) =>
        cleanId(delivery?.delivery_type) === "project-archive" &&
        !cleanId(delivery?.episode_id),
    );
  }
  if (scope !== "episode") {
    throw new TypeError(`未知归档作用域：${scope}`);
  }
  const targetEpisodeId = cleanId(episodeId);
  if (!targetEpisodeId) return [];
  return records.filter(
    (delivery) =>
      cleanId(delivery?.delivery_type) === "episode-archive" &&
      cleanId(delivery?.episode_id) === targetEpisodeId,
  );
}

const REJECTED_REVIEW_STATUSES = new Set([
  "不通过",
  "已驳回",
  "已拒绝",
  "rejected",
]);

/**
 * Derive media/prompt/cost counters from one declared scope. Episode counters
 * exclude records whose episode cannot be proven; project counters include the
 * complete project snapshot. Archive downloads remain type-separated.
 */
export function summarizeArchiveScope(
  data = {},
  { scope = "episode", episodeId = "" } = {},
) {
  if (scope !== "episode" && scope !== "project") {
    throw new TypeError(`未知归档作用域：${scope}`);
  }

  const context = {
    shots: asList(data.shots),
    scenes: asList(data.scenes),
  };
  const inScope =
    scope === "project"
      ? () => true
      : (record) => isRecordInEpisode(record, episodeId, context);
  const media = asList(data.media).filter(inScope);
  const prompts = asList(data.prompts).filter(inScope);
  const queue = asList(data.queue).filter(inScope);
  const approved = media.filter(
    (item) => cleanId(item?.review_status) === "已通过",
  );
  const rejected = media.filter(
    (item) =>
      cleanId(item?.role) === "rejected" ||
      REJECTED_REVIEW_STATUSES.has(cleanId(item?.review_status)),
  );
  const cost = queue.reduce((sum, item) => {
    const value = Number(item?.cost || 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);

  return {
    scope,
    episodeId: scope === "episode" ? cleanId(episodeId) : "",
    media,
    approved,
    rejected,
    prompts,
    queue,
    deliveries: selectArchiveDeliveries(data.deliveries, {
      scope,
      episodeId,
    }),
    approvedCount: approved.length,
    rejectedCount: rejected.length,
    promptCount: prompts.length,
    cost,
  };
}
