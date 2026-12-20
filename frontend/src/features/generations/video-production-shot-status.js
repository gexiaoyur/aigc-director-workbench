const QUEUED_VIDEO_STATUSES = new Set([
  "排队中",
  "等待本机显卡",
  "准备本地环境",
  "queued",
  "preparing",
  "waiting",
  "waiting_local_gpu",
]);

const RUNNING_VIDEO_STATUSES = new Set([
  "正在提交",
  "处理中",
  "制作中",
  "生成中",
  "下载中",
  "归档中",
  "processing",
  "submitting",
  "uploading",
  "remote_processing",
  "downloading",
  "normalizing",
  "archiving",
  "quality_checking",
  "cancel_requested",
  "retry_authorized",
  "retrying",
  "applying",
  "running",
  "releasing_idle_resources",
  "loading_h3_model",
  "sampling_audio_video",
  "muxing_mp4",
  "asset_projection",
  "releasing_local_gpu",
]);

const FAILED_VIDEO_STATUSES = new Set([
  "失败",
  "提交失败",
  "生成失败",
  "下载失败",
  "待配置",
  "failed",
  "error",
  "interrupted",
]);

const SETTLED_QUEUE_STATUSES = new Set([
  "待审核",
  "已完成",
  "生成完成",
  "已通过",
  "不通过",
  "已取消",
  "取消",
  "提交结果未知",
  "succeeded",
  "completed",
  "ready",
  "awaiting_review",
  "partial",
  "cancelled",
  "canceled",
]);

const REJECTED_VIDEO_REVIEW_STATUSES = new Set([
  "不通过",
  "已驳回",
  "已拒绝",
  "rejected",
]);

const jobStatusValues = (job = {}) => [
  job.provider_task?.stage,
  job.provider_task?.status,
  job.task?.provider_task?.stage,
  job.task?.stage,
  job.task?.provider_task?.status,
  job.task?.status,
]
  .map((value) => String(value || "").trim())
  .filter(Boolean);

const UNKNOWN_VIDEO_STATUSES = new Set(['unknown','result_unknown','submission_unknown','interrupted','提交结果未知','结果未知','中断待核对']);
const QC_FAILED_VIDEO_STATUSES = new Set(['qc_failed','visual_failed_audio_pending','质检未通过','QC未通过']);
const RESOURCE_FAILURE_CODES = new Set(['RESOURCE_EXHAUSTED','OUT_OF_MEMORY','CUDA_OUT_OF_MEMORY','HOST_MEMORY_EXCEEDED','HOST_RAM_EXHAUSTED','RAM_BUDGET_EXCEEDED','FREEVIDEO_RESOURCE_FAILED','resource_failed']);
const FREEVIDEO_RESOURCE_NATIVE_CODES = new Set(['RAM_IMMEDIATE','RAM_SUSTAINED','COMMIT','TEMPERATURE','DISK','RESOURCE_MONITOR']);
const text = value => typeof value==='string'?value.trim():'';
const candidateFinal = job => job?.payload?.freevideo_prefix_candidate?.final || job?.payload?.freevideo_full_candidate?.final;

const videoJobPhase = (job) => {
  const queueStatus = String(job?.status || "").trim();
  if (FAILED_VIDEO_STATUSES.has(queueStatus)) return "failed";
  if (SETTLED_QUEUE_STATUSES.has(queueStatus)) return "settled";
  for (const status of jobStatusValues(job)) {
    if (QUEUED_VIDEO_STATUSES.has(status)) return "queued";
    if (RUNNING_VIDEO_STATUSES.has(status)) return "running";
    if (FAILED_VIDEO_STATUSES.has(status)) return "failed";
  }
  if (QUEUED_VIDEO_STATUSES.has(queueStatus)) return "queued";
  if (RUNNING_VIDEO_STATUSES.has(queueStatus)) return "running";
  return "settled";
};

// Execution, output QC and director approval are different axes. This view
// never promotes a progress percentage or a task label into media approval.
export const videoProductionJobState = (job = {}) => {
  const final=candidateFinal(job),statuses=[text(final?.status),text(job.status),...jobStatusValues(job)].filter(Boolean);
  const errorSources=[job.task?.provider_task,job.provider_task,job.task,job].filter(Boolean);
  const stage=text(job.task?.provider_task?.stage||job.provider_task?.stage||job.task?.stage||job.stage);
  const code=text(job.task?.provider_task?.error_code||job.provider_task?.error_code||job.task?.error_code||job.error_code||job.task?.provider_task?.error?.code||job.error?.code);
  const reason=text(job.task?.provider_task?.error_message||job.provider_task?.error_message||job.task?.error_message||job.error_message||job.failure_reason||job.error?.message||job.error);
  const state=(phase,label)=>({phase,label,stage,errorCode:code,reason,approved:false});
  const failed=statuses.some(s=>FAILED_VIDEO_STATUSES.has(s)||s==='resource_failed');
  const phase=videoJobPhase(job);
  const submissionPending=errorSources.some(source=>UNKNOWN_VIDEO_STATUSES.has(text(source.submission_outcome)));
  // A provisional submission receipt is not an unknown execution when the
  // current task explicitly reports queue/run activity. Never override a
  // failed/interrupted receipt or infer activity from a percentage alone.
  const activeExecution=!failed&&['queued','running'].includes(phase)&&errorSources.some(source=>
    QUEUED_VIDEO_STATUSES.has(text(source.status))||RUNNING_VIDEO_STATUSES.has(text(source.status)));
  if(errorSources.some(source=>UNKNOWN_VIDEO_STATUSES.has(text(source.stage)))||statuses.some(s=>UNKNOWN_VIDEO_STATUSES.has(s))||(submissionPending&&!activeExecution)||(!SETTLED_QUEUE_STATUSES.has(text(job.status))&&!FAILED_VIDEO_STATUSES.has(text(job.status))&&UNKNOWN_VIDEO_STATUSES.has(text(job.remote_status))))return state('unknown','结果未知，禁止重提');
  if(statuses.some(s=>QC_FAILED_VIDEO_STATUSES.has(s)))return state('qc_failed','QC未通过');
  if(statuses.includes('待配置'))return state('blocked','待配置，未执行');
  const freeVideoResourceFailure=errorSources.some(source=>text(source.error_code)==='FREEVIDEO_RESOURCE_FAILED'
    ||text(source.stage)==='freevideo_resource_failed'||FREEVIDEO_RESOURCE_NATIVE_CODES.has(text(source.error_detail?.native_error_code)));
  if(failed&&freeVideoResourceFailure)return state('resource_failed','资源保护停止，生成失败');
  if(failed&&(RESOURCE_FAILURE_CODES.has(code)||statuses.includes('resource_failed')||/(?:CUDA out of memory|(?:显存|内存|RAM).*(?:不足|超限|预算)|host[_ -]?(?:ram|memory).*(?:exceed|limit))/i.test(reason)))return state('resource_failed','资源不足，生成失败');
  if(failed)return state('failed','生成失败');
  if(statuses.includes('visual_verified_audio_pending'))return state('listening_pending','视觉已核验，待完整听检');
  if(statuses.includes('qc_passed'))return state('qc_passed','QC通过，待导演审核');
  if(statuses.includes('awaiting_director_review')||statuses.includes('awaiting_review')||statuses.includes('待审核'))return state('awaiting_review','待审核');
  if(statuses.some(s=>['cancelled','canceled','已取消','取消'].includes(s)))return state('cancelled','已取消');
  const receiptNote=submissionPending?'／提交回执待确认':'';
  if(phase==='queued')return state('queued','排队中'+receiptNote);
  if(phase==='running')return state(stage==='sampling_audio_video'?'sampling':'running',(stage==='sampling_audio_video'?'采样中':'生成中')+receiptNote);
  if(statuses.some(s=>['approved','已通过'].includes(s)))return state('approval_unverified','批准回执待核验');
  if(statuses.some(s=>['succeeded','completed','ready','已完成','生成完成'].includes(s)))return state('completed','任务已结束，结果待核对');
  return state('idle','待生成');
};

export const videoProductionShotStatus = ({
  media = [],
  jobsNewestFirst = [],
} = {}) => {
  const videoMedia = Array.isArray(media) ? media : [];
  const videoJobs = Array.isArray(jobsNewestFirst) ? jobsNewestFirst : [];

  if (
    videoMedia.some(
      (item) => item?.review_status === "已通过" && item?.role === "main",
    )
  )
    return "已通过";

  const latest=videoProductionJobState(videoJobs[0]);
  const jobPhases = videoJobs.map(job=>videoProductionJobState(job).phase);
  const activeLabel=jobPhases.includes('sampling')?'采样中':jobPhases.includes('running')?'生成中':jobPhases.includes('queued')?'排队中':'';
  if(activeLabel&&['failed','qc_failed','resource_failed'].includes(latest.phase))return `${activeLabel}（最新候选${latest.label}）`;
  if(activeLabel&&latest.phase==='unknown')return `${latest.label}（另有${activeLabel}任务）`;
  if(['unknown','qc_failed','resource_failed','blocked','listening_pending','qc_passed'].includes(latest.phase))return latest.label;
  if(latest.phase==='failed')return videoMedia.some(item=>item?.review_status==='待审核')?'生成失败（已有待审候选）':latest.label;

  if(jobPhases.includes('sampling'))return '采样中';

  if (jobPhases.includes("running"))
    return "生成中";

  if (jobPhases.includes("queued"))
    return "排队中";

  if (videoMedia.some((item) => item?.review_status === "待审核"))return "待审核";

  if (jobPhases[0] === "failed")
    return "生成失败";

  if (
    videoMedia.some(
      (item) =>
        item?.role === "rejected" ||
        REJECTED_VIDEO_REVIEW_STATUSES.has(
          String(item?.review_status || "").trim(),
        ),
    )
  )
    return "需返修";

  if(['listening_pending','qc_passed','awaiting_review','cancelled','approval_unverified','completed'].includes(latest.phase))return latest.label;

  return "待生成";
};
