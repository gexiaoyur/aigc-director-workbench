import { videoProductionShotStatus } from "./video-production-shot-status.js";

export const IMAGE_FRAME_TARGETS = Object.freeze([
  Object.freeze({ id: "first_frame", label: "首帧", promptType: "image" }),
  Object.freeze({ id: "last_frame", label: "尾帧", promptType: "image-tail" }),
]);
const targets = new Set(IMAGE_FRAME_TARGETS.map(item => item.id));
const text = value => typeof value === "string" ? value.trim() : "";
const metadataOf = item => item?.metadata == null ? {} : typeof item.metadata === "object" && !Array.isArray(item.metadata) ? item.metadata : null;

// Only absent legacy values default to the original first-frame contract.
export function imageFrameTarget(value) {
  return value == null || value === "" ? "first_frame" : targets.has(value) ? value : "";
}
export const imageFrameLabel = value => IMAGE_FRAME_TARGETS.find(item => item.id === imageFrameTarget(value))?.label || "用途待核实";
export const imageFramePromptType = value => IMAGE_FRAME_TARGETS.find(item => item.id === imageFrameTarget(value))?.promptType || "";
export const imageFrameEffectiveDirective = value => typeof value === "string" ? value.trim() : "";

export function imagePromptMatchesFrame(prompt, target) {
  const frame = imageFrameTarget(target);
  if (!frame || !prompt || prompt.prompt_type !== imageFramePromptType(frame)) return false;
  const metadata = metadataOf(prompt);
  if (!metadata) return false;
  const declared = metadata.frame_target;
  // image-tail did not exist before this contract: it must have its explicit
  // target marker. An image row never stands in for a missing tail draft.
  return frame === "last_frame" ? declared === frame : imageFrameTarget(declared) === frame;
}

export function imageMediaFrameTarget(media) {
  const metadata = metadataOf(media);
  return media?.media_type === "image" && metadata ? imageFrameTarget(metadata.frame_target) : "";
}
export function imageQueueFrameTarget(job) {
  return job?.job_type === "图片生成" ? imageFrameTarget(job.payload?.frame_target) : "";
}
export function approvedImageFirstSource(media=[],scope={}){
  const fields=[["project_id",scope.projectId],["episode_id",scope.episodeId],["scene_id",scope.sceneId],["shot_id",scope.shotId]];
  if(fields.some(([,value])=>!value))return null;
  // Historical needs-review main mirrors do not compete with a newly approved
  // first frame. Still fail closed unless exactly one eligible source remains.
  const mains=media.filter(item=>item?.media_type==="image"&&item.role==="main"&&!item.deleted_at&&!item.is_deleted
    &&fields.every(([field,value])=>item[field]===value)&&item.review_status==="已通过"
    &&text(item.file_path)&&!item.missing&&item.selection!=="rejected"&&imageMediaFrameTarget(item)==="first_frame");
  return mains.length===1?mains[0]:null;
}
export function imageFrameSourceBlockReason(target,source){
  return imageFrameTarget(target)==="last_frame"&&!source?"当前首帧主图尚未正式通过或已需复核，请先完成首帧返修并确认，再生产尾帧。":"";
}
export function imageFrameProductionStatus({ target, media = [], jobsNewestFirst = [] } = {}) {
  const frame = imageFrameTarget(target);
  const frames = media.filter(item => imageMediaFrameTarget(item) === frame);
  const jobs = jobsNewestFirst.filter(item => imageQueueFrameTarget(item) === frame);
  if (frame === "last_frame" && frames.some(item => item.review_status === "已通过"
    && item.role !== "rejected" && item.selection !== "rejected" && !item.missing && !item.deleted_at && !item.is_deleted)) return "已通过";
  return videoProductionShotStatus({ media: frames, jobsNewestFirst: jobs });
}

export function imageFramePromptBlockReason({ target, prompt, directive, references, requireReferenceMatch = false,sourceMediaId } = {}) {
  const frame = imageFrameTarget(target);
  if (!frame) return "画面目标无效，请重新选择首帧或尾帧。";
  if (!prompt) return `当前通道还没有${imageFrameLabel(frame)}提示词，请先生成并审核。`;
  if (!imagePromptMatchesFrame(prompt, frame)) return `当前提示词的画面用途与${imageFrameLabel(frame)}不一致，请重新生成并审核。`;
  if (frame === "last_frame" && prompt.status !== "已通过") return "尾帧提示词尚未通过，请先审核当前尾稿。";
  if(frame==="last_frame"&&typeof sourceMediaId==="string"&&(!sourceMediaId||prompt.metadata?.approved_main_image_id!==sourceMediaId))
    return "当前首帧主图与尾稿来源不一致，请重新生成并审核尾帧提示词。";
  if (frame === "last_frame" && typeof directive === "string") {
    if (typeof prompt.metadata?.frame_director_extra !== "string") return "当前尾帧提示词缺少导演要求记录，请重新生成并审核。";
    if (imageFrameEffectiveDirective(directive) !== prompt.metadata.frame_director_extra) return "本次尾帧要求已变化，请先重新生成并审核尾帧提示词。";
  }
  if(requireReferenceMatch && Array.isArray(references)){
    const key=value=>String(value||"").replace(/\\/g,"/").toLowerCase();
    const saved=Array.isArray(prompt.references)?prompt.references:[];
    if(saved.length!==references.length||saved.some((value,index)=>key(value)!==key(references[index])))
      return "本次参考图或顺序已变化，请先重新生成并审核当前目标提示词。";
  }
  return "";
}

export function imageFrameCapabilityReason(target, advertisedTargets = []) {
  const frame = imageFrameTarget(target);
  if (!frame) return "画面目标无效，请重新选择首帧或尾帧。";
  return frame === "last_frame" && (!Array.isArray(advertisedTargets) || !advertisedTargets.includes(frame))
    ? "当前服务尚未加载尾帧生产能力；请等待服务端完成加载后再生成尾帧。" : "";
}
export function imageFrameInputBlockReason({ target, advertisedTargets, editSourceMediaId = "", generationReferenceIds = [] } = {}) {
  const reason = imageFrameCapabilityReason(target, advertisedTargets);
  if (reason) return reason;
  if (imageFrameTarget(target) !== "last_frame") return "";
  if (editSourceMediaId) return "尾帧入口暂不接受显式编辑底图；请使用本镜已通过的一致性资产作为参考。";
  return generationReferenceIds.length ? "尾帧入口暂不接受补充上传素材；请在引用一致性资产区选择已通过原图。" : "";
}

export function imageFrameConfirmationKey(materialSelection, target, directive = "") {
  const frame = imageFrameTarget(target);
  return frame ? JSON.stringify([materialSelection, frame, imageFrameEffectiveDirective(directive)]) : "";
}
export function imageFrameReferenceScope(baseScope, target) {
  const frame = imageFrameTarget(target);
  return baseScope && frame ? JSON.stringify([baseScope, frame]) : "";
}

export function imageFrameReviewSelection(media, desired = "main") {
  const target = imageMediaFrameTarget(media);
  if (!target) return "";
  return target === "last_frame" && desired === "main" ? "backup" : desired;
}

// Explicitly typed images keep their purpose in the existing video picker.
// Untyped approved legacy images retain the former manual first/tail choices.
export function imageFrameVideoSlotAllowed(media, slot) {
  if (media?.media_type !== "image" || media.review_status !== "已通过"
    || !media.file_path || media.missing || media.deleted_at || media.is_deleted
    || media.role === "rejected" || media.selection === "rejected") return false;
  const frame = imageMediaFrameTarget(media);
  if (!frame || !targets.has(slot)) return false;
  const declared = media.metadata?.frame_target;
  return declared == null || declared === "" || frame === slot;
}

const storagePrefix = "director-image-frame-target-v1:";
export function imageFramePositionKey({ projectId, episodeId, sceneId, shotId, mediaType = "image" } = {}) {
  const parts = [projectId, episodeId, sceneId, shotId].map(text);
  return mediaType === "image" && parts.every(Boolean) ? storagePrefix + JSON.stringify(parts) : "";
}
export function readImageFramePosition(storage, scope) {
  const key = imageFramePositionKey(scope);
  if (!key) return "first_frame";
  try {
    const saved = storage?.getItem(key);
    return targets.has(saved) ? saved : "first_frame";
  } catch { return "first_frame"; }
}
export function resolveImageFramePosition(storage, scope, selection) {
  const key = imageFramePositionKey(scope);
  return key && selection?.scopeKey === key && targets.has(selection.target)
    ? selection.target : readImageFramePosition(storage, scope);
}
export function writeImageFramePosition(storage, scope, target) {
  const key = imageFramePositionKey(scope);
  if (!key || !targets.has(target)) return false;
  try {
    if (!storage) return false;
    if (storage.getItem(key) !== target) storage.setItem(key, target);
    return true;
  } catch { return false; }
}

export function imageFrameDirectiveKey(scope, target) {
  const key = imageFramePositionKey(scope), frame = imageFrameTarget(target);
  return key && frame ? `${key}:directive:${frame}` : "";
}
export function readImageFrameDirective(storage, scope, target, fallback = "") {
  const key = imageFrameDirectiveKey(scope, target);
  try { return key ? storage?.getItem(key) ?? fallback : ""; } catch { return fallback; }
}
export function writeImageFrameDirective(storage, scope, target, value) {
  const key = imageFrameDirectiveKey(scope, target);
  if (!key || typeof value !== "string") return false;
  try { if (!storage) return false; storage.setItem(key, value); return true; } catch { return false; }
}
