// A failed or unknown response ends the sequence; only explicit success may
// authorize creating the next candidate.
export function isProjectDispatchResponse(result, jobId) {
  if (!result || typeof result !== "object" || Array.isArray(result) || result.dispatch?.ok === false || result.ok === false) return false;
  if (result.dispatched_job_id === jobId) return true;
  return Array.isArray(result.queue) && result.queue.some((job) => job.id === jobId && ["提交中", "生成中", "待审核", "已完成", "已通过"].includes(job.status));
}

export async function submitCandidateSequence({ count, createJob, dispatchJob }) {
  if (!Number.isInteger(count) || count < 1) throw new Error("生成数量必须为正整数");
  const createdIds = [];
  let submittedCount = 0;
  let latest = null;
  try {
    for (let index = 0; index < count; index += 1) {
      const created = await createJob(index);
      const id = created?.created_job_id;
      if (typeof id !== "string" || !id.trim()) throw new Error("任务创建结果未知");
      createdIds.push(id);
      latest = await dispatchJob(id);
      if (!isProjectDispatchResponse(latest, id)) throw new Error(latest?.dispatch?.message || latest?.message || "任务提交结果未知");
      submittedCount += 1;
    }
    return latest;
  } catch (cause) {
    const error = new Error(`已停止后续生成：已创建 ${createdIds.length} 项，已提交 ${submittedCount} 项。${cause.message || "提交结果未知"}`);
    error.createdIds = createdIds;
    error.submittedCount = submittedCount;
    throw error;
  }
}
