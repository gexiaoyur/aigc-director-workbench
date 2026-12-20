// Explicit editing is separate from approval and from ordinary reference picks.
// Backend source resolution/file checks remain authoritative at every call.
import { imageMediaFrameTarget } from "./shot-image-frame-state.js";
const value = (input) => String(input || "").trim();
const pathKey = (input) => value(input).replace(/\\/g, "/").toLowerCase();

export function shotImageEditScope({ projectId, episodeId, sceneId, shotId, mediaType = "image" } = {}) {
  return JSON.stringify([projectId || "", episodeId || "", sceneId || "", shotId || "", mediaType]);
}

export function isNeedsReviewEditTarget(item, enabled = false) {
  return enabled && item?.media_type === "image" && item.role === "main" && item.review_status === "需复核"
    && Boolean(item.file_path) && !item.deleted_at && !item.missing && !item.is_deleted && item.selection !== "rejected";
}

export function isRejectedEditTarget(item, enabled = false) {
  return enabled === true && item?.media_type === "image" && item.role === "rejected" && item.review_status === "不通过"
    && Boolean(item.asset_id && item.asset_version_id && item.file_path) && imageMediaFrameTarget(item) === "first_frame"
    && !item.deleted_at && !item.missing && !item.is_deleted;
}

export function rejectedEditSourceSnapshotMatches(snapshot, media) {
  return isRejectedEditTarget(media, true) && snapshot?.contract_version === "shot-image-edit-source.v1"
    && snapshot.role === "edit_target" && snapshot.approval_scope === "edit_input_only"
    && snapshot.media_role === "rejected" && snapshot.review_status === "不通过"
    && snapshot.asset_version_role === "rejected" && snapshot.asset_review_status === "不通过"
    && snapshot.media_id === media.id && snapshot.asset_id === media.asset_id && snapshot.asset_version_id === media.asset_version_id
    && ["project_id", "episode_id", "scene_id", "shot_id"].every(field => media[field] && snapshot[field] === media[field])
    && pathKey(snapshot.file_path) === pathKey(media.file_path) && /^[a-f0-9]{64}$/i.test(snapshot.sha256 || "");
}

export function shotImageEditSourceOptions(media = [], scope = {}, { allowNeedsReviewMain = false, allowRejected = false } = {}) {
  const fields = [["project_id", scope.projectId], ["episode_id", scope.episodeId],
    ["scene_id", scope.sceneId], ["shot_id", scope.shotId]];
  if (fields.some(([, expected]) => !expected)) return [];
  return media.filter((item) => item?.id && item.media_type === "image" && item.file_path
    && fields.every(([field, expected]) => item[field] === expected)
    && !item.deleted_at && !item.missing && !item.is_deleted
    && (isRejectedEditTarget(item, allowRejected) || (!["rejected", "deleted"].includes(item.role)
      && item.selection !== "rejected"
      && (["待审核", "已通过"].includes(item.review_status) || isNeedsReviewEditTarget(item,allowNeedsReviewMain)))));
}

export function imageEditSourceSnapshot(prompt) {
  const snapshot = prompt?.metadata?.image_edit_source;
  return snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : null;
}

export function shotImageEditReferences(source, references = []) {
  const result = [], seen = new Set();
  for (const path of [source?.file_path, ...references]) {
    const normalized = pathKey(path);
    if (normalized && !seen.has(normalized)) {
      result.push(value(path));
      seen.add(normalized);
    }
  }
  return result;
}

export function shotImageIdentityReferences(prompt) {
  const source = imageEditSourceSnapshot(prompt);
  const references = Array.isArray(prompt?.references) ? prompt.references : [];
  return source?.file_path
    ? references.filter((path) => pathKey(path) !== pathKey(source.file_path))
    : references;
}

export function imagePromptReferenceSignature(prompt) {
  return JSON.stringify([prompt?.id || "", prompt?.version ?? null, prompt?.revision ?? null,
    prompt?.references || [], imageEditSourceSnapshot(prompt)?.media_id || ""]);
}

export function hydrateShotImagePromptReferences(state, { scope, channel, prompt, currentReferences = [] }) {
  const previous = state && typeof state === "object" && state.scope === scope
    ? state : { scope, activeChannel: "", entries: {} };
  const entries = { ...previous.entries };
  if (previous.activeChannel && previous.activeChannel !== channel && entries[previous.activeChannel]) {
    entries[previous.activeChannel] = {
      ...entries[previous.activeChannel], references: [...currentReferences],
    };
  }
  const saved = entries[channel];
  const promptSignature = imagePromptReferenceSignature(prompt);
  const references = saved?.manual
    ? [...saved.references]
    : saved?.promptSignature === promptSignature
      ? [...saved.references]
      : shotImageIdentityReferences(prompt);
  entries[channel] = { references, promptSignature, manual: Boolean(saved?.manual) };
  return { references, state: { scope, activeChannel: channel, entries } };
}

export function rememberShotImagePromptReferences(state, { scope, channel, references }) {
  const previous = state && typeof state === "object" && state.scope === scope
    ? state : { scope, activeChannel: "", entries: {} };
  return { scope, activeChannel: channel,
    entries: { ...previous.entries, [channel]: {
      ...previous.entries[channel], references: [...references], manual: true,
    } },
  };
}

export function shotImageEditBlockReason({ editSourceMediaId = "", source = null, prompt = null,
  references = [], generationReferenceIds = [], requirePrompt = false, allowRejected = false } = {}) {
  const selectedId = value(editSourceMediaId), frozen = imageEditSourceSnapshot(prompt);
  if (selectedId && (!source || source.id !== selectedId))
    return "所选编辑底图已失效或不属于当前镜头，请重新选择；不会调用模型。";
  if (selectedId && generationReferenceIds.length)
    return "修图时请取消本镜头补充参考图；编辑底图必须直接绑定原媒体，一致性参考请在上方选择。";
  const rejected = source?.role === "rejected" || source?.review_status === "不通过" || frozen?.media_role === "rejected";
  if (selectedId && rejected && !isRejectedEditTarget(source, allowRejected))
    return "当前服务或通道未开放本拒图的显式返修；不会调用模型或改变审核状态。";
  if (!requirePrompt) return "";
  const declaredId = value(prompt?.metadata?.edit_source_media_id);
  if (declaredId && (declaredId !== selectedId || declaredId !== value(frozen?.media_id)))
    return "提示词编辑底图标识与冻结来源不一致，请重新生成并审核提示词。";
  if (value(frozen?.media_id) !== selectedId)
    return "编辑底图与当前提示词来源不一致，请先按当前选择重新生成并审核提示词。";
  if (!selectedId) return "";
  if (rejected && !rejectedEditSourceSnapshotMatches(frozen, source))
    return "拒图编辑底图的冻结资产、审核或仅编辑输入合同不一致，请重新核对并生成提示词。";
  if (!frozen?.file_path || !frozen?.sha256 || pathKey(frozen.file_path) !== pathKey(source.file_path))
    return "当前提示词缺少有效编辑底图快照，请重新生成并审核提示词。";
  const actual = (prompt?.references || []).map(pathKey), expected = references.map(pathKey);
  if (actual.length !== expected.length || actual.some((path, index) => path !== expected[index]))
    return "编辑底图或参考图顺序已变化，请重新生成并审核提示词。";
  if (prompt?.status !== "已通过") return "修图提示词尚未通过，请先审核当前版本。";
  return "";
}

export function shotImageMaterialSelection({ firstFrameId = "", tailFrameId = "",
  generationReferenceIds = [], editSourceMediaId = "", references = [], prompt = null } = {}) {
  return JSON.stringify([firstFrameId, tailFrameId, generationReferenceIds, editSourceMediaId,
    references, prompt?.id || "", prompt?.revision ?? null, prompt?.version ?? null,
    imageEditSourceSnapshot(prompt), prompt?.metadata?.image_edit_director_extra ?? ""]);
}
