export function mediaReviewHistoryPath(projectId, { mediaId, episodeId = "", shotId = "" }) {
  const query = new URLSearchParams({ entity_type: "media", entity_id: mediaId, limit: "2", offset: "0" });
  if (episodeId) query.set("episode_id", episodeId);
  if (shotId) query.set("shot_id", shotId);
  return `/projects/${encodeURIComponent(projectId)}/production-history/review?${query}`;
}

// The existing history endpoint orders newest first before limiting. A second
// row lets us detect equal timestamps instead of guessing between two decisions.
export function selectLatestSavedMediaReview(records, { projectId, mediaId, shotId = "", episodeId = "" }) {
  if (!projectId || !mediaId) return { review: null, ambiguous: false };
  const matches = (Array.isArray(records) ? records : []).filter((row) => row?.id
    && row.project_id === projectId && row.entity_type === "media" && row.entity_id === mediaId
    && (!row.record_type || row.record_type === "review")
    && (!shotId || row.shot_id === shotId) && (!episodeId || row.episode_id === episodeId));
  const time = (row) => {
    const value = Date.parse(row.created_at || row.occurred_at || "");
    return Number.isFinite(value) ? value : -Infinity;
  };
  const sorted = matches.slice().sort((left, right) => time(right) - time(left));
  const latest = sorted[0];
  if (!latest) return { review: null, ambiguous: false };
  if (sorted.some((row, index) => index > 0 && row.id !== latest.id && time(row) === time(latest)))
    return { review: null, ambiguous: true };
  return {
    review: {
      id: latest.id,
      result: String(latest.result ?? latest.status ?? "").trim() || "结论未记录",
      note: String(latest.note ?? ""),
      reviewer: String(latest.reviewer || ""),
      createdAt: String(latest.created_at || latest.occurred_at || ""),
    },
    ambiguous: false,
  };
}

export function savedMediaReviewNotePreview(note, limit = 64) {
  const text = String(note || "").replace(/\s+/g, " ").trim();
  if (!text) return "本次未填写说明";
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit).join("")}…` : text;
}
