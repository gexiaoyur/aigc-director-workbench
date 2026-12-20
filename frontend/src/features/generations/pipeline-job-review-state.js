// Display-only review projection for the exact queue job's own returned media.
// Never replace a job/task receipt, approve a result, or hide execution failures.
const reviewableQueueStatuses = new Set(["待审核", "生成完成", "已完成", "已通过", "不通过", "已审核", "completed", "succeeded", "awaiting_review"]);
const completedTaskStatuses = new Set(["生成完成", "已完成", "completed", "succeeded", "awaiting_review"]);
const completedProviderStatuses = new Set(["succeeded", "completed", "awaiting_review"]);
const rejectedStatuses = new Set(["不通过", "已驳回", "已拒绝", "rejected"]);
const pendingStatuses = new Set(["待审核", "待确认", "pending", "awaiting_review"]);

export function pipelineJobMediaReviewStatus(job, media = [], { projectId = "", episodeId = "", shotId = "", mediaType = "" } = {}) {
  if (!projectId || !episodeId || !shotId || !["image", "video"].includes(mediaType)
    || job?.project_id !== projectId || job.episode_id !== episodeId || job.shot_id !== shotId
    || job.job_type !== (mediaType === "video" ? "视频生成" : "图片生成")) return "";
  const task = job.task;
  const sourceId = job.payload?.quick_task_id;
  const provider = task?.provider_task;
  if (!sourceId || task?.id !== sourceId || job.payload?.quick_task_type !== mediaType
    || (task.project_id && task.project_id !== projectId) || (task.episode_id && task.episode_id !== episodeId)
    || (provider?.project_id && provider.project_id !== projectId) || (provider?.episode_id && provider.episode_id !== episodeId)
    || (provider?.shot_id && provider.shot_id !== shotId)
    || !reviewableQueueStatuses.has(job.status)
    || !completedTaskStatuses.has(task.status)
    || (task.provider_task?.status && !completedProviderStatuses.has(task.provider_task.status))
    || job.result_projection?.project_projection_failed === true) return "";
  const linked = (Array.isArray(media) ? media : []).filter((item) => item?.id && !item.deleted_at
    && item.project_id === projectId && item.episode_id === episodeId && item.shot_id === shotId
    && item.media_type === mediaType && item.source_task_type === `quick-${mediaType}` && item.source_task_id === sourceId);
  if (!linked.length || linked.some((item) => !["已通过", ...rejectedStatuses, ...pendingStatuses].includes(item.review_status)
    || (item.review_status === "已通过" && item.role === "rejected"))) return "";
  if (linked.some((item) => pendingStatuses.has(item.review_status))) return "待审核";
  if (linked.every((item) => item.review_status === "已通过")) return "已通过";
  if (linked.every((item) => rejectedStatuses.has(item.review_status))) return "不通过";
  return "已审核（含不通过）";
}
