from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class AssetType(StrEnum):
    IMAGE = "image"
    VIDEO = "video"
    AUDIO = "audio"
    TEXT_LAYER = "text-layer"
    CHARACTER_PACK = "character-pack"
    LOCATION_PACK = "location-pack"
    PROP_PACK = "prop-pack"
    PROMPT = "prompt"
    PREVIS = "previs"
    SHOT_CONTROL_PACKAGE = "shot-control-package"
    QUALITY_REPORT = "quality-report"
    PREMIERE_PROJECT = "premiere-project"


class AssetRole(StrEnum):
    MAIN = "main"
    BACKUP = "backup"
    REJECTED = "rejected"
    CUSTOM_MASTER = "custom-master"


class AssetCreate(BaseModel):
    project_id: str = Field(min_length=1, max_length=160)
    asset_type: str = Field(min_length=1, max_length=80)
    logical_name: str = Field(min_length=1, max_length=240)
    owner_type: str = Field(default="", max_length=80)
    owner_id: str = Field(default="", max_length=160)
    status: str = Field(default="待确认", max_length=80)
    tag: str = Field(default="", max_length=240)
    visual: str = Field(default="asset", max_length=80)
    notes: str = Field(default="", max_length=4000)
    scope: str = Field(default="project", pattern="^(project|global|independent)$")
    source_kind: str = Field(default="", max_length=120)
    source_id: str = Field(default="", max_length=240)
    origin_path: str = Field(default="", max_length=2000)


class AssetVersionCreate(BaseModel):
    file_path: str = Field(default="", max_length=2000)
    remote_url: str = Field(default="", max_length=8000)
    thumbnail_path: str = Field(default="", max_length=2000)
    proxy_path: str = Field(default="", max_length=2000)
    mime_type: str = Field(default="", max_length=160)
    size_bytes: int = Field(default=0, ge=0)
    width: int = Field(default=0, ge=0)
    height: int = Field(default=0, ge=0)
    duration_ms: int = Field(default=0, ge=0)
    sha256: str = Field(default="", max_length=128)
    provider: str = Field(default="", max_length=160)
    model: str = Field(default="", max_length=240)
    model_version: str = Field(default="", max_length=160)
    prompt_id: str = Field(default="", max_length=160)
    negative_prompt: str = Field(default="", max_length=40_000)
    parameters: dict[str, Any] = Field(default_factory=dict)
    task_id: str = Field(default="", max_length=160)
    role: AssetRole = AssetRole.BACKUP
    review_status: str = Field(default="待审核", max_length=80)
    is_final: bool = False
    rank_no: int = Field(default=0, ge=0)
    director_note: str = Field(default="", max_length=4000)
    rejected_reason: str = Field(default="", max_length=4000)
    original_file_path: str = Field(default="", max_length=2000)
    source_kind: str = Field(default="", max_length=120)
    source_id: str = Field(default="", max_length=240)
    # Image derivatives remain versions of the same logical asset.  These
    # fields are mirrored by provenance_edges so older databases can still
    # expose the tree before the additive migration is applied.
    parent_version_id: str = Field(default="", max_length=160)
    root_version_id: str = Field(default="", max_length=160)
    derivation_depth: int = Field(default=0, ge=0)
    derivation_operation_id: str = Field(default="", max_length=160)


class AssetUpdate(BaseModel):
    logical_name: str | None = Field(default=None, min_length=1, max_length=240)
    owner_type: str | None = Field(default=None, max_length=80)
    owner_id: str | None = Field(default=None, max_length=160)
    status: str | None = Field(default=None, max_length=80)
    tag: str | None = Field(default=None, max_length=240)
    notes: str | None = Field(default=None, max_length=4000)
    expected_revision: int | None = Field(default=None, ge=1)


class AssetVersionUpdate(BaseModel):
    role: AssetRole | None = None
    review_status: str | None = Field(default=None, max_length=80)
    is_final: bool | None = None
    expected_revision: int | None = Field(default=None, ge=1)


class AssetReviewDecision(BaseModel):
    decision: str = Field(pattern="^(main|backup|rejected)$")
    director_note: str = Field(default="", max_length=4000)
    expected_revision: int | None = Field(default=None, ge=1)


class AssetPurgeRequest(BaseModel):
    confirmation: str
    delete_managed_files: bool = False
    note: str = Field(default="", max_length=1000)


class AssetRecycleRequest(BaseModel):
    dependency_action: str = Field(
        default="safe", pattern="^(safe|replace|unlink|force)$"
    )
    replacement_asset_id: str = Field(default="", max_length=160)


class IdentityPackUpdate(BaseModel):
    lock_mode: str | None = Field(
        default=None, pattern="^(strong|balanced|high-freedom)$"
    )
    immutable: dict[str, Any] | None = None
    performance: dict[str, Any] | None = None
    styling: dict[str, Any] | None = None
    lora: dict[str, Any] | None = None
    status: str | None = Field(default=None, max_length=80)
    view_asset_strategy: str | None = Field(
        default=None, pattern="^(detailed_multiview|unified_three_view)$"
    )
    identity_description: str | None = Field(default=None, max_length=12_000)
    note: str = Field(default="", max_length=2000)
    expected_revision: int | None = Field(default=None, ge=1)


class IdentityViewUpdate(BaseModel):
    asset_version_id: str = Field(default="", max_length=160)
    status: str = Field(default="ready", max_length=80)
    action: str = Field(
        default="bind", pattern="^(bind|unbind|adopt_suggestion|allow_auto)$"
    )
    binding_source: str = Field(
        default="director_manual",
        pattern="^(director_manual|director_upload|system_auto|system_suggestion|manual_restore)$",
    )
    note: str = Field(default="", max_length=2000)
    expected_revision: int | None = Field(default=None, ge=1)
    expected_pack_revision: int | None = Field(default=None, ge=1)


class IdentityPackAutoMatchRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    allow_replace_manual: bool = False
    confirm_manual_replacement: bool = False
    note: str = Field(default="", max_length=2000)


class IdentityPackRestoreRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    note: str = Field(default="", max_length=2000)


class ShotAssetBindingUpdate(BaseModel):
    action: str = Field(
        default="bind", pattern="^(bind|unbind|lock_current|allow_auto)$"
    )
    asset_version_id: str = Field(default="", max_length=160)
    note: str = Field(default="", max_length=2000)
    expected_revision: int | None = Field(default=None, ge=1)
    expected_binding_revision: int = Field(ge=1)


class ShotAssetBindingRestoreRequest(BaseModel):
    expected_binding_revision: int = Field(ge=1)
    note: str = Field(default="", max_length=2000)


class ProvenanceEdgeCreate(BaseModel):
    project_id: str = Field(default="", max_length=160)
    parent_type: str = Field(min_length=1, max_length=80)
    parent_id: str = Field(min_length=1, max_length=160)
    child_type: str = Field(min_length=1, max_length=80)
    child_id: str = Field(min_length=1, max_length=160)
    relation_type: str = Field(min_length=1, max_length=80)
    metadata: dict[str, Any] = Field(default_factory=dict)


class AssetLinkCreate(BaseModel):
    project_id: str = Field(default="", max_length=160)
    asset_id: str = Field(min_length=1, max_length=160)
    target_type: str = Field(min_length=1, max_length=80)
    target_id: str = Field(min_length=1, max_length=160)
    relation_type: str = Field(default="belongs_to", min_length=1, max_length=80)
    metadata: dict[str, Any] = Field(default_factory=dict)
