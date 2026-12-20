// Mirrors backend/app/tasks/store.py ACTIVE_STATES. Phase/progress alone is not
// an execution receipt: a terminal provider may retain its previous phase text.
export const PIPELINE_PROVIDER_ACTIVE_STATUSES = Object.freeze([
  "queued", "preparing", "processing", "submitting", "uploading",
  "remote_processing", "downloading", "normalizing", "archiving",
  "quality_checking", "cancel_requested", "retry_authorized", "retrying",
]);
const ACTIVE_PROVIDER_STATUSES = new Set(PIPELINE_PROVIDER_ACTIVE_STATUSES);
const ACTIVE_QUEUE_STATUSES = new Set([
  "排队中", "等待本机显卡", "准备本地环境", "正在提交", "生成中", "下载中", "归档中",
]);
const conflicts = (actual, expected) => Boolean(actual && actual !== expected);

export function pipelineQueueNeedsRefresh(snapshot, { projectId = "", episodeId = "" } = {}) {
  if (!projectId || !episodeId || snapshot?.project?.id !== projectId || !Array.isArray(snapshot.queue)) return false;
  return snapshot.queue.some((job) => {
    if (!job || job.project_id !== projectId || job.episode_id !== episodeId) return false;
    // Keep the original business-queue refresh, including final local projection.
    if (ACTIVE_QUEUE_STATUSES.has(job.status)) return true;
    const task = job.task;
    const provider = task?.provider_task;
    if (!task?.id || !provider?.id || !ACTIVE_PROVIDER_STATUSES.has(provider.status)) return false;
    if (conflicts(task.project_id, projectId) || conflicts(task.episode_id, episodeId)
      || conflicts(provider.project_id, projectId) || conflicts(provider.episode_id, episodeId)
      || (job.shot_id && conflicts(provider.shot_id, job.shot_id))
      || conflicts(job.payload?.quick_task_id, task.id)
      || conflicts(task.provider_task_id, provider.id)
      || conflicts(job.payload?.provider_task_id, provider.id)) return false;
    // A returned/reviewable file can precede archiving and local-service cleanup.
    // Continue the existing GET poller until the provider's actual final status.
    return true;
  });
}
