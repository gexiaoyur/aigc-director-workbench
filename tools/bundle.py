"""Build an offline zipapp and demo report next to prebuilt release archives."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED
import tarfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aigc_director import __version__


def verify(name):
    path = Path(name)
    if path.is_absolute() or ".." in path.parts or any(
        x in {".env", ".git", ".venv", "__pycache__", "node_modules", "private"} for x in path.parts
    ) or path.suffix.lower() in {".log", ".sqlite", ".pyc", ".db", ".pem", ".key", ".mp4", ".wav"}:
        raise ValueError(f"Unexpected release member: {name}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    folder = args.output.resolve()
    prefix = f"aigc_director_workbench-{__version__}"
    wheel = folder / f"{prefix}-py3-none-any.whl"
    source = folder / f"{prefix}.tar.gz"
    bundle = folder / f"aigc-director-{__version__}.pyz"
    sample = folder / "lantern.html"
    sums = folder / "SHA256SUMS.txt"
    if any(p.exists() for p in (bundle, sample, sums)):
        raise SystemExit("Use a fresh output directory; artifacts already exist")
    with tarfile.open(source) as archive:
        for entry in archive.getmembers():
            verify(entry.name)
            if not (entry.isfile() or entry.isdir()):
                raise ValueError("Source distributions cannot contain links")
    with ZipFile(wheel) as archive:
        for name in archive.namelist():
            verify(name)
        for required in ["aigc_director/demo.txt", "aigc_director/domain/shot-time-setting.v1.json"]:
            if required not in archive.namelist():
                raise ValueError("Missing package data: " + required)
    with ZipFile(bundle, "x", compression=ZIP_DEFLATED) as archive:
        archive.writestr("__main__.py", "from aigc_director.cli import main\nraise SystemExit(main())\n")
        for name in ["LICENSE", "aigc_director/__init__.py", "aigc_director/cli.py", "aigc_director/demo.txt",
                     "aigc_director/domain/__init__.py", "aigc_director/domain/stage_gate.py",
                     "aigc_director/services/__init__.py", "aigc_director/services/dialogue.py",
                     "aigc_director/services/finished_script_import_service.py"]:
            archive.write(ROOT / name, name)
    with tempfile.TemporaryDirectory() as empty:
        cmd = [sys.executable, "-I", "-S", "-X", "utf8", str(bundle)]
        p = subprocess.run([*cmd, "--demo", "--json"], cwd=empty, capture_output=True, check=True, timeout=30)
        if json.loads(p.stdout)["shot_count"] != 2:
            raise ValueError("Invalid bundled demo")
        subprocess.run([*cmd, str(ROOT / "examples/lantern.txt"), "--original",
                        str(ROOT / "examples/lantern-original.txt"), "--html", str(sample)],
                       cwd=empty, check=True, timeout=30)
    with sums.open("x", encoding="ascii", newline="\n") as out:
        for path in sorted([bundle, sample, wheel, source]):
            out.write(f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n")
    print(sums.read_text(encoding="ascii"))


if __name__ == "__main__":
    main()
