import { imageEditSourceSnapshot, shotImageEditSourceOptions, shotImageEditReferences,
  isRejectedEditTarget, rejectedEditSourceSnapshotMatches } from "./shot-image-edit-state.js";
import { imageMediaFrameTarget, imagePromptMatchesFrame } from "./shot-image-frame-state.js";

const text = value => typeof value === "string" ? value.trim() : "";
const pathKey = value => text(value).replace(/\\/g, "/").toLowerCase();
const fail = message => { throw new Error(message); };

// A child of a previous edit or an explicitly enabled pending/rejected result
// is a new edit target. Other ordinary and same-source revisions keep their route.
export function shotImageMediaRevisionRequest({ media, prompt, scope = {},
  selectedVariant, frameTarget, references, referenceOptions = [],
  generationReferenceIds = [], messages = [], finalConfirmed = false,
  hasDraft = false, allowNeedsReviewMain = false, allowPendingCandidate = false,
  allowRejected = false, allowedVariants = [] } = {}) {
  if (media?.media_type !== "image") return null;
  const oldSource = imageEditSourceSnapshot(prompt);
  const oldId = text(oldSource?.media_id || prompt?.metadata?.edit_source_media_id);
  const rejected = media.role === "rejected" || media.review_status === "不通过" || media.selection === "rejected";
  const rejectedTarget = isRejectedEditTarget(media, allowRejected);
  if (rejected && !rejectedTarget)
    fail("当前服务或通道未开放本拒图作为显式返修底图，请等待能力加载；不会调用模型或伪造批准。");
  const pendingTarget = allowPendingCandidate === true && media.role === "candidate" && media.review_status === "待审核"
    && Boolean(media.asset_id && media.asset_version_id);
  if (allowPendingCandidate === true && media.role === "candidate" && media.review_status === "待审核" && !pendingTarget)
    fail("当前候选缺少可核验的权威资产版本，请刷新核对；不会退回普通修订。");
  if ((!oldId && !pendingTarget && !rejectedTarget) || (oldId === media.id && !rejectedTarget)) return null;
  const fields = [["project_id", scope.projectId], ["episode_id", scope.episodeId],
    ["scene_id", scope.sceneId], ["shot_id", scope.shotId]];
  if (fields.some(([key, expected]) => !expected || media[key] !== expected)
    || !prompt || media.prompt_id !== prompt.id
    || ["project_id", "episode_id", "shot_id"].some(key => prompt[key] !== media[key]))
    fail("本图、来源提示词与当前镜头不一致，请刷新核对；不会调用模型。");
  if (oldId && (!oldSource?.media_id || !oldSource.file_path
    || (prompt.metadata?.edit_source_media_id && prompt.metadata.edit_source_media_id !== oldSource.media_id)))
    fail("旧提示词的编辑来源不完整，请先核对来源记录；不会沿用旧快照。");
  if (!shotImageEditSourceOptions([media], scope, { allowNeedsReviewMain, allowRejected }).length)
    fail("当前图片已失效或不能作为返修底图，请刷新核对；不会伪造批准。");
  if (imageMediaFrameTarget(media) !== "first_frame" || frameTarget !== "first_frame"
    || !imagePromptMatchesFrame(prompt, "first_frame"))
    fail("原图返修只作用于本图首帧，请先切回首帧并核对当前通道。");
  if (!allowedVariants.includes(prompt.variant) || selectedVariant !== prompt.variant)
    fail("请先切换到本图对应的图片通道，再核对本次手选参考与修改意见。");
  if ((pendingTarget || rejectedTarget) && (selectedVariant !== "codex-image2" || media.provider !== "codex-image2"))
    fail("请先切换到本图的 Codex 图片通道；待审或拒图只作为显式编辑输入。");
  if (!Array.isArray(references) || references.some(path => !text(path)))
    fail("本次手选参考无法核实，请重新选择；不会继承旧稿参考。");
  if (generationReferenceIds.length)
    fail("原图返修请取消补充上传参考，当前底图直接绑定原媒体，不复制为上传素材。");
  const forbidden = new Set([pathKey(oldSource?.file_path), pathKey(media.file_path)]);
  if (references.some(path => forbidden.has(pathKey(path))))
    fail("请取消旧编辑底图或当前底图的重复参考；本次底图由原媒体独立绑定。");
  if (references.some(path => !referenceOptions.some(option => !option.unavailable && pathKey(option.value) === pathKey(path))))
    fail("本次手选参考已失效，请核对当前已通过资产；不会退回旧稿参考。");
  if (!finalConfirmed || hasDraft)
    fail("请先发送并确认本次完整修改意见，再生成新提示词。");
  const thread = messages.filter(item => item.entity_type === "media" && item.entity_id === media.id);
  const directorIndex = thread.findLastIndex(item => item.role === "导演");
  const director = thread[directorIndex];
  const persisted = item => item?.id && !item.optimistic && !item.failed
    && (!item.project_id || item.project_id === scope.projectId) && text(item.content);
  if (!persisted(director) || !thread.slice(directorIndex + 1).some(item => item.role === "Agent" && persisted(item)))
    fail("本条尚无已保存且已回复的导演修改意见，请补充完整要求并等待回复后再确认。");
  return {
    shot_id: scope.shotId, prompt_type: "image", frame_target: "first_frame",
    variants: [prompt.variant], edit_source_media_id: media.id,
    references: [...references], extra: director.content,
  };
}

// Only compare real returned data. Never approve, queue, mutate media lineage,
// or fall back to apply-revision after a failed/new-source generation request.
export function shotImageMediaRevisionResult(next, { media, before, request, projectId }) {
  const after = next?.prompts?.find(prompt => prompt.shot_id === request.shot_id
    && prompt.variant === request.variants[0] && imagePromptMatchesFrame(prompt, "first_frame"));
  const snapshot = imageEditSourceSnapshot(after);
  const expected = shotImageEditReferences(media, request.references).map(pathKey);
  const actual = Array.isArray(after?.references) ? after.references.map(pathKey) : [];
  if (next?.project?.id !== projectId || !after?.id || !text(after.content)
    || Number(after.version) <= Number(before.version || 0) || after.status === "已通过"
    || snapshot?.media_id !== media.id || after.metadata?.edit_source_media_id !== media.id
    || after.metadata?.image_edit_director_extra !== request.extra
    || actual.length !== expected.length || actual.some((path, index) => path !== expected[index]))
    fail("新提示词回执的底图、参考或版本无法核实，请刷新核对；不要重复提交或直接生图。");
  if ((media.role === "rejected" || media.review_status === "不通过") && !rejectedEditSourceSnapshotMatches(snapshot, media))
    fail("新提示词回执缺少本拒图的权威资产与仅编辑输入合同；不会审批、排队或回退旧稿。");
  return { ...next, revision: {
    engine: after.metadata?.engine || after.label || after.variant,
    before: { content: before.content, edit_source_media_id: imageEditSourceSnapshot(before)?.media_id || "" },
    after: { content: after.content, edit_source_media_id: snapshot.media_id },
  } };
}
