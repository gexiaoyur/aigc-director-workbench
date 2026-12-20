"""Run the test suites, check data files and exercise the actual CLI offline."""
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def run(*cmd, cwd=ROOT, expected=0):
    result = subprocess.run(cmd, cwd=cwd, timeout=120)
    if result.returncode != expected:
        raise SystemExit(f"{cmd[0]} returned {result.returncode}, expected {expected}")


def main():
    sys.path.insert(0, str(ROOT))
    from aigc_director import __version__
    if json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"] != __version__:
        raise SystemExit("Version mismatch")
    for doc in [*ROOT.glob("*.md"), *(ROOT / "docs").glob("*.md")]:
        for target in re.findall(r"\]\(([^)\s]+)\)", doc.read_text(encoding="utf-8")):
            if "://" not in target and not target.startswith("#") and not (doc.parent / target.split("#")[0]).exists():
                raise SystemExit(f"Broken link in {doc.name}: {target}")
    py = [sys.executable, "-B", "-X", "utf8"]
    run(*py, "-m", "unittest", "discover", "-s", "tests")
    run("node", "--test", *sorted(str(p) for p in (ROOT / "frontend/tests").glob("*.test.mjs")))
    with tempfile.TemporaryDirectory() as name:
        output = Path(name) / "example.html"
        run(*py, "-S", "workbench.py", "examples/lantern.txt", "--original", "examples/lantern-original.txt",
            "--html", str(output))
        run(*py, "-S", "-m", "aigc_director", "examples/broken.txt", expected=1)
        html = output.read_text(encoding="utf-8")
        if "逐人台词一致" not in html or "<script" in html or html.count("<article>") != 2:
            raise SystemExit("Report smoke test failed")
    print(f"Director Workbench {__version__}: all checks passed")


if __name__ == "__main__":
    main()
