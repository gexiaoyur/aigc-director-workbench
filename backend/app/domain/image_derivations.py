from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ImageDerivationOperationType(StrEnum):
    RESTORE = "restore"
    UPSCALE = "upscale"
    EXPRESSION = "expression"


class ImageDerivationRelationType(StrEnum):
    RESTORED_FROM = "restored_from"
    UPSCALED_FROM = "upscaled_from"
    DERIVED_FROM = "derived_from"


class CharacterExpressionEmotion(StrEnum):
    NEUTRAL = "neutral"
    JOY = "joy"
    SADNESS = "sadness"
    ANGER = "anger"
    FEAR = "fear"
    SURPRISE = "surprise"
    SUSPICION = "suspicion"
    DISGUST = "disgust"
    RESTRAINT = "restraint"
    TENSION = "tension"
    FATIGUE = "fatigue"


class CharacterExpressionIntensity(StrEnum):
    SUBTLE = "subtle"
    OBVIOUS = "obvious"
    STRONG = "strong"


class CharacterExpressionRegion(StrEnum):
    BROWS_EYES = "brows_eyes"
    MOUTH = "mouth"
    BROWS_EYES_MOUTH = "brows_eyes_mouth"


RELATION_FOR_OPERATION: dict[
    ImageDerivationOperationType, ImageDerivationRelationType
] = {
    ImageDerivationOperationType.RESTORE: (
        ImageDerivationRelationType.RESTORED_FROM
    ),
    ImageDerivationOperationType.UPSCALE: (
        ImageDerivationRelationType.UPSCALED_FROM
    ),
    ImageDerivationOperationType.EXPRESSION: (
        ImageDerivationRelationType.DERIVED_FROM
    ),
}


class ImageDerivationOperationCreate(BaseModel):
    """A frozen request for one director-triggered image derivative.

    Provider attempts deliberately do not live on this object.  Task Center
    links every attempt with ``source_type=image_derivation`` and
    ``source_id=<operation id>`` so retry history remains authoritative there.
    """

    project_id: str = Field(min_length=1, max_length=160)
    episode_id: str = Field(default="", max_length=160)
    scene_id: str = Field(default="", max_length=160)
    shot_id: str = Field(default="", max_length=160)
    owner_type: str = Field(default="", max_length=80)
    owner_id: str = Field(default="", max_length=160)
    source_media_id: str = Field(default="", max_length=160)
    source_asset_id: str = Field(min_length=1, max_length=160)
    source_asset_version_id: str = Field(min_length=1, max_length=160)
    operation_type: ImageDerivationOperationType
    profile: str = Field(default="", max_length=120)
    target_preset: str = Field(default="", max_length=120)
    scale_factor: int = Field(default=1, ge=1, le=4)
    preserve_aspect: bool = True
    output_format: str = Field(default="png", pattern="^png$")
    idempotency_key: str = Field(min_length=1, max_length=320)
    request_fingerprint: str = Field(min_length=16, max_length=128)
    expected_width: int = Field(default=0, ge=0)
    expected_height: int = Field(default=0, ge=0)
    expected_pixels: int = Field(default=0, ge=0)
    workflow_id: str = Field(default="", max_length=240)
    workflow_version: str = Field(default="", max_length=120)
    workflow_hash: str = Field(default="", max_length=128)
    model_id: str = Field(default="", max_length=320)
    model_hash: str = Field(default="", max_length=128)
    request: dict[str, Any] = Field(default_factory=dict)
    workflow_snapshot: dict[str, Any] = Field(default_factory=dict)
    safety_snapshot: dict[str, Any] = Field(default_factory=dict)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_dimensions(self) -> "ImageDerivationOperationCreate":
        if bool(self.expected_width) != bool(self.expected_height):
            raise ValueError("预计输出宽高必须同时提供")
        if self.expected_width and self.expected_pixels not in {
            0,
            self.expected_width * self.expected_height,
        }:
            raise ValueError("预计总像素与预计宽高不一致")
        return self


class ImageDerivationResultCreate(BaseModel):
    operation_id: str = Field(min_length=1, max_length=160)
    output_ordinal: int = Field(default=0, ge=0)
    file_path: str = Field(default="", max_length=2000)
    remote_url: str = Field(default="", max_length=8000)
    thumbnail_path: str = Field(default="", max_length=2000)
    proxy_path: str = Field(default="", max_length=2000)
    mime_type: str = Field(default="", max_length=160)
    size_bytes: int = Field(default=0, ge=0)
    width: int = Field(default=0, ge=0)
    height: int = Field(default=0, ge=0)
    sha256: str = Field(default="", max_length=128)
    provider: str = Field(default="comfyui-local", max_length=160)
    model: str = Field(default="", max_length=240)
    model_version: str = Field(default="", max_length=160)
    task_id: str = Field(default="", max_length=160)
    parameters: dict[str, Any] = Field(default_factory=dict)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_media_identity(self) -> "ImageDerivationResultCreate":
        if not self.file_path and not self.remote_url:
            raise ValueError("图片处理结果必须包含归档路径或远程地址")
        if bool(self.width) != bool(self.height):
            raise ValueError("结果图片宽高必须同时提供")
        return self


class ImageDerivationDirectorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_media_id: str = Field(default="", max_length=160)
    source_asset_id: str = Field(default="", max_length=160)
    source_asset_version_id: str = Field(min_length=1, max_length=160)
    parent_operation_id: str = Field(default="", max_length=160)
    operation: str = Field(min_length=1, max_length=240)
    restore_style: str = Field(default="", max_length=40)
    resolution_profile: str = Field(default="", max_length=40)
    scale_factor: int = Field(default=1, ge=1, le=4)
    preserve_aspect: bool = True
    output_format: str = Field(default="png", pattern="^png$")
    project_id: str = Field(default="", max_length=160)
    episode_id: str = Field(default="", max_length=160)
    scene_id: str = Field(default="", max_length=160)
    shot_id: str = Field(default="", max_length=160)
    owner_type: str = Field(default="", max_length=80)
    owner_id: str = Field(default="", max_length=160)
    mask_id: str = Field(default="", max_length=160)
    character_id: str = Field(default="", max_length=160)
    emotion: CharacterExpressionEmotion | None = None
    intensity: CharacterExpressionIntensity | None = None
    region: CharacterExpressionRegion | None = None
    strict_identity: bool = True
    custom_requirement: str = Field(default="", max_length=2000)
    # Comfy KSampler accepts a signed 64-bit seed. Existing SeedVR2/UltraSharp
    # operations remain capped to their reviewed 32-bit contract below.
    seed: int = Field(default=42, ge=0, le=2**63 - 1)
    idempotency_key: str = Field(default="", max_length=320)

    @model_validator(mode="after")
    def validate_operation_contract(self) -> "ImageDerivationDirectorRequest":
        valid = {
            "image.restore.seedvr2.faithful.2k": ("faithful", "2k", 1),
            "image.restore.seedvr2.faithful.4k": ("faithful", "4k", 1),
            "image.restore.seedvr2.cinematic.2k": ("cinematic", "2k", 1),
            "image.restore.seedvr2.cinematic.4k": ("cinematic", "4k", 1),
            "image.upscale.ultrasharp.4x": ("", "", 4),
            "character.expression.v3": ("", "", 1),
        }
        expected = valid.get(self.operation)
        if expected is None:
            raise ValueError("未知的图片派生操作")
        if (self.restore_style, self.resolution_profile, self.scale_factor) != expected:
            raise ValueError("图片处理操作与风格、档位或倍率不一致")
        if not self.preserve_aspect:
            raise ValueError("第一版图片处理必须保持原比例")
        expression_fields = {
            "mask_id": self.mask_id,
            "character_id": self.character_id,
            "emotion": self.emotion,
            "intensity": self.intensity,
            "region": self.region,
            "custom_requirement": self.custom_requirement,
        }
        if self.operation == "character.expression.v3":
            missing = [
                name
                for name in ("mask_id", "character_id", "emotion", "intensity", "region")
                if not expression_fields[name]
            ]
            if missing:
                raise ValueError("人物表情微调缺少业务参数：" + "、".join(missing))
        else:
            if self.seed > 2**32 - 1:
                raise ValueError("高清修复和四倍放大的seed不能超过2^32-1")
            if any(
                value not in {"", None}
                for value in expression_fields.values()
            ) or not self.strict_identity:
                raise ValueError("高清修复和四倍放大不接受表情微调参数")
        return self


class ImageDerivationBatchDirectorRequest(BaseModel):
    """One explicit director batch; every item remains an independent FIFO task."""

    idempotency_key: str = Field(min_length=1, max_length=240)
    items: list[ImageDerivationDirectorRequest] = Field(
        min_length=1, max_length=32
    )

    @model_validator(mode="after")
    def validate_unique_items(self) -> "ImageDerivationBatchDirectorRequest":
        identities = [
            (item.source_asset_version_id, item.operation)
            for item in self.items
        ]
        if len(set(identities)) != len(identities):
            raise ValueError("同一批次不能重复处理同一图片版本和同一操作")
        return self


def relation_for_operation(
    operation_type: ImageDerivationOperationType | str,
) -> ImageDerivationRelationType:
    return RELATION_FOR_OPERATION[ImageDerivationOperationType(operation_type)]
