import { selectArchiveDeliveries } from "./postproduction-scope.js";

const text = (value) => typeof value === "string" ? value.trim() : "";
const list = (value) => Array.isArray(value) ? value : [];
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const jsonObject = (value) => {
  if (typeof value !== "string") return object(value);
  try { return object(JSON.parse(value)); } catch { return {}; }
};
const metadataOf = (delivery) => {
  const metadata = jsonObject(delivery?.metadata);
  return Object.keys(metadata).length ? metadata : jsonObject(delivery?.metadata_json);
};
const count = (value) => {
  if ((typeof value !== "number" && typeof value !== "string") || value === "") return null;
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
};
const recordedCount = (value) => value === null ? "未记录" : String(value);
const parsedTime = (value) => typeof value === "number" ? value : Date.parse(text(value));
const newestFirst = (left, right) => {
  const leftTime = parsedTime(left?.created_at);
  const rightTime = parsedTime(right?.created_at);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return rightTime - leftTime;
  if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) return Number.isFinite(leftTime) ? -1 : 1;
  return text(right?.id).localeCompare(text(left?.id));
};

/** A project must be explicitly proved, even when this array came from a scoped
 * request. Reuse the established disjoint episode/project archive selector. */
export function filterArchiveDeliveries(deliveries, { projectId = "", scope = "episode", episodeId = "" } = {}) {
  const scoped = selectArchiveDeliveries(deliveries, { scope, episodeId });
  const project = text(projectId);
  if (!project) return [];
  return scoped.filter((delivery) => {
    if (!text(delivery?.id) || text(delivery?.project_id) !== project) return false;
    const metadata = metadataOf(delivery);
    if (text(metadata.project_id) && text(metadata.project_id) !== project) return false;
    if (text(metadata.episode_id) && text(metadata.episode_id) !== text(delivery.episode_id)) return false;
    return true;
  }).sort(newestFirst);
}

const find = (records, id) => text(id) ? list(records).find((item) => text(item?.id) === text(id)) : null;
const numberLabel = (value, prefix, suffix = "") => count(value) === null ? "" : `${prefix}${count(value)}${suffix}`;
const issueDescription = (value, context, index) => {
  const issue = object(value);
  const code = text(issue.code);
  const message = text(typeof value === "string" ? value : issue.message) || text(issue.msg) || "未提供具体说明";
  const media = find(context.media, issue.media_id);
  const shotId = text(issue.shot_id) || text(media?.shot_id);
  const shot = find(context.shots, shotId);
  const sceneId = text(issue.scene_id) || text(shot?.scene_id) || text(media?.scene_id);
  const scene = find(context.scenes, sceneId);
  const episodeId = text(issue.episode_id) || text(shot?.episode_id) || text(scene?.episode_id) || text(media?.episode_id);
  const episode = find(context.episodes, episodeId);
  const entityGroups = [["characters", "角色", "character-design"], ["locations", "场景", "scene-design"], ["props", "道具", "prop-design"]];
  const entityGroup = entityGroups.find(([key]) => find(context[key], issue.entity_id));
  const entity = entityGroup && find(context[entityGroup[0]], issue.entity_id);
  const labels = [];
  if (episodeId) labels.push(numberLabel(episode?.episode_no, "第", "集") || "当前剧集");
  if (sceneId) labels.push(numberLabel(scene?.scene_no, "场景") || "当前场景");
  if (shotId) labels.push(numberLabel(shot?.shot_no, "镜头") || "当前镜头");
  if (entity) labels.push(text(entity.name) ? `${entityGroup[1]} ${text(entity.name)}` : `当前${entityGroup[1]}`);
  else if (text(issue.entity_id) && !text(issue.name)) labels.push("当前资产");
  if (text(issue.name) && !labels.some((label) => label.includes(text(issue.name)))) labels.push(text(issue.name));
  if (text(issue.media_id) && !text(issue.name)) labels.push(text(media?.name) ? `素材 ${text(media.name)}` : "当前素材");
  if (text(issue.asset_version_id) && !text(issue.name)) labels.push("当前资产版本");
  if (text(issue.nle_export_id) && !text(issue.name)) labels.push("当前达芬奇任务");
  const objectLabel = labels.join(" · ");
  const technicalDetails = [
    ["错误代码", code], ["剧集 ID", episodeId], ["场景 ID", sceneId], ["镜头 ID", shotId],
    ["对象 ID", text(issue.entity_id)], ["素材 ID", text(issue.media_id)],
    ["资产版本 ID", text(issue.asset_version_id)], ["达芬奇任务 ID", text(issue.nle_export_id)],
  ].filter(([, value]) => value).map(([label, value]) => `${label}：${value}`);
  let stageId = "";
  if (code === "final-script") stageId = "script-final";
  else if (code === "rough-cut-master" || code.startsWith("nle-")) stageId = "rough-cut";
  else if (code.startsWith("approved-main-image")) stageId = "image-production";
  else if (code.startsWith("approved-main-video")) stageId = "video-production";
  else if (entityGroup) stageId = entityGroup[2];
  return {
    key: `${code || "issue"}-${index}`, code, message, objectLabel, stageId,
    episodeId, shotId, technicalDetails,
    text: objectLabel ? `${objectLabel}：${message}` : message,
  };
};
const issuesOf = (values, context) => list(values).map((value, index) => issueDescription(value, object(context), index));

/** Retain the backend's precise issues. Do not stringify objects into the UI or
 * turn a transport error into an invented preflight failure. */
export function parseArchiveFailure(error, context = {}) {
  const detail = error?.payload?.detail;
  const record = object(detail);
  return {
    message: text(record.message) || text(detail) || text(error?.message) || "归档结果未确认，请先刷新交付记录",
    code: text(record.code),
    blockers: issuesOf(record.blockers, context),
    warnings: issuesOf(record.warnings, context),
  };
}

const sizeLabel = (bytes) => {
  if (bytes === null) return "未记录";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

/** Only this delivery's persisted metadata may describe its frozen contents.
 * In particular, current project prompts and archive_version are not counts of
 * historical prompt records or a business snapshot sequence. */
export function describeArchiveDelivery(delivery, context = {}) {
  const metadata = metadataOf(delivery);
  const preflight = object(metadata.preflight);
  const integrity = object(metadata.zip_integrity);
  const blockers = issuesOf(preflight.blockers, context);
  const warnings = issuesOf(preflight.warnings, context);
  const status = text(delivery?.status) || "未记录";
  const mediaCount = count(metadata.media_count);
  const designAssetCount = count(metadata.design_and_nle_asset_count);
  const promptCount = count(metadata.prompt_count);
  const fileCount = count(integrity.file_count);
  const sizeBytes = count(integrity.size_bytes);
  const integrityValue = text(integrity.integrity);
  const integrityFailed = ["failed", "error", "corrupt", "invalid"].includes(integrityValue);
  const integrityLabel = integrityValue === "ok" ? "已通过" : integrityFailed ? "未通过" : integrityValue ? "状态未识别" : "未记录";
  const preflightLabel = blockers.length || preflight.ok === false ? "未通过" : preflight.ok === true ? "已通过" : "未记录";
  const statusTone = blockers.length || preflight.ok === false || integrityFailed || /失败|驳回|不通过/.test(status)
    ? "error" : warnings.length || /待处理|缺件|警告|待审核/.test(status)
      ? "warning" : status === "已完成" ? "success" : "neutral";
  return {
    id: text(delivery?.id), status, statusTone,
    generatedAt: text(metadata.generated_at) || text(delivery?.created_at) || "未记录",
    formatVersion: count(metadata.archive_version) === null ? "未记录" : String(count(metadata.archive_version)),
    mediaCount, designAssetCount, promptCount,
    zip: { integrity: integrityValue, integrityLabel, fileCount, sizeBytes, sizeLabel: sizeLabel(sizeBytes), sha256: text(integrity.sha256) || "未记录" },
    metrics: [
      { label: "媒体快照", value: recordedCount(mediaCount) },
      { label: "设计 / NLE 资产快照", value: recordedCount(designAssetCount) },
      { label: "提示词快照", value: recordedCount(promptCount) },
      { label: "ZIP 文件数", value: recordedCount(fileCount) },
      { label: "ZIP 大小", value: sizeLabel(sizeBytes) },
    ],
    preflightLabel,
    blockerLabel: Array.isArray(preflight.blockers) ? blockers.length ? `${blockers.length} 项` : "无阻断项" : "未记录",
    warningLabel: Array.isArray(preflight.warnings) ? warnings.length ? `${warnings.length} 项` : "无警告" : "未记录",
    blockers, warnings,
  };
}

/** Read-only evidence: a newly observed, same-scope delivery, not proof that a
 * particular POST succeeded (the backend has no archive request id). Require a
 * captured baseline and start time; never mistake an initial load for recovery. */
export function findRecoveredArchiveDelivery(deliveries, { beforeIds, startedAt, ...scope } = {}) {
  const start = parsedTime(startedAt);
  if (!Array.isArray(beforeIds) || !Number.isFinite(start)) return null;
  const before = new Set(beforeIds.map(text).filter(Boolean));
  // Backend now() deliberately records whole seconds.
  const earliest = Math.floor(start / 1000) * 1000;
  return filterArchiveDeliveries(deliveries, scope).find((delivery) => {
    const created = parsedTime(delivery.created_at);
    return !before.has(text(delivery.id)) && Number.isFinite(created) && created >= earliest;
  }) || null;
}
