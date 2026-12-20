import json
from pathlib import Path
import unittest

from backend.app.domain import assets, image_derivations, shot, stage_gate
from backend.app.services.finished_script_import_service import FinishedImportError
from backend.app.services.storyboard_visual_contract import encode_finished_visual_request
from backend.app.services.finished_character_prompt_context import decode_finished_character_context
from workbench import inspect_board, report

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


class CoreTest(unittest.TestCase):
    def setUp(self):
        self.text = (EXAMPLES / "lantern.txt").read_text(encoding="utf8")

    def test_two_input_formats(self):
        for source in [self.text, (EXAMPLES / "lantern.json").read_text(encoding="utf8")]:
            data = inspect_board(source)
            self.assertTrue(data["can_import"])
            self.assertEqual((data["scene_count"], data["shot_count"]), (1, 2))
            first, last = data["scenes"][0]["shots"]
            link = last["speech"][0]
            self.assertEqual(link["continuation_from_no"], 1)
            self.assertFalse(link["on_screen"])
            self.assertEqual(first["speech"][0]["text"] + link["text"], "等风停了，我们就出发。")

    def test_wrong_or_missing_source(self):
        for case, expected in [
            (self.text.replace("镜头02", "镜头03"), "shot_sequence"),
            (self.text.replace("接镜头01", "接镜头02"), "invalid_continuation"),
            ("场景1\n镜头01\n台词：无", "missing_action"),
            ("场景1\n地点：码头", "empty_scene"),
        ]:
            data = inspect_board(case)
            self.assertFalse(data["can_import"])
            self.assertIn(expected, {issue["code"] for issue in data["issues"]})

    def test_duplicate_json_keys_are_rejected(self):
        with self.assertRaises(FinishedImportError):
            inspect_board('{"scenes":[],"scenes":[]}')

    def test_report_is_inert_and_inputs_affect_fingerprint(self):
        board = inspect_board(self.text.replace("火芯", "<script>alert(1)</script>"))
        html = report(board)
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotEqual(board["preview_hash"], inspect_board(self.text)["preview_hash"])

    def test_dialogue_is_locked(self):
        row = shot.normalize_agent_shot({"action": "灯亮。", "dialogue": "出发。"}, index=1, scene={})
        self.assertTrue(shot.validate_dialogue_lock(row))
        self.assertFalse(shot.validate_dialogue_lock({**row, "dialogue": "出发！"}))

    def test_invalid_camera_plan(self):
        with self.assertRaises(ValueError):
            shot.normalize_camera_motion_plan({"mode": "moving", "purpose": "追随", "phases": []})

    def test_parallel_approvals_are_not_inferred(self):
        for stage in ["character-design", "scene-design", "prop-design"]:
            self.assertEqual(stage_gate.direct_dependencies(stage), ("project-bible",))
        self.assertTrue(stage_gate.STAGE_BY_ID["scene-breakdown"].manual_unlock)
        self.assertEqual(stage_gate.direct_dependencies("image-production"), ("storyboard",))
        self.assertEqual(assets.AssetVersionCreate().review_status, "待审核")

    def test_visual_context_round_trip(self):
        source = {"shot": {"action": "灯光映在水面。", "references": []}}
        self.assertEqual(decode_finished_character_context(encode_finished_visual_request(source)), source)


if __name__ == "__main__":
    unittest.main()
