import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from aigc_director import __version__
from aigc_director.cli import inspect_board

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"


class CommandTests(unittest.TestCase):
    def cli(self, *args, expected=0):
        # No site packages: the CLI must work without Pydantic or an API key.
        p = subprocess.run(
            [sys.executable, "-B", "-S", "-X", "utf8", "-m", "aigc_director", *map(str, args)],
            cwd=ROOT, capture_output=True, encoding="utf-8", timeout=15,
        )
        self.assertEqual(p.returncode, expected, p.stderr + p.stdout[:400])
        self.assertNotIn("Traceback", p.stderr)
        return p

    def test_demo_and_version(self):
        self.assertIn(__version__, self.cli("--version").stdout)
        board = json.loads(self.cli("--demo", "--aspect", "9:16", "--json").stdout)
        self.assertEqual(board["aspect_ratio"], "9:16")
        self.assertEqual(board["dialogue_check"], "not_requested")
        self.assertEqual(board["source_kind"], "local_storyboard_preview")
        self.assertEqual(board["shot_count"], 2)
        self.assertEqual((ROOT / "aigc_director/demo.txt").read_text(encoding="utf-8"),
                         (EXAMPLES / "lantern.txt").read_text(encoding="utf-8"))

    def test_output_is_local_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder, "两镜 预览.html")
            self.cli("--demo", "--html", output)
            before = output.read_bytes()
            self.assertIn("灯亮之前", before.decode())
            self.assertNotIn("<script", before.decode())
            self.cli(EXAMPLES / "broken.txt", "--html", output, expected=2)
            self.assertEqual(output.read_bytes(), before)

    def test_rejected_input_has_diagnostics(self):
        bad = self.cli(EXAMPLES / "broken.txt", "--json", expected=1)
        self.assertFalse(json.loads(bad.stdout)["can_import"])
        self.assertIn("shot_sequence", bad.stdout)
        self.assertIn("invalid_continuation", bad.stdout)
        self.cli("--demo", "--aspect", "0:0", expected=2)
        self.cli("--demo", EXAMPLES / "lantern.txt", expected=2)
        self.cli("missing-storyboard.txt", expected=2)

    def test_original_and_board(self):
        source = EXAMPLES / "lantern-original.txt"
        for board in ["lantern.txt", "lantern.json"]:
            p = self.cli(EXAMPLES / board, "--original", source, "--json")
            self.assertEqual(json.loads(p.stdout)["dialogue_check"], "match")

    def test_bad_utf8_and_malformed_json(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder, "input.txt")
            for body in [b"\xff", b"{", b'{"scenes":1}', b'{"schema_version":1.0,"scenes":[]}']:
                file.write_bytes(body)
                self.cli(file, expected=2)


class ContinuityTests(unittest.TestCase):
    def setUp(self):
        self.board = (EXAMPLES / "lantern.txt").read_text(encoding="utf-8")
        self.original = (EXAMPLES / "lantern-original.txt").read_text(encoding="utf-8")

    def test_dialogue_changes_are_located(self):
        changed = self.board.replace("出发。", "回家。")
        result = inspect_board(changed, self.original)
        self.assertFalse(result["can_import"])
        error = next(x for x in result["issues"] if x["code"] == "dialogue_mismatch")
        self.assertEqual((error["speaker"], error["shot_no"], error["character"]), ("守灯人", 2, 9))

    def test_missing_extra_and_wrong_speaker(self):
        for source in ["没有对白", "守灯人：等风停了，我们就出发。快！", "船长：等风停了，我们就出发。"]:
            self.assertEqual(inspect_board(self.board, source)["dialogue_check"], "mismatch")

    def test_bom_chinese_numbers_and_duplicate_fields(self):
        text = "\ufeff" + self.board.replace("镜头01", "镜头一")
        self.assertTrue(inspect_board(text, self.original)["can_import"])
        self.assertEqual(inspect_board(text)["title"], "灯亮之前")
        self.assertFalse(inspect_board(text.replace("接镜头一", "接镜头甲"))["can_import"])
        self.assertFalse(inspect_board(text + "\n字幕：重复")["can_import"])
        self.assertTrue(inspect_board("\ufeff场景1\n镜头01\n画面与动作：灯亮。")["can_import"])
