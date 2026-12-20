import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync } from "node:fs";
import { selectLatestSavedMediaReview } from "../src/features/history/media-review-state.js";
import { SHOT_TIME_OPTIONS } from "../src/features/pipeline/shot-time-setting.js";

test("every published JS module loads without the studio runtime", async () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter(name => name.endsWith(".js"));
  assert.ok(files.length >= 19);
  for (const file of files) await import(new URL(file.replaceAll("\\", "/"), root));
  assert.ok(SHOT_TIME_OPTIONS.includes("夜外"));
});

test("review history never guesses between simultaneous or foreign decisions", () => {
  const record = {id:"one", entity_type:"media", entity_id:"clip", project_id:"alpha",
    result:"已通过", created_at:"2026-01-01T00:00:00Z"};
  const scope = {projectId:"alpha",mediaId:"clip"};
  const foreign = {...record, project_id:"beta", id:"two", result:"不通过"};
  assert.equal(selectLatestSavedMediaReview([foreign, record], scope).review.id, "one");
  assert.deepEqual(selectLatestSavedMediaReview([record, {...record, id:"three"}], scope),
    {review:null, ambiguous:true});
});
