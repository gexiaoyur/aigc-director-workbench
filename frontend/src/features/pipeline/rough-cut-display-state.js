const id = (value) => typeof value === "string" ? value.trim() : "";
const conflicts = (actual, expected) => Boolean(actual && actual !== expected);
const activeDavinciStatuses = new Set(["queued", "preparing", "running", "processing"]);
const activeRoughCutStatuses = new Set(["queued", "preparing", "running", "processing"]);

export function roughCutRunRunning(run) {
  return Boolean(run && activeRoughCutStatuses.has(run.status));
}

export function roughCutVersionMatches(run, scope = {}) {
  return Boolean(run?.id && scope.projectId && scope.episodeId && scope.aspectVersionId
    && run.project_id === scope.projectId && run.episode_id === scope.episodeId
    && run.aspect_version_id === scope.aspectVersionId);
}

const playbackUrl = (value) => {
  const url = id(value);
  // Use returned playback/download URLs only, never build a URL from a disk path.
  return /^\/api\/[^\s]+$/.test(url) || /^https?:\/\/[^\s]+$/i.test(url) ? url : "";
};

export function roughCutPlaybackSources(run, scope) {
  if (!roughCutVersionMatches(run, scope) || run.status !== "succeeded") return [];
  const preview = playbackUrl(run.preview_url) || playbackUrl(run.preview_download_url);
  const master = playbackUrl(run.master_download_url);
  const sources = [];
  // The separately encoded review copy is the browser-friendly default. The
  // lossless original stays available as an explicit, separately labelled source.
  if (preview) sources.push({ kind: "preview", url: preview, label: "审片预览" });
  if (master && master !== preview) sources.push({ kind: "master", url: master, label: "无损母版" });
  return sources;
}

export function roughCutPlaybackSource(run, scope) {
  const source = roughCutPlaybackSources(run, scope)[0];
  return source ? { url: source.url, label: source.label } : null;
}

export function roughCutDavinciRecordMatches(record, run, scope) {
  return Boolean(record?.id && roughCutVersionMatches(run, scope)
    && !conflicts(record.project_id, scope.projectId)
    && !conflicts(record.episode_id, scope.episodeId)
    && !conflicts(record.rough_cut_run_id, run.id)
    && !conflicts(record.aspect_version_id, scope.aspectVersionId));
}

export function roughCutDavinciRunning(record) {
  return Boolean(record && activeDavinciStatuses.has(record.status));
}

/** Execution success is not a director approval. Review evidence has its own
 * explicit stage/status, and a rejected review must never look green/successful. */
export function roughCutDavinciPresentation(record, { known = false, submitting = false } = {}) {
  const status = id(record?.status);
  const stage = id(record?.stage);
  const review = id(record?.review_status).toLowerCase();
  const present = (kind, tone, headline, buttonLabel, disabledReason, reviewStatus = "unknown", canImport = false) => ({
    kind, tone, headline, buttonLabel, disabledReason, canImport, reviewStatus,
    running: kind === "running" || kind === "submitting",
  });
  if (stage === "review_rejected" || ["rejected", "不通过", "已驳回", "已拒绝"].includes(review)) {
    return present("review_rejected", "error", "Resolve 工程与时间线审核不通过", "DaVinci 审核不通过", "此版本已导入但审核不通过，请在原任务中心查看审核意见；不会重复导入。", "rejected");
  }
  if (stage === "review_approved" || ["approved", "已通过"].includes(review)) {
    return present("review_approved", "success", "Resolve 工程与时间线已生成并通过审核", "DaVinci 审核已通过", "此版本已导入并通过审核，不重复导入。", "approved");
  }
  if (submitting) {
    return present("submitting", "running", "正在预检并提交 DaVinci 导入", "DaVinci 提交中", "正在提交 DaVinci 导入，请等待回执。");
  }
  if (status === "preflight_failed" && !record?.id) {
    return present("preflight_failed", "warning", "DaVinci 预检未通过，尚未创建导入任务", "重新预检并导入 DaVinci", "", "unknown", true);
  }
  if (status === "failed") {
    return record?.id
      ? present("failed", "error", "导入失败，请在持久任务中心查看原因并重试", "DaVinci 导入失败", "已有持久任务失败，请在原任务中心查看原因并按原流程重试。")
      : present("submission_unknown", "warning", "DaVinci 提交结果未确认，请先刷新持久状态", "DaVinci 状态待确认", "尚未确认任务是否创建，请先刷新持久状态，避免重复导入。");
  }
  if (status === "submission_unknown") {
    return present("submission_unknown", "warning", "DaVinci 提交结果未确认，请先刷新持久状态", "DaVinci 状态待确认", "尚未确认任务是否创建，请先刷新持久状态，避免重复导入。");
  }
  // The backend projects pending review for every not-yet-reviewed task,
  // including queued/running work. It is not evidence that import has finished.
  if (roughCutDavinciRunning(record)) {
    const progress = Number(record.progress);
    const percent = Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0;
    return present("running", "running", "正在由导演台调用本地 DaVinci Resolve", `DaVinci 处理中 ${percent}%`, "DaVinci 任务正在运行，请等待结果；状态刷新不会重复导入。");
  }
  if (status === "cancelled" || status === "canceled") {
    return present("cancelled", "warning", "DaVinci 导入任务已取消", "DaVinci 已取消", "已有持久任务已取消，请在原任务中心查看并按原流程处理。");
  }
  if (status === "awaiting_review" || stage === "awaiting_review"
    || (status === "succeeded" && ["pending", "awaiting_review", "待审核"].includes(review))) {
    return present("awaiting_review", "warning", "Resolve 工程与时间线已生成，等待导演审核", "DaVinci 待导演审核", "此版本已导入，等待导演审核，不重复导入。", "pending");
  }
  if (status === "succeeded") {
    return present("imported", "warning", "Resolve 工程与时间线已完成导入，审核结果未确认", "DaVinci 已导入 · 审核待确认", "执行成功不等于审核通过，请刷新或在原任务中心核对审核结果，不重复导入。");
  }
  if (record || !known) {
    return present("unknown", "warning", "DaVinci 持久状态尚未确认", "DaVinci 状态待刷新", "当前数据未提供可确认的持久导入状态，请刷新后再操作；不能据此判断未导入。");
  }
  return present("not_imported", "neutral", "此粗剪版本尚未导入 DaVinci", "导入 DaVinci", "", "unknown", true);
}

const timestamp = (record) => Date.parse(record?.updated_at || record?.created_at || "") || 0;
export function selectRoughCutDavinciState(run, local, scope) {
  if (!roughCutVersionMatches(run, scope)) return null;
  const saved = roughCutDavinciRecordMatches(run.davinci_import, run, scope) ? run.davinci_import : null;
  const recent = local && (!local.id || roughCutDavinciRecordMatches(local, run, scope)) ? local : null;
  if (!saved) return recent;
  if (!recent) return saved;
  const readAfterProjection = recent.id && recent._projection === saved;
  const latest = recent.id && (readAfterProjection || timestamp(recent) > timestamp(saved)) ? recent : saved;
  return recent.id === latest.id && recent.read_error && (latest === recent || readAfterProjection)
    ? { ...latest, read_error: recent.read_error } : latest;
}

// Resume only existing NLE records. I/O and timers are injected; no create, launch,
// preflight or model operation is available here. Each run gets one serial reader.
export function createRoughCutDavinciReader({
  schedule = (fn, delay) => setTimeout(fn, delay),
  cancel = (timer) => clearTimeout(timer),
  pollIntervalMs = 1500,
  retryBaseMs = 1500,
  retryMaxMs = 30000,
} = {}) {
  const entries = new Map();
  let activeScope = "";
  const keyOf = (scope) => JSON.stringify([scope.projectId || "", scope.episodeId || "", scope.aspectVersionId || ""]);
  const stop = (runId) => { const entry = entries.get(runId); if (entry?.timer != null) cancel(entry.timer); entries.delete(runId); };
  const dispose = () => { for (const runId of entries.keys()) stop(runId); activeScope = ""; };
  const refresh = (runId) => {
    const entry = entries.get(runId);
    if (!entry) return false;
    if (entry.timer != null) cancel(entry.timer);
    entry.timer = null;
    entry.failures = 0;
    if (entry.inFlight) entry.refreshRequested = true;
    else void entry.tick();
    return true;
  };
  const reader = {
    setScope(scope) { const key = keyOf(scope); if (key !== activeScope) { dispose(); activeScope = key; } return key; },
    isScope(scope) { return keyOf(scope) === activeScope; },
    stop,
    dispose,
    refresh,
    restart(scope, run, exportId, read, onResult, onError) {
      if (!reader.isScope(scope) || !roughCutVersionMatches(run, scope)) return false;
      if (entries.get(run.id)?.exportId === exportId) return refresh(run.id);
      reader.follow(scope, run, exportId, read, onResult, onError);
      return entries.has(run.id);
    },
    follow(scope, run, exportId, read, onResult, onError) {
      const key = keyOf(scope);
      if (key !== activeScope || !exportId || !roughCutVersionMatches(run, scope)) return;
      const existing = entries.get(run.id);
      if (existing?.exportId === exportId) return;
      stop(run.id);
      const entry = { exportId, timer: null, inFlight: false, refreshRequested: false, failures: 0, tick: null };
      entries.set(run.id, entry);
      const current = () => activeScope === key && entries.get(run.id) === entry;
      const tick = async () => {
        if (!current() || entry.inFlight) return;
        entry.timer = null;
        entry.inFlight = true;
        let delay = null;
        try {
          const result = await read(exportId);
          if (!current()) return;
          if (result?.id !== exportId || !roughCutDavinciRecordMatches(result, run, scope)) {
            const error = new Error("DaVinci 状态归属不匹配，已停止自动读取；请刷新持久状态后重试");
            error.code = "DAVINCI_RECORD_SCOPE_MISMATCH";
            throw error;
          }
          entry.failures = 0;
          onResult(result);
          if (!current()) return;
          if (roughCutDavinciRunning(result)) delay = pollIntervalMs;
          else stop(run.id);
        } catch (error) {
          if (!current()) return;
          const retrying = error?.name !== "AbortError" && error?.code !== "DAVINCI_RECORD_SCOPE_MISMATCH";
          entry.failures += 1;
          if (retrying) delay = Math.min(retryMaxMs, retryBaseMs * (2 ** Math.min(20, entry.failures - 1)));
          else stop(run.id);
          onError?.(error, { retrying, retryInMs: retrying ? delay : 0, attempt: entry.failures });
        } finally {
          entry.inFlight = false;
          if (current() && delay != null) {
            const wait = entry.refreshRequested ? 0 : delay;
            entry.refreshRequested = false;
            entry.timer = schedule(tick, wait);
          }
        }
      };
      entry.tick = tick;
      void tick();
    },
  };
  return reader;
}
