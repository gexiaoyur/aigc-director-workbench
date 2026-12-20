const linesToText = (value) =>
  Array.isArray(value) ? value.join("\n") : String(value || "");

const textToLines = (value) =>
  String(value || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export function buildSceneBreakdownShotDraft(shot = {}, scene = {}) {
  return {
    title: shot.title || "",
    location: shot.location || scene.location || "",
    time_setting: shot.time_setting ?? "",
    action: shot.action || "",
    purpose: shot.purpose || "",
    shot_size: shot.shot_size || "中景",
    camera_position: shot.camera_position || "",
    camera_angle: shot.camera_angle || "平视",
    focal_length_mm: Number(shot.focal_length_mm || 35),
    composition: shot.composition || "",
    blocking: shot.blocking || "",
    facing: shot.facing || "",
    eyelines: linesToText(shot.eyelines),
    emotion: shot.emotion || "",
    emotion_intensity: Number(shot.emotion_intensity ?? 50),
    camera_motion: shot.camera_motion || shot.camera || "",
    duration: Number(shot.duration || 5),
    start_state: shot.start_state || "",
    end_state: shot.end_state || "",
    lighting: shot.lighting || "",
    sound_plan: shot.sound_plan || shot.sound_effects || "",
    difficulty: shot.difficulty || "中",
    recommended_provider: shot.recommended_provider || "Seedance",
    production_risks: linesToText(shot.production_risks),
    previs_recommended: Boolean(shot.previs_recommended),
    previs_reason: shot.previs_reason || "",
    transition: shot.transition || "",
  };
}

export function buildSceneBreakdownShotPayload(form = {}, originalTimeSetting) {
  const values = {
    ...form,
    eyelines: textToLines(form.eyelines),
    production_risks: textToLines(form.production_risks),
    status: "待审核",
  };
  return originalTimeSetting === undefined ? values : preserveUnchangedLegacyTime(values, originalTimeSetting);
}

export function nextExpandedShotId(currentShotId, requestedShotId) {
  return currentShotId === requestedShotId ? "" : requestedShotId;
}

export function planSceneBreakdownSceneSelection(currentSceneId, requestedSceneId, hasDraft) {
  if (!requestedSceneId || requestedSceneId === currentSceneId) {
    return { action: "stay", activeSceneId: currentSceneId, pendingSceneId: "" };
  }
  if (hasDraft) {
    return { action: "confirm", activeSceneId: currentSceneId, pendingSceneId: requestedSceneId };
  }
  return { action: "switch", activeSceneId: requestedSceneId, pendingSceneId: "" };
}

export function shouldRefreshSceneBreakdownDraft(dirty, currentDraft, freshDraft) {
  return !dirty || JSON.stringify(currentDraft) === JSON.stringify(freshDraft);
}

export function saveSceneBreakdownShot(
  apiClient,
  { projectId, shotId, form, expectedRevision, originalTimeSetting, directorRevision = false },
) {
  return apiClient.patchPipelineEntity(
    projectId,
    "shot",
    shotId,
    buildSceneBreakdownShotPayload(form, originalTimeSetting),
    expectedRevision,
    ...(directorRevision ? [true] : []),
  );
}
import { preserveUnchangedLegacyTime } from "./shot-time-setting.js";
