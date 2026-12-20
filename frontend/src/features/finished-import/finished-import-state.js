const ACTIVE_STATUSES = new Set(["queued", "preparing", "processing", "running", "retrying", "cancel_requested"]);
import { assertFinishedImportRecordScope, assertFinishedImportTaskScope, validateFinishedImportEnqueueReceipt, finishedImportStatusIsNewer } from "./finished-import-source-scope.js";
export { finishedErrorDisplay } from "./finished-error-display.js";
const SUCCESS_STATUSES = new Set(["succeeded", "completed", "completed_needs_review", "completed_needs_director"]);

export function inferFinishedImportTitle(originalText = "", storyboardText = "") {
  const lines = `${originalText}\n${storyboardText}`.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 30);
  for (const line of lines) {
    const labelled = line.match(/^(?:\*\*)?(?:项目名称|项目名|剧名|片名|作品名称|标题)(?:\*\*)?\s*[：:]\s*(.+)$/);
    const quoted = line.match(/^#*\s*《([^》\n]{1,80})》(?:\s*(?:成品稿|分镜稿|分镜脚本|剧本|第.+集))?\s*$/);
    const heading = line.match(/^#{1,2}\s+(.{1,60})$/);
    const title = labelled?.[1] || quoted?.[1] || heading?.[1];
    if (title && (labelled || !/^(?:(?:场景|镜头|分镜)\s*[\d一二三四五六七八九十]|第[\d一二三四五六七八九十]+场)/.test(title))) return title.replace(/^《|》$/g, "").trim();
  }
  return "";
}

export function finishedImportPayload(form = {}) {
  if (!String(form.original_text || "").trim()) throw new Error("请粘贴剧本原文。");
  if (!String(form.storyboard_text || "").trim()) throw new Error("请粘贴已确认的成品分镜稿。");
  return {
    title: String(form.title || "").trim(),
    original_text: String(form.original_text),
    storyboard_text: String(form.storyboard_text),
    director_requirements: String(form.director_requirements || ""),
    aspect_ratio: form.aspect_ratio || "16:9",
  };
}

export const finishedImportFingerprint = (payload) => JSON.stringify(finishedImportPayload(payload));
export const isFinishedImportTaskActive = (task) => ACTIVE_STATUSES.has(String(task?.status || ""));
export const isFinishedImportTaskSuccessful = (task) => SUCCESS_STATUSES.has(String(task?.status || ""));
export const finishedImportIssueText = (issue) => typeof issue === "string" ? issue : issue?.message || issue?.reason || JSON.stringify(issue);
const REQUEST_STORAGE_KEY = "director-finished-import-request-v1";
const EXTRACTION_STORAGE_KEY = "director-finished-extraction-request-v1:";

export function finishedImportExtractionRequest(record, key) {
  return { project_id: record.project_id, episode_id: record.episode_id, import_id: record.import_id,
    expected_import_revision: record.revision, idempotency_key: key, previous_task_id: finishedImportTask(record)?.id || "", outcome: "posting" };
}

export function storeFinishedImportExtractionRequest(request, storage) {
  const { project_id, episode_id, import_id, expected_import_revision, idempotency_key, previous_task_id, outcome, task_id, import_revision, task_revision } = request;
  try { storage?.setItem(`${EXTRACTION_STORAGE_KEY}${encodeURIComponent(project_id)}`, JSON.stringify({ project_id, episode_id, import_id, expected_import_revision, idempotency_key, previous_task_id, outcome, task_id, import_revision, task_revision })); } catch { /* Optional, never store source text or credentials. */ }
}

export function readFinishedImportExtractionRequest(record, storage) {
  try {
    const request = JSON.parse(storage?.getItem(`${EXTRACTION_STORAGE_KEY}${encodeURIComponent(record.project_id)}`) || "null");
    if (request?.project_id === record.project_id && request.episode_id === record.episode_id && request.import_id === record.import_id
      && Number.isInteger(request.expected_import_revision) && request.expected_import_revision >= 1 && typeof request.idempotency_key === "string"
      && ["posting", "unknown", "received", "confirmed", "rejected"].includes(request.outcome)) return request;
  } catch { /* A malformed local journal never authorizes a POST. */ }
  return null;
}

// Only hashes and an opaque request key survive reload, never script contents.
export function finishedImportRequestKey(previewHash, storage, createKey) {
  try {
    const previous = JSON.parse(storage?.getItem(REQUEST_STORAGE_KEY) || "null");
    if (previous?.preview_hash === previewHash && previous?.key) return previous.key;
  } catch { /* Storage is optional; the in-memory guard still prevents reentry. */ }
  const key = createKey();
  try { storage?.setItem(REQUEST_STORAGE_KEY, JSON.stringify({ preview_hash: previewHash, key })); } catch { /* Optional. */ }
  return key;
}

export function clearFinishedImportRequestKey(storage) {
  try { storage?.removeItem(REQUEST_STORAGE_KEY); } catch { /* Optional. */ }
}

export function finishedImportTask(snapshot) {
  return snapshot?.extraction_task || snapshot?.task || snapshot?.project_bible_task || null;
}

export function finishedImportSourceIsStale(snapshot) {
  const task = finishedImportTask(snapshot);
  const status = String(snapshot?.extraction_status || task?.status || "");
  if (status === "source_stale" || task?.stage === "finished_import_source_stale"
    || task?.error_code === "FINISHED_IMPORT_SOURCE_STALE") return true;
  // Before the first publication receipt, source_current is also false. Only
  // an ended result with a real rejection reason establishes stale source here.
  const hasReason = Boolean(String(finishedImportIssueText(snapshot?.extraction_error || "")).trim());
  const hasEndedResult = status === "awaiting_review" || status === "approved" || SUCCESS_STATUSES.has(status);
  return snapshot?.source_current === false && hasReason && hasEndedResult;
}

export function finishedImportTaskError(snapshot) {
  if (finishedImportSourceIsStale(snapshot)) {
    return finishedImportIssueText(snapshot.extraction_error || "成品稿来源已变化，请刷新后重新提取；已保存原稿与分镜保留。");
  }
  const task = finishedImportTask(snapshot);
  if (!["failed", "cancelled", "interrupted", "stopped"].includes(String(task?.status || snapshot?.extraction_status || ""))) return "";
  const error = task?.error_message || task?.error || snapshot?.extraction_error || snapshot?.error;
  return error ? finishedImportIssueText(error) : task?.status === "cancelled" ? "总纲提取已取消；已导入原稿仍保留。" : "总纲提取未完成，请查看任务详情。";
}

export function isFinishedImportResultReady(snapshot) {
  if (snapshot?.submission_pending || isFinishedImportTaskActive(finishedImportTask(snapshot))) return false;
  if (snapshot?.candidate?.task_id && snapshot.candidate.task_id !== finishedImportTask(snapshot)?.id) return false;
  if (finishedImportSourceIsStale(snapshot)) return false;
  if (typeof snapshot?.result_ready === "boolean") return snapshot.result_ready;
  return isFinishedImportTaskSuccessful(finishedImportTask(snapshot));
}

// A saved historical approval is not proof that the current extraction is
// approved. The dedicated DTO scopes its nested candidate/approval through the
// top-level import and the real task; those nested objects have no P/E/import.
export function isFinishedImportApprovalCurrent(snapshot, expectedScope = snapshot) {
  const task = finishedImportTask(snapshot), candidate = snapshot?.candidate, approval = snapshot?.approved;
  const hasId = (value) => typeof value === "string" && value.length > 0;
  if (snapshot?.contract_version !== "finished-production-view.v1" || snapshot.workflow_source !== "finished_import"
    || snapshot.submission_pending || snapshot.submission_unknown || snapshot.extraction_status !== "succeeded"
    || task?.status !== "succeeded" || snapshot.result_ready !== true || snapshot.source_current !== true
    || candidate?.status !== "approved" || candidate.approved !== true || approval?.source_current !== true
    || !hasId(candidate.id) || !hasId(approval.id) || !hasId(task.id) || candidate.task_id !== task.id
    || approval.candidate_id !== candidate.id || (snapshot.extraction_task_id && snapshot.extraction_task_id !== task.id)) return false;
  for (const key of ["project_id", "episode_id", "import_id", "source_bundle_hash"]) {
    if (!hasId(snapshot[key]) || snapshot[key] !== expectedScope?.[key]) return false;
  }
  if (candidate.source_bundle_hash !== snapshot.source_bundle_hash || approval.source_bundle_hash !== snapshot.source_bundle_hash) return false;
  try { assertFinishedImportTaskScope(task, snapshot); } catch { return false; }
  return true;
}

export function finishedImportStatusMessage(snapshot, expectedScope = snapshot) {
  if (snapshot?.submission_unknown) return "提取提交结果未知，正在只读恢复回执；不会重复提交。";
  if (snapshot?.submission_pending && !isFinishedImportTaskActive(finishedImportTask(snapshot))) return "已收到真实任务回执，等待当前状态核验；不会重复提交。";
  const task = finishedImportTask(snapshot);
  const status = String(snapshot?.extraction_status || task?.status || "");
  if (finishedImportSourceIsStale(snapshot)) return "成品稿来源已变化，当前提取结果不可确认；请查看原因并刷新后重新提取。";
  if (status === "needs_director") return "人物身份有待确认项，请到制作总纲页处理，再继续提取。";
  if (status === "cancel_requested" || task?.status === "cancel_requested" || task?.stage === "local_cancel_requested") return "已请求取消，正在等待安全检查点停止；已导入原稿保留。";
  if (status === "failed" || task?.status === "failed") return "本次提取失败，已导入原文与分镜保留；处理问题后可重新提取。";
  if (status === "cancelled" || task?.status === "cancelled") return "提取已取消，已导入原文与分镜保留。";
  if (status === "interrupted" || task?.status === "interrupted") return "提取已中断，已导入原文与分镜保留；可刷新状态后继续。";
  if (status === "source_stale" || task?.stage === "finished_import_source_stale") return "成品稿来源已变化，当前结果不可直接确认；请刷新后重新提取。";
  if (isFinishedImportResultReady(snapshot)) return isFinishedImportApprovalCurrent(snapshot, expectedScope) ? "制作总纲与资产蓝图已由导演确认。" : "制作总纲与资产蓝图已提取，等待导演审阅。";
  if (isFinishedImportTaskActive(task)) return "正在提取制作总纲与资产蓝图；原文和成品分镜保持不变。";
  if (status === "not_started") return "成品稿已保存，尚未完成制作总纲与资产蓝图提取。";
  return "等待真实提取回执；可刷新状态，不会自动重复调用模型。";
}

// Use only the returned task state; requesting cancellation is not proof that
// it has already stopped. Keep the rest of the server snapshot intact.
export function finishedImportWithTaskReceipt(snapshot, receipt) {
  if (!receipt || !receipt.status) return snapshot;
  return { ...snapshot, extraction_task: receipt, extraction_status: receipt.status };
}

export function compactFinishedImportResult(snapshot) {
  const compact = snapshot?.compact_bible || {};
  const groups = compact.assets?.groups || compact.assets || {};
  return {
    summary: compact.summary || {},
    assets: { characters: groups.characters || [], locations: groups.locations || [], props: groups.props || [] },
    questions: (compact.director_questions || []).map((item) => typeof item === "string" ? item : item?.question || "").filter(Boolean),
    ready: isFinishedImportResultReady(snapshot),
    canApprove: compact.can_approve === true,
    approved: compact.approved === true,
    bibleRevision: compact.bible_revision ?? snapshot?.bible_revision,
    profileRevision: compact.profile_revision ?? snapshot?.profile_revision ?? null,
    episodeId: compact.episode_id || snapshot?.episode_id || "",
  };
}

// Presentation excerpts only. Never pass these values to a save/approve request.
export function finishedImportExcerpt(value, limit = 220, firstSentence = false) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const sentence = firstSentence ? text.match(/^.*?[。！？]/)?.[0] || text : text;
  const characters = Array.from(sentence);
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}…` : sentence;
}

export function finishedImportApprovalPayload(snapshot, imported) {
  const result = compactFinishedImportResult(snapshot);
  if (!result.ready) throw new Error("提取结果尚未就绪，请先刷新状态。");
  if (result.questions.length) throw new Error("请先处理列出的导演问题，再确认提取结果。");
  if (!result.canApprove) throw new Error("当前结果尚未通过现有总纲校验，请进入高级详情处理提示。");
  if (!Number.isInteger(result.bibleRevision) || result.bibleRevision < 1) throw new Error("总纲版本回执缺失，请刷新状态后再确认。");
  const episodeId = result.episodeId || imported?.episode_id;
  if (!episodeId) throw new Error("当前导入记录缺少剧集范围，不能确认。");
  return { episode_id: episodeId, expected_revision: result.bibleRevision, expected_episode_revision: result.profileRevision, approved_by: "导演" };
}

// Import is a local transaction. Cancellation never aborts its response and hides
// an unknown outcome; it prevents the next model task and keeps the saved project.
// Leaving a view is different: it prevents a not-yet-submitted next step, but
// never cancels an already submitted task without the director's cancellation.
export async function importConfirmedFinishedDraft({ client, payload, preview, idempotencyKey, isCancelled, isCurrent, onImported, onReceipt, onRequest, getStatus, storage }) {
  if (!preview?.can_import || !preview.preview_hash) throw new Error("请先处理结构预览中的导入阻塞项。");
  const imported = await client.importFinishedDraft({
    ...payload,
    confirmed_finished: true,
    preview_hash: preview.preview_hash,
    idempotency_key: idempotencyKey,
  });
  onImported?.(imported);
  if (isCancelled?.() || isCurrent?.() === false) return { imported, extraction: null };
  const extractionKey = `${idempotencyKey}:extract`;
  const savedRequest = readFinishedImportExtractionRequest(imported, storage);
  const recoverOnly = savedRequest && (["posting", "unknown", "received"].includes(savedRequest.outcome) || savedRequest.idempotency_key === extractionKey);
  const request = recoverOnly ? savedRequest : finishedImportExtractionRequest(imported, extractionKey);
  const result = await submitFinishedImportExtraction({ client, imported, request, submit: !recoverOnly, isCancelled, isCurrent, onReceipt, onRequest, getStatus, storage });
  return { imported, ...result };
}

function taskProjection(record, task, revision, unknown = false) {
  const { candidate: _candidate, approved: _approved, compact_bible: _compact, bible_task: _child, ...base } = record;
  return { ...base, revision, extraction_task_id: task?.id || record.extraction_task_id || finishedImportTask(record)?.id || "", extraction_task: task || finishedImportTask(record), extraction_status: task?.status || record.extraction_status || "not_started",
    extraction_error: "", result_ready: false, source_current: false, submission_pending: true, submission_unknown: unknown };
}

// The POST acknowledges a provider task, not a saved production result. Publish
// only its scoped real task while independently recovering canonical status.
export async function submitFinishedImportExtraction({ client, imported, request, submit = false, isCancelled, isCurrent, onReceipt, onRequest, getStatus, storage }) {
  assertFinishedImportRecordScope(imported, request.project_id, request);
  const knownTask = finishedImportTask(imported)?.id === request.task_id ? finishedImportTask(imported) : null;
  let projection = taskProjection(imported, knownTask, knownTask ? request.import_revision : imported.revision, !knownTask), warning = "";
  const remember = () => { storeFinishedImportExtractionRequest(request, storage); onRequest?.(request); };
  const publish = (value) => { if (isCurrent?.() !== false) onReceipt?.(value, { projection: true }); };
  let allowCancel = true;
  let cancellationSent = false;
  let requestedTaskId = request.task_id;
  if (!["posting", "unknown", "received"].includes(request.outcome)) request.outcome = submit ? "posting" : request.task_id ? "received" : "unknown";
  if (request.outcome === "posting" && !submit) { request.outcome = "unknown"; remember(); }
  if (request.outcome === "posting" && submit) {
    remember();
    let raw;
    try {
      raw = await client.startFinishedImportExtraction(imported.project_id, { episode_id: imported.episode_id,
        expected_import_revision: request.expected_import_revision, idempotency_key: request.idempotency_key });
    } catch (failure) {
      request.outcome = failure.status >= 400 && failure.status < 500 && failure.status !== 408 ? "rejected" : "unknown";
      warning = `提取提交未取得可核验回执：${failure.message}`;
      remember();
    }
    if (raw) {
      try {
        validateFinishedImportEnqueueReceipt(raw, imported, request);
        Object.assign(request, { outcome: "received", task_id: raw.task.id, import_revision: raw.import_revision, task_revision: raw.task.revision });
        requestedTaskId = raw.task.id;
        projection = taskProjection(imported, raw.task, raw.import_revision);
        remember();
      } catch (failure) {
        request.outcome = "unknown"; allowCancel = false; warning = failure.message; remember();
      }
    } else if (!warning) { request.outcome = "unknown"; warning = "提取提交未返回任务回执，将只读恢复，不重复提交。"; remember(); }
    if (request.outcome === "rejected") projection = { ...imported, submission_pending: false, submission_unknown: false };
    publish(projection);
  }
  if (allowCancel && isCancelled?.() && projection.extraction_task?.id === request.task_id && request.task_id) {
    assertFinishedImportTaskScope(projection.extraction_task, imported);
    const receipt = await client.cancelProviderTask(request.task_id);
    if (receipt?.id !== request.task_id) throw new Error("取消回执不属于本次真实任务，未覆盖进度。");
    assertFinishedImportTaskScope(receipt, imported);
    cancellationSent = true;
    const cancelled = finishedImportWithTaskReceipt(projection, receipt);
    if (finishedImportStatusIsNewer(cancelled, projection)) { projection = cancelled; publish(projection); }
  }
  if (isCurrent?.() === false) return { extraction: projection, warning, request };
  try {
    const next = await (getStatus ? getStatus() : client.getFinishedImportStatus(imported.project_id));
    if (isCurrent?.() === false) return { extraction: projection, warning, request };
    if (!next) throw new Error("尚未读取到属于本次请求的当前任务回执。");
    assertFinishedImportRecordScope(next, imported.project_id, imported);
    if (!finishedImportStatusIsNewer(next, projection, request)) throw new Error("状态回包较旧或未证明本次任务，已保留排队回执。");
    const task = finishedImportTask(next);
    if (request.outcome !== "rejected") {
      Object.assign(request, { outcome: "confirmed", task_id: task.id, import_revision: next.revision, task_revision: task.revision }); remember();
    }
    if (allowCancel && isCancelled?.() && !cancellationSent && task?.id) {
      if (requestedTaskId && task.id !== requestedTaskId) return { extraction: next, warning: "当前已切换到另一真实任务，本次取消未应用到新任务。", request };
      assertFinishedImportTaskScope(task, next);
      const receipt = await client.cancelProviderTask(task.id);
      if (receipt?.id !== task.id) throw new Error("取消回执不属于恢复的真实任务，未覆盖进度。");
      assertFinishedImportTaskScope(receipt, next);
      const cancelled = finishedImportWithTaskReceipt(next, receipt);
      return { extraction: finishedImportStatusIsNewer(cancelled, next) ? cancelled : next, warning, request };
    }
    return { extraction: { ...next, submission_pending: false, submission_unknown: false }, warning: request.outcome === "confirmed" ? "" : warning, request };
  } catch (failure) {
    warning = [warning, `状态恢复未完成：${failure.message}；只读取回执，不重复提交。`].filter(Boolean).join("；");
    return { extraction: projection, warning, request };
  }
}
