"""Literal, speaker-aware comparison for an explicitly supplied dialogue script."""
from collections import defaultdict
import re

from .finished_script_import_service import _speech

# Only explicit speaker lines are counted. Narrative is not guessed as speech.
NON_SPEAKERS = frozenset({
    "画面", "场景", "场景光线", "画面与动作", "机位与运镜", "时间", "地点", "出场人物",
    "人物", "空间关系", "景别", "声音", "声效", "音效", "字幕", "出镜人物及状态",
})


def compare_dialogue(original, scenes):
    expected = defaultdict(list)
    actual = defaultdict(list)
    issues = []
    for line_no, line in enumerate(original.removeprefix("\ufeff").splitlines(), 1):
        line = re.sub(r"^台词[：:]\s*", "", line.strip())
        if not line or line == "无" or re.match(r"^(?:【?场景|镜头)\s*[一二三四五六七八九十百零〇两0-9]", line):
            continue
        if not re.match(r"^[^：:\n]{1,80}[：:]", line):
            continue
        if re.split(r"[:：]", line, 1)[0].strip() in NON_SPEAKERS:
            continue
        speech, errors = _speech(line, 0)
        if errors:
            issues.append({"code": "source_dialogue_invalid", "severity": "error",
                           "line": line_no, "message": "原稿台词无法解析，请检查说话人和台词正文。"})
        for item in speech:
            expected[item["speaker"]].append(item["text"])
    for scene in scenes:
        for shot in scene["shots"]:
            for item in shot["speech"]:
                actual[item["speaker"]].append((shot["shot_no"], item["text"]))
    for speaker in sorted(expected.keys() | actual.keys()):
        left = "".join(expected[speaker])
        right = "".join(text for _, text in actual[speaker])
        if left == right:
            continue
        first = next((i for i, (a, b) in enumerate(zip(left, right)) if a != b), min(len(left), len(right)))
        issue = {"code": "dialogue_mismatch", "severity": "error", "speaker": speaker,
                 "character": first + 1, "message": f"{speaker}：第 {first + 1} 个字符起与原稿不一致。"}
        offset = 0
        for number, text in actual[speaker]:
            offset += len(text)
            if first < offset:
                issue["shot_no"] = number
                break
        issues.append(issue)
    return issues
