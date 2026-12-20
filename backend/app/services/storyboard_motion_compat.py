"""Read-only interpretation of an explicit legacy camera lock, never a path generator."""
from __future__ import annotations

import math
import re

_LOCK = re.compile(r"^(?:固定机位|静止机位|锁定机位|固定镜头)(?=$|[，,。；;.!！])")
_INTERVAL = re.compile(r"^([0-9]+(?:\.[0-9]+)?)\s*(?:至|到|[-–—~～])\s*([0-9]+(?:\.[0-9]+)?)\s*秒\s*[，,]?\s*")
_MOVE = re.compile(
    r"推拉|推镜|推近|推向|推进|拉远|拉近|后拉|后退|后移|前移|平移|横移|"
    r"摇摄|摇移|摇镜|横摇|上摇|下摇|俯仰|升降|环绕|绕行|运镜|变焦|滚转|"
    r"震镜|震屏|甩镜|摇晃|移动|转动|旋转|转向|跟拍|抖动|"
    r"\b(?:pan|tilt|dolly|zoom|tracking|crane)\b", re.I,
)
_CAMERA = re.compile(r"摄影机|摄像机|相机|机位|机身|镜头")
_NEGATIVE = re.compile(r"^(?:(?:摄影机|摄像机|相机|机位|机身|镜头|全程)\s*)?(?:不(?!但|仅|是)|无(?!法)|禁止|不得|避免)")
_SUBJECT = re.compile(r"^(?:人物|主体|演员|角色|主角|环境|道具|运动全部来自|运动全部由|只由|仅由|吞镜由)")


def explicit_legacy_lock(text: str, duration: object) -> dict | None:
    """Accept a whole-shot declarative lock with non-conflicting elaboration.

    Focus changes and subject actions are not camera translation. Ambiguous,
    mixed or partial-time instructions stay unresolved for the per-shot report.
    No numerical phases, purpose, approval or stored data are manufactured.
    """
    value = text.strip()
    remainder = value
    interval = _INTERVAL.match(remainder)
    if interval:
        try:
            seconds = float(duration)
            if (not math.isfinite(seconds) or seconds <= 0 or float(interval[1]) != 0
                    or not math.isclose(float(interval[2]), seconds, rel_tol=0, abs_tol=1e-9)):
                return None
        except (TypeError, ValueError):
            return None
        remainder = remainder[interval.end():]
    lock = _LOCK.match(remainder)
    if not lock:
        return None
    tail = remainder[lock.end():]
    if re.search(r"看似|看起来|仿佛|可能|或许|暂定|待定|视情况|是否|不再|不是|并非|改为|转为|取消固定|解除锁定|"
                 r"不得不|不能不|无[须需]|不需要|不排除|不禁止|不限制|不妨|"
                 r"仅(?:前|后|在)|只在|前半段|后半段|其余", tail):
        return None
    # Splitting contrast prevents '不推拉但横移' from becoming a negative-only
    # clause. A named subject never grants a later camera clause an exception.
    for clause in re.split(r"[，,。；;!！\n]|但是|但|然而|随后|然后|接着|而是|而向|而用|并继续|也要|也能", tail):
        clause = clause.strip()
        interval = _INTERVAL.match(clause)
        if interval:
            clause = clause[interval.end():].strip()
        if not _MOVE.search(clause):
            continue
        if _NEGATIVE.match(clause):
            continue
        if _SUBJECT.match(clause):
            # '人物向镜头移动' uses camera as an object/destination, not the
            # moving subject. Any remaining camera mention remains conservative.
            subject_clause = re.sub(r"(?:向|朝|至|背对|面向)(?:摄影机|摄像机|相机|机位|机身|镜头)", "", clause)
            if not _CAMERA.search(subject_clause):
                continue
        return None
    return {"mode": "locked", "purpose": value, "phases": []}
