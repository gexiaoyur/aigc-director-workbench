from __future__ import annotations

"""项目生产阶段与依赖图的唯一领域定义。

页面、API 和服务都从这里读取阶段顺序，避免各自维护一套相互漂移的常量。
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class StageDefinition:
    id: str
    code: str
    title: str
    gate: str
    optional: bool = False
    manual_unlock: bool = False

    def public(self) -> dict[str, str | bool]:
        return {
            "id": self.id,
            "code": self.code,
            "title": self.title,
            "gate": self.gate,
            "optional": self.optional,
            "manual_unlock": self.manual_unlock,
        }


STAGE_DEFINITIONS: tuple[StageDefinition, ...] = (
    StageDefinition("script-final", "01", "剧本分析", "最终版剧本通过"),
    StageDefinition("project-bible", "02", "项目结构总纲", "项目结构总纲通过"),
    StageDefinition("character-design", "03", "角色图", "角色卡与一致性资产通过"),
    StageDefinition("scene-design", "04", "场景图", "场景设定与纯场景母版通过"),
    StageDefinition("prop-design", "05", "道具图", "关键道具设定通过"),
    StageDefinition(
        "scene-breakdown",
        "06",
        "镜头拆解",
        "本集场景与具体镜头版本全部通过",
        manual_unlock=True,
    ),
    StageDefinition("storyboard", "07", "分镜设计", "本场景分镜全部通过"),
    StageDefinition("image-production", "08", "分镜图生成", "每镜头至少一张主图通过"),
    StageDefinition("video-prompts", "09", "分镜视频提示词", "导演审阅版通过"),
    StageDefinition("video-production", "10", "视频生产", "每镜头主视频通过"),
    StageDefinition("rough-cut", "11", "本地无损粗剪", "可选，可跳过", optional=True),
    StageDefinition("archive", "12", "归档交付", "交付包生成"),
)

STAGES: tuple[dict[str, str | bool], ...] = tuple(item.public() for item in STAGE_DEFINITIONS)
STAGE_IDS: tuple[str, ...] = tuple(item.id for item in STAGE_DEFINITIONS)
STAGE_BY_ID = {item.id: item for item in STAGE_DEFINITIONS}

INTERNAL_TO_DISPLAY = {
    "locked": "未解锁",
    "ready": "可开始",
    "working": "制作中",
    "awaiting_review": "待审核",
    "approved": "已通过",
    "reopened": "返回修改",
    "blocked": "已阻塞",
    "stale": "需复核",
}


def stage_index(stage_id: str) -> int:
    try:
        return STAGE_IDS.index(stage_id)
    except ValueError:
        return 0


# 只有需要例外的阶段才登记；其余回落到“取列表前一个”的默认依赖。
# 人景物前置：三个图并行，统一依赖项目结构总纲，彼此无依赖。
# scene-breakdown 依赖登记为 project-bible：供 approve_stage 的前置校验使用；
# 但它是 manual_unlock 阶段，refresh_readiness 不会因依赖满足而自动解锁，
# 只有导演手动解锁接口能把它从 locked 提升为 ready。
STAGE_DEPENDENCIES: dict[str, tuple[str, ...]] = {
    "character-design": ("project-bible",),
    "scene-design": ("project-bible",),
    "prop-design": ("project-bible",),
    "scene-breakdown": ("project-bible",),
}

# 并行阶段组：同组内任意顺序推进，不触发 advance_stage 的“不能跨越”校验。
PARALLEL_STAGE_GROUPS: tuple[frozenset[str], ...] = (
    frozenset({"character-design", "scene-design", "prop-design"}),
)


def direct_dependencies(stage_id: str) -> tuple[str, ...]:
    if stage_id in STAGE_DEPENDENCIES:
        return STAGE_DEPENDENCIES[stage_id]
    index = stage_index(stage_id)
    return () if index == 0 else (STAGE_IDS[index - 1],)


def in_parallel_group(stage_a: str, stage_b: str) -> bool:
    """判断两个阶段是否属于同一个并行组（同组可任意顺序推进）。"""
    return any(
        stage_a in group and stage_b in group for group in PARALLEL_STAGE_GROUPS
    )


def downstream_stages(stage_id: str) -> tuple[str, ...]:
    index = stage_index(stage_id)
    return STAGE_IDS[index + 1 :]


def upstream_stages(stage_id: str) -> tuple[str, ...]:
    return STAGE_IDS[: stage_index(stage_id)]


def display_status(status: str) -> str:
    return INTERNAL_TO_DISPLAY.get(status, status or "未解锁")
