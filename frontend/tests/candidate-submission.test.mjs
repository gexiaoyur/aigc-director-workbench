import test from "node:test";
import assert from "node:assert/strict";
import { isProjectDispatchResponse, submitCandidateSequence } from "../src/features/generations/candidate-submission.js";

test("an unknown creation never dispatches or creates another candidate", async () => {
  let creates = 0;
  let dispatches = 0;
  await assert.rejects(submitCandidateSequence({ count: 4, createJob: async () => { creates++; return {}; }, dispatchJob: async () => { dispatches++; } }), /已创建 0 项.*创建结果未知/);
  assert.equal(creates, 1);
  assert.equal(dispatches, 0);
});

test("each unknown or failed dispatch stops later candidates", async () => {
  for (const response of [null, undefined, false, true, [], {}, { unrelated: true }, { dispatched_job_id: "another-job" }, { dispatch: { ok: false } }, { ok: false }]) {
    let creates = 0;
    let dispatches = 0;
    await assert.rejects(submitCandidateSequence({ count: 4, createJob: async () => ({ created_job_id: `j-${++creates}` }), dispatchJob: async () => { dispatches++; return response; } }), /已创建 1 项，已提交 0 项/);
    assert.equal(creates, 1);
    assert.equal(dispatches, 1);
  }
});

test("partial failures report accurate counts without retrying", async () => {
  let creates = 0;
  const dispatched = [];
  await assert.rejects(submitCandidateSequence({
    count: 4,
    createJob: async () => ({ created_job_id: `j-${++creates}` }),
    dispatchJob: async (id) => { dispatched.push(id); if (id === "j-2") throw new Error("失联"); return { dispatched_job_id: id }; },
  }), (error) => {
    assert.deepEqual(error.createdIds, ["j-1", "j-2"]);
    assert.equal(error.submittedCount, 1);
    return true;
  });
  assert.equal(creates, 2);
  assert.deepEqual(dispatched, ["j-1", "j-2"]);
});

test("successful candidates execute serially and return the last result", async () => {
  const calls = [];
  const result = await submitCandidateSequence({ count: 2, createJob: async (index) => { calls.push(`create-${index}`); return { created_job_id: `j-${index}` }; }, dispatchJob: async (id) => { calls.push(`dispatch-${id}`); return { dispatched_job_id: id }; } });
  assert.deepEqual(calls, ["create-0", "dispatch-j-0", "create-1", "dispatch-j-1"]);
  assert.deepEqual(result, { dispatched_job_id: "j-1" });
  assert.equal(isProjectDispatchResponse({queue:[{id:"j-1",status:"生成中"}]},"j-1"),true);
  assert.equal(isProjectDispatchResponse({queue:[{id:"j-1",status:"失败"}]},"j-1"),false);
});
