// Display-only DTO adapter. Never parse production requirements or change the
// original shot/form/patch value to match an approved effective parameter.
export function finishedShotSizePresentation(shot, { projectId, episodeId = shot?.episode_id, finishedProject = false } = {}) {
  const metadata = shot?.finished_effective_parameters;
  if (!finishedProject || !metadata || metadata.contract_version !== "finished-shot-parameters.v1"
    || !projectId || !episodeId || metadata.project_id !== projectId || metadata.episode_id !== episodeId
    || metadata.shot_id !== shot?.id || (shot.project_id && shot.project_id !== projectId)
    || (shot.episode_id && shot.episode_id !== episodeId)
    || !["applied", "conflict"].includes(metadata.status) || !metadata.parameter_hash) return null;
  const field = metadata.shot_size;
  if (!field || field.edit_field !== "shot_size" || !["director_resolution", "director_structure"].includes(field.basis)
    || String(field.raw_value ?? "") !== String(shot.shot_size ?? "")
    || !Array.isArray(field.requirement_keys) || !Array.isArray(field.resolution_source_refs)
    || !field.approved_source?.type || !field.approved_source.source_ref || !field.approved_source.version_ref
    || (field.source_value !== null && typeof field.source_value !== "string")) return null;
  if (field.basis === "director_structure" && (field.structure_source?.type !== "director_structure"
    || !field.structure_source.source_ref?.startsWith("shot-structure:SHOT-TX-")
    || !field.structure_source.version_ref)) return null;
  if (metadata.status === "applied" && (typeof field.value !== "string" || !field.value.trim())) return null;
  if (metadata.status === "conflict" && (field.value !== null || metadata.blocks_production !== true || !metadata.code || !metadata.message)) return null;
  return {
    status: metadata.status,
    effective: metadata.status === "applied" ? field.value : null,
    raw: field.raw_value,
    source: field.source_value,
    approvedValue: metadata.status === "conflict" && typeof field.approved_value === "string" ? field.approved_value : null,
    metadata,
  };
}
