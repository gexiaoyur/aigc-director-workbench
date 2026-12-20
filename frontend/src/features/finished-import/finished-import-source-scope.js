const SOURCE_TYPES = ["original_script", "finished_storyboard", "director_requirements"];

const hasId = (value) => typeof value === "string" && value.length > 0;
const sameIdentity = (left, right) => ["project_id", "episode_id", "import_id"].every((key) => !right?.[key] || left?.[key] === right[key]);

export function assertFinishedImportRecordScope(record, projectId, expected) {
  if (record?.status !== "imported" || !hasId(projectId) || record.project_id !== projectId
    || !hasId(record.episode_id) || !hasId(record.import_id) || !sameIdentity(record, expected)
    || !Number.isInteger(record.revision) || record.revision < 1) {
    throw new Error("成品稿回执范围不一致，不能显示其它项目或导入记录。");
  }
  return record;
}

export function assertFinishedImportTaskScope(task, record) {
  if (!hasId(task?.id) || !hasId(task?.status) || task.project_id !== record.project_id || task.episode_id !== record.episode_id
    || task.source_type !== "finished_import_bible" || task.source_id !== record.import_id || task.capability !== "finished_import_extract") {
    throw new Error("成品提取任务的项目、剧集或原稿来源不一致；未将该任务用于进度或取消。");
  }
  return task;
}

export function validateFinishedImportEnqueueReceipt(receipt, record, request) {
  if (receipt?.project_id !== record.project_id || receipt.episode_id !== record.episode_id
    || !Number.isInteger(receipt.import_revision) || receipt.import_revision < request.expected_import_revision
    || (receipt.reused === false && receipt.import_revision !== request.expected_import_revision + 1)) {
    throw new Error("提取排队回执的项目、剧集或导入版本不一致；将只读恢复，不重复提交。");
  }
  assertFinishedImportTaskScope(receipt.task, record);
  if (receipt.reused !== true && receipt.task.idempotency_key && receipt.task.idempotency_key !== `finished-extract:${record.project_id}:${request.idempotency_key}`) {
    throw new Error("排队任务的请求标识与本次幂等键不一致，将只读恢复。");
  }
  return receipt;
}

export function finishedImportStatusIsNewer(next, previous, request) {
  const task = next?.extraction_task;
  const oldTask = previous?.extraction_task;
  if (task) assertFinishedImportTaskScope(task, next);
  if (next.extraction_task_id && next.extraction_task_id !== task?.id) throw new Error("状态回执中的任务绑定不一致，请重新读取。");
  if (previous && next.revision < previous.revision) return false;
  if (request?.task_id && request.outcome !== "rejected") {
    if (next.revision < request.import_revision) return false;
    if (task?.id !== request.task_id && next.revision <= request.import_revision) return false;
    if (task?.id === request.task_id && Number.isInteger(request.task_revision)
      && (!Number.isInteger(task.revision) || task.revision < request.task_revision)) return false;
  }
  if (request && ["posting", "unknown", "received"].includes(request.outcome)) {
    if (request.task_id) {
      // A newer import-row version may legitimately belong to a newer task.
      if (task?.id !== request.task_id && next.revision <= request.import_revision) return false;
      assertFinishedImportTaskScope(task, next);
    } else {
      if (!task || task.idempotency_key !== `finished-extract:${next.project_id}:${request.idempotency_key}`
        || next.revision < request.expected_import_revision) return false;
      assertFinishedImportTaskScope(task, next);
    }
  }
  if (oldTask?.id && task?.id !== oldTask.id && previous && next.revision <= previous.revision) return false;
  if (task?.id === oldTask?.id) {
    if (["succeeded", "completed", "awaiting_review", "cancelled", "failed", "interrupted", "stopped"].includes(oldTask?.status)
      && ["queued", "preparing", "processing", "running", "retrying", "cancel_requested"].includes(task?.status)) return false;
    if (Number.isInteger(oldTask?.revision) && (!Number.isInteger(task.revision) || task.revision < oldTask.revision)) return false;
    if (!Number.isInteger(oldTask?.revision) && ["processing", "running"].includes(oldTask?.status) && task?.status === "queued") return false;
  }
  return true;
}

// Validate the explicit read contract. Never repair missing text with a draft,
// screenplay projection, excerpt, or a different project's cached source.
export function validateFinishedImportSources(value, projectId, expected, previous) {
  if (value?.contract_version !== "finished-import-sources.v1" || value.workflow_source !== "finished_import"
    || value.project_id !== projectId || !hasId(value.episode_id) || !hasId(value.import_id)
    || !sameIdentity(value, expected) || !Number.isInteger(value.import_revision) || value.import_revision < 1
    || !hasId(value.source_bundle_hash) || typeof value.title !== "string" || typeof value.aspect_ratio !== "string"
    || value.confirmed_finished !== true) {
    throw new Error("已保存原稿的来源合同或项目范围不一致，请重新读取。");
  }
  if (previous && sameIdentity(value, previous) && value.import_revision < previous.import_revision) {
    throw new Error("原稿接口返回了较旧版本，已读取内容未被覆盖。");
  }
  if (expected?.source_bundle_hash && expected.revision >= value.import_revision && value.source_bundle_hash !== expected.source_bundle_hash) {
    throw new Error("原稿来源版本与当前状态不一致，不能显示较旧的来源正文。");
  }
  for (const type of SOURCE_TYPES) {
    const source = value.sources?.[type];
    if (source?.source_type !== type || typeof source.text !== "string" || source.complete !== true || source.truncated !== false
      || !hasId(source.source_ref) || !hasId(source.version_ref) || !hasId(source.sha256)
      || !Number.isInteger(source.char_count) || source.char_count !== Array.from(source.text).length
      || (type !== "director_requirements" && !source.text.trim())) {
      throw new Error(`已保存${({ original_script: "剧本原文", finished_storyboard: "成品分镜", director_requirements: "导演要求" })[type]}缺失或不完整，不能用摘要替代。`);
    }
  }
  return value;
}

// Prop selection and write-session adoption are deliberately different. The
// parent changing "new" to the ID just saved must not invalidate that import's
// one-shot extraction chain. Every actual A/B/new selection invalidates reads.
export function createFinishedImportReadScope(initialProjectId = "") {
  let inputProjectId = String(initialProjectId || ""), projectId = inputProjectId, epoch = 0, active = true;
  const channels = new Map();
  const abortReads = () => { for (const read of channels.values()) read.controller.abort(); channels.clear(); };
  const scope = {
    get projectId() { return projectId; },
    get epoch() { return epoch; },
    select(nextId) {
      const next = String(nextId || "");
      if (next === inputProjectId) return false;
      if (!inputProjectId && next === projectId) { inputProjectId = next; return false; }
      abortReads(); epoch += 1; inputProjectId = next; projectId = next;
      return true;
    },
    session() { return { epoch }; },
    isSessionCurrent(token) { return active && token?.epoch === epoch; },
    adopt(nextId, token) {
      if (!scope.isSessionCurrent(token) || inputProjectId || !hasId(nextId)) return false;
      projectId = nextId; return true;
    },
    begin(channel) {
      channels.get(channel)?.controller.abort();
      const token = { channel, epoch, projectId, controller: new AbortController() };
      channels.set(channel, token); return token;
    },
    isCurrent(token) { return active && token?.epoch === epoch && token.projectId === projectId && channels.get(token.channel) === token; },
    cancel(token) { if (!token) return; token.controller.abort(); if (channels.get(token.channel) === token) channels.delete(token.channel); },
    mount() { active = true; },
    dispose() { active = false; abortReads(); },
  };
  return scope;
}

export async function copyFinishedImportSource(text, clipboard = globalThis.navigator?.clipboard) {
  if (!clipboard?.writeText) throw new Error("当前浏览器不支持直接复制，请在只读正文中全选复制。");
  // Pass the original API string, not textarea.value (which may normalize CRLF).
  await clipboard.writeText(text);
}
