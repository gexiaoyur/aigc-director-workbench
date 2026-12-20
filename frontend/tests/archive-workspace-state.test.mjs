import assert from "node:assert/strict";
import test from "node:test";
import {
  describeArchiveDelivery,
  filterArchiveDeliveries,
  findRecoveredArchiveDelivery,
  parseArchiveFailure,
} from "../src/features/pipeline/archive-workspace-state.js";

// Sanitized shape of production pipeline_deliveries metadata, inspected on
// 2026-10-03 through SQLite mode=ro + PRAGMA query_only=ON. IDs, paths and hash
// are synthetic; no production prompts, scripts, media or credentials copied.
const current = {
  id: "DELIVERY-CURRENT", project_id: "PROJECT-A", episode_id: "EP-A",
  delivery_type: "episode-archive", status: "已完成",
  created_at: "2026-09-21T02:27:01+08:00",
  download_url: "/api/pipeline-deliveries/DELIVERY-CURRENT/file",
  metadata: {
    scope: "EP01", folder: "data/projects/PROJECT-A/deliveries/EP01_SYNTHETIC",
    media_count: 74, design_and_nle_asset_count: 28, archive_version: 3,
    preflight: { ok: true, blockers: [], warnings: [], episode_ids: ["EP-A"], active_shot_count: 34, delivery_asset_count: 28 },
    zip_integrity: { path: "D:/fixture/EP01_SYNTHETIC.zip", size_bytes: 300807372, sha256: "a".repeat(64), file_count: 223, integrity: "ok" },
  },
};
const legacy = {
  ...current, id: "DELIVERY-LEGACY", created_at: "2026-09-13T23:11:42+08:00",
  metadata: {
    scope: "EP01", folder: "data/projects/PROJECT-A/deliveries/EP01_LEGACY",
    media_count: 74,
    preflight: { ok: true, blockers: [], warnings: [], episode_ids: ["EP-A"], active_shot_count: 34 },
    zip_integrity: { path: "D:/fixture/EP01_LEGACY.zip", size_bytes: 242613581, sha256: "b".repeat(64), file_count: 195, integrity: "ok" },
  },
};
const scope = { projectId: "PROJECT-A", scope: "episode", episodeId: "EP-A" };
const context = {
  episodes: [{ id: "EP-A", episode_no: 1 }, { id: "EP-B", episode_no: 2 }],
  scenes: [{ id: "SC-A", episode_id: "EP-B", scene_no: 3 }],
  shots: [{ id: "SH-A", episode_id: "EP-B", scene_id: "SC-A", shot_no: 4 }],
  media: [{ id: "MEDIA-A", shot_id: "SH-A" }],
  characters: [{ id: "CHAR-A", name: "测试角色" }],
};

test("production metadata shows exact frozen counts, integrity, size and status", () => {
  const result = describeArchiveDelivery(current);
  assert.equal(result.id, current.id);
  assert.equal(result.status, "已完成");
  assert.equal(result.statusTone, "success");
  assert.equal(result.mediaCount, 74);
  assert.equal(result.designAssetCount, 28);
  assert.equal(result.zip.fileCount, 223);
  assert.equal(result.zip.sizeBytes, 300807372);
  assert.equal(result.zip.sizeLabel, "286.9 MiB");
  assert.equal(result.zip.integrityLabel, "已通过");
  assert.equal(result.zip.sha256, "a".repeat(64));
  assert.equal(result.preflightLabel, "已通过");
  assert.equal(result.generatedAt, current.created_at);
  assert.equal(result.warningLabel, "无警告");
  assert.equal(result.blockerLabel, "无阻断项");
});

test("archive_version is format only, and absent frozen prompt count is not today's prompts", () => {
  const result = describeArchiveDelivery(current, { prompts: [{ id: "PROMPT-NEW" }], media: new Array(999).fill({}) });
  assert.equal(result.formatVersion, "3");
  assert.equal(result.promptCount, null);
  assert.deepEqual(result.metrics.find((item) => item.label === "提示词快照"), { label: "提示词快照", value: "未记录" });
  assert.equal(result.mediaCount, 74);
  assert.equal(result.versionNo, undefined);
  assert.equal(result.snapshotNo, undefined);
});

test("legacy production shape keeps its real information and marks new fields unrecorded", () => {
  const result = describeArchiveDelivery(legacy);
  assert.equal(result.designAssetCount, null);
  assert.equal(result.formatVersion, "未记录");
  assert.equal(result.promptCount, null);
  assert.equal(result.zip.fileCount, 195);
  assert.equal(result.zip.sizeBytes, 242613581);
  assert.equal(result.metrics[1].value, "未记录");
});

test("metadata_json string and decoded object match the projected metadata shape", () => {
  const expected = describeArchiveDelivery(current);
  assert.deepEqual(describeArchiveDelivery({ ...current, metadata: undefined, metadata_json: JSON.stringify(current.metadata) }), expected);
  assert.deepEqual(describeArchiveDelivery({ ...current, metadata: {}, metadata_json: current.metadata }), expected);
  assert.deepEqual(describeArchiveDelivery({ ...current, metadata: JSON.stringify(current.metadata) }), expected);
});

test("malformed/missing data never becomes zero, passed or object text", () => {
  for (const delivery of [null, {}, { metadata: "{broken", metadata_json: "[]" }, { metadata: { media_count: false, design_and_nle_asset_count: -1, prompt_count: {}, archive_version: [] } }]) {
    const result = describeArchiveDelivery(delivery);
    assert.equal(result.status, "未记录");
    assert.equal(result.generatedAt, "未记录");
    assert.equal(result.mediaCount, null);
    assert.equal(result.designAssetCount, null);
    assert.equal(result.promptCount, null);
    assert.equal(result.preflightLabel, "未记录");
    assert.equal(result.warningLabel, "未记录");
    assert.equal(result.zip.integrityLabel, "未记录");
    assert.ok(result.metrics.every((item) => item.value === "未记录"));
  }
});

test("recorded zero counts remain real zero, invalid or unsafe numbers stay unknown", () => {
  const result = describeArchiveDelivery({ metadata: { media_count: 0, design_and_nle_asset_count: "0", prompt_count: 0, zip_integrity: { file_count: 0, size_bytes: 0 } } });
  assert.deepEqual(result.metrics.map((item) => item.value), ["0", "0", "0", "0", "0 B"]);
  for (const invalid of ["", " ", "NaN", "1e2", NaN, Infinity, -2, 1.5, Number.MAX_SAFE_INTEGER + 1, true]) {
    assert.equal(describeArchiveDelivery({ metadata: { media_count: invalid } }).mediaCount, null);
  }
});

test("warning status and concrete historical issues remain visible without approved claims", () => {
  const delivery = structuredClone(current);
  delivery.status = "已生成·历史素材缺件";
  delivery.metadata.preflight.warnings = [{ code: "optional-history-missing", media_id: "MEDIA-A", message: "历史备选素材缺少本地文件" }];
  const result = describeArchiveDelivery(delivery, context);
  assert.equal(result.status, delivery.status);
  assert.equal(result.statusTone, "warning");
  assert.equal(result.warningLabel, "1 项");
  assert.equal(result.warnings[0].text, "第2集 · 场景3 · 镜头4 · 当前素材：历史备选素材缺少本地文件");
  assert.ok(result.warnings[0].technicalDetails.includes("素材 ID：MEDIA-A"));
});

test("failed integrity and contradictory blockers are not painted successful", () => {
  const delivery = structuredClone(current);
  delivery.metadata.preflight.blockers = [{ code: "final-script", episode_id: "EP-A", message: "缺少终稿" }];
  delivery.metadata.zip_integrity.integrity = "failed";
  const result = describeArchiveDelivery(delivery, context);
  assert.equal(result.status, "已完成"); // Backend status is never rewritten.
  assert.equal(result.statusTone, "error");
  assert.equal(result.preflightLabel, "未通过");
  assert.equal(result.zip.integrityLabel, "未通过");
  assert.equal(result.zip.integrity, "failed");
  assert.equal(result.blockerLabel, "1 项");
});

test("unrecognized integrity values remain visible without inventing a failure", () => {
  const result = describeArchiveDelivery({ metadata: { zip_integrity: { integrity: "not_checked" } } });
  assert.equal(result.zip.integrityLabel, "状态未识别");
  assert.equal(result.zip.integrity, "not_checked");
  assert.equal(result.statusTone, "neutral");
});

test("all known ZIP failure values use plain Chinese while preserving the raw detail", () => {
  for (const integrity of ["failed", "error", "corrupt", "invalid"]) {
    const result = describeArchiveDelivery({ metadata: { zip_integrity: { integrity } } });
    assert.equal(result.zip.integrityLabel, "未通过");
    assert.equal(result.zip.integrity, integrity);
    assert.equal(result.statusTone, "error");
  }
});

test("strict ownership excludes other projects, episodes, unowned and non-archive records", () => {
  const otherRecords = [
    { ...current, id: "OTHER-PROJECT", project_id: "PROJECT-B" },
    { ...current, id: "NO-PROJECT", project_id: undefined },
    { ...current, id: "OTHER-EPISODE", episode_id: "EP-B" },
    { ...current, id: "ROUGH-CUT", delivery_type: "rough-cut-package" },
    { ...current, id: "CONFLICT-PROJECT", metadata: { project_id: "PROJECT-B" } },
    { ...current, id: "CONFLICT-EPISODE", metadata: { episode_id: "EP-B" } },
    { ...current, id: "" },
  ];
  assert.deepEqual(filterArchiveDeliveries([legacy, ...otherRecords, current], scope).map((item) => item.id), [current.id, legacy.id]);
  assert.deepEqual(filterArchiveDeliveries([current], { scope: "episode", episodeId: "EP-A" }), []);
  assert.deepEqual(filterArchiveDeliveries([current], { projectId: "PROJECT-A", scope: "episode" }), []);
});

test("project archives and episode archives are disjoint, including malformed project bindings", () => {
  const project = { ...current, id: "PROJECT-ARCHIVE", episode_id: null, delivery_type: "project-archive" };
  const malformed = { ...project, id: "BAD-PROJECT-ARCHIVE", episode_id: "EP-A" };
  const records = [current, malformed, project];
  assert.deepEqual(filterArchiveDeliveries(records, scope), [current]);
  assert.deepEqual(filterArchiveDeliveries(records, { projectId: "PROJECT-A", scope: "project" }), [project]);
  assert.throws(() => filterArchiveDeliveries(records, { projectId: "PROJECT-A", scope: "all" }), /未知归档作用域/);
});

test("archive order uses actual timestamps across offsets, never archive_version or updated_at", () => {
  const older = { ...current, id: "OLD", created_at: "2026-09-21T00:00:00Z", updated_at: "2030-01-01T00:00:00Z", metadata: { archive_version: 100 } };
  const newer = { ...current, id: "NEW", created_at: "2026-09-21T09:00:00+08:00", metadata: { archive_version: 1 } };
  const unknown = { ...current, id: "UNKNOWN", created_at: "bad-date" };
  assert.deepEqual(filterArchiveDeliveries([older, unknown, newer], scope).map((item) => item.id), ["NEW", "OLD", "UNKNOWN"]);
});

test("409 detail preserves blockers, warnings, human object labels and existing stage routes", () => {
  const error = new Error("generic error");
  error.payload = { detail: {
    code: "archive-preflight-blocked", message: "正式归档预检未通过，未创建交付包",
    blockers: [
      { code: "final-script", episode_id: "EP-B", message: "本集缺少已通过终稿" },
      { code: "approved-main-video-file", shot_id: "SH-A", media_id: "MEDIA-A", message: "已通过主视频的本地原文件不存在" },
      { code: "design-master-unregistered", entity_id: "CHAR-A", message: "角色缺少母版版本" },
    ],
    warnings: [{ code: "nle-review-pending", asset_version_id: "ASSET-A", message: "达芬奇工程尚未通过审核" }],
  } };
  const result = parseArchiveFailure(error, context);
  assert.equal(result.message, error.payload.detail.message);
  assert.equal(result.code, "archive-preflight-blocked");
  assert.deepEqual(result.blockers.map((item) => item.stageId), ["script-final", "video-production", "character-design"]);
  assert.equal(result.blockers[0].text, "第2集：本集缺少已通过终稿");
  assert.match(result.blockers[1].text, /第2集 · 场景3 · 镜头4 · 当前素材/);
  assert.doesNotMatch(result.blockers[1].text, /SH-A|MEDIA-A|EP-B|SC-A/);
  assert.equal(result.blockers[1].episodeId, "EP-B");
  assert.equal(result.blockers[1].shotId, "SH-A");
  assert.deepEqual(result.blockers[1].technicalDetails, ["错误代码：approved-main-video-file", "剧集 ID：EP-B", "场景 ID：SC-A", "镜头 ID：SH-A", "素材 ID：MEDIA-A"]);
  assert.equal(result.warnings[0].stageId, "rough-cut");
  assert.equal(result.warnings[0].text, "当前资产版本：达芬奇工程尚未通过审核");
  assert.ok(result.warnings[0].technicalDetails.includes("资产版本 ID：ASSET-A"));
});

test("unknown objects use plain labels while keeping exact identifiers in technical details", () => {
  const result = parseArchiveFailure({ payload: { detail: { blockers: [{ code: "final-script", episode_id: "MISSING-EP", message: "终稿缺失" }, { code: "approved-main-image", shot_id: "MISSING-SH", message: "主图缺失" }] } } }, context);
  assert.equal(result.blockers[0].text, "当前剧集：终稿缺失");
  assert.equal(result.blockers[0].episodeId, "MISSING-EP");
  assert.ok(result.blockers[0].technicalDetails.includes("剧集 ID：MISSING-EP"));
  assert.equal(result.blockers[1].text, "当前镜头：主图缺失");
  assert.ok(result.blockers[1].technicalDetails.includes("镜头 ID：MISSING-SH"));
  assert.equal(result.blockers[1].episodeId, "");
  assert.equal(result.blockers[1].stageId, "image-production");
});

test("missing names and scene/media/asset/NLE lookups do not leak IDs into primary labels", () => {
  const issue = { code: "nle-asset-binding", episode_id: "EP-MISSING", scene_id: "SC-MISSING", shot_id: "SH-MISSING", entity_id: "ENTITY-MISSING", media_id: "MEDIA-MISSING", asset_version_id: "VERSION-MISSING", nle_export_id: "NLE-MISSING", message: "缺少原文件" };
  const result = parseArchiveFailure({ payload: { detail: { blockers: [issue] } } }).blockers[0];
  assert.equal(result.text, "当前剧集 · 当前场景 · 当前镜头 · 当前资产 · 当前素材 · 当前资产版本 · 当前达芬奇任务：缺少原文件");
  assert.equal(result.message, issue.message);
  assert.equal(result.code, issue.code);
  assert.equal(result.stageId, "rough-cut");
  for (const [key, value] of Object.entries(issue).filter(([key]) => key.endsWith("_id"))) {
    assert.ok(result.technicalDetails.some((detail) => detail.endsWith(`：${value}`)), key);
    assert.ok(!result.objectLabel.includes(value), key);
  }
});

test("readable entity and asset names remain in the primary description", () => {
  const issues = [
    { code: "design-master-unregistered", entity_id: "CHAR-A", message: "缺少母版" },
    { code: "delivery-asset-file", asset_version_id: "VERSION-A", name: "主角服装母版", message: "原文件缺失" },
    { code: "nle-asset-binding", nle_export_id: "NLE-A", name: "达芬奇工程", message: "资产绑定不一致" },
  ];
  const result = parseArchiveFailure({ payload: { detail: { blockers: issues } } }, context).blockers;
  assert.deepEqual(result.map((issue) => issue.text), ["角色 测试角色：缺少母版", "主角服装母版：原文件缺失", "达芬奇工程：资产绑定不一致"]);
  assert.equal(result[0].stageId, "character-design");
  assert.ok(result[1].technicalDetails.includes("资产版本 ID：VERSION-A"));
  assert.ok(result[2].technicalDetails.includes("达芬奇任务 ID：NLE-A"));
  const unnamed = parseArchiveFailure({ payload: { detail: { blockers: [issues[0]] } } }, { characters: [{ id: "CHAR-A" }] }).blockers[0];
  assert.equal(unnamed.text, "当前角色：缺少母版");
  assert.ok(unnamed.technicalDetails.includes("对象 ID：CHAR-A"));
});

test("backend message is preserved verbatim, including its own diagnostic reference", () => {
  const message = "原文件缺失：SOURCE-RAW";
  const result = parseArchiveFailure({ payload: { detail: { blockers: [{ media_id: "MEDIA-A", message }] } } }, context).blockers[0];
  assert.equal(result.message, message);
  assert.ok(result.text.endsWith(message));
  assert.doesNotMatch(result.objectLabel, /MEDIA-A/);
});

test("simple HTTP and transport failures do not invent blockers or discard the message", () => {
  assert.equal(parseArchiveFailure({ payload: { detail: "要归档的剧集不存在" } }).message, "要归档的剧集不存在");
  assert.deepEqual(parseArchiveFailure(new Error("Failed to fetch")), { message: "Failed to fetch", code: "", blockers: [], warnings: [] });
  assert.match(parseArchiveFailure(null).message, /先刷新交付记录/);
  const result = parseArchiveFailure({ payload: { detail: { blockers: ["旧式说明", null, { message: { unexpected: true } }], warnings: {} } } });
  assert.deepEqual(result.blockers.map((item) => item.text), ["旧式说明", "未提供具体说明", "未提供具体说明"]);
  assert.deepEqual(result.warnings, []);
  assert.doesNotMatch(JSON.stringify(result), /\[object Object\]/);
});

const recovery = { ...scope, beforeIds: [legacy.id], startedAt: "2026-09-21T02:26:50+08:00" };

test("lost receipt recovery finds newly observed same-project, same-scope delivery", () => {
  assert.equal(findRecoveredArchiveDelivery([legacy, current], recovery), current);
  assert.equal(findRecoveredArchiveDelivery([legacy], recovery), null);
  assert.equal(findRecoveredArchiveDelivery([current], { ...recovery, beforeIds: [current.id] }), null);
});

test("recovery never mistakes an initial load or invalid baseline for new work", () => {
  for (const options of [scope, { ...scope, startedAt: current.created_at }, { ...scope, beforeIds: [] }, { ...scope, beforeIds: [], startedAt: "" }, { ...scope, beforeIds: [], startedAt: NaN }]) {
    assert.equal(findRecoveredArchiveDelivery([current], options), null);
  }
});

test("recovery rejects old, foreign, unscoped and unrelated deliveries", () => {
  const badRecords = [
    legacy,
    { ...current, id: "FOREIGN", project_id: "PROJECT-B" },
    { ...current, id: "UNSCOPED", project_id: "" },
    { ...current, id: "OTHER-EP", episode_id: "EP-B" },
    { ...current, id: "OTHER-TYPE", delivery_type: "rough-cut-master" },
    { ...current, id: "INVALID-TIME", created_at: "" },
    { ...current, id: "OLD-TIME", created_at: "2026-01-01T00:00:00Z" },
  ];
  assert.equal(findRecoveredArchiveDelivery(badRecords, { ...recovery, beforeIds: [] }), null);
});

test("second-resolution backend receipt is recoverable during a sub-second request", () => {
  assert.equal(findRecoveredArchiveDelivery([current], { ...recovery, startedAt: "2026-09-21T02:27:01.500+08:00" }), current);
  assert.equal(findRecoveredArchiveDelivery([current], { ...recovery, startedAt: "2026-09-21T02:27:02.000+08:00" }), null);
});

test("project-scope recovery cannot adopt the current episode's package", () => {
  const project = { ...current, id: "PROJECT-ARCHIVE", episode_id: null, delivery_type: "project-archive" };
  const options = { ...recovery, scope: "project" };
  assert.equal(findRecoveredArchiveDelivery([current], options), null);
  assert.equal(findRecoveredArchiveDelivery([current, project], options), project);
});

test("all helpers leave both the pipeline snapshot and issue records unchanged", () => {
  const data = structuredClone({ deliveries: [legacy, current], context, error: { payload: { detail: { blockers: [{ code: "final-script", episode_id: "EP-A", message: "缺少终稿" }] } } } });
  const before = structuredClone(data);
  filterArchiveDeliveries(data.deliveries, scope);
  describeArchiveDelivery(data.deliveries[0], data.context);
  parseArchiveFailure(data.error, data.context);
  findRecoveredArchiveDelivery(data.deliveries, recovery);
  assert.deepEqual(data, before);
});
