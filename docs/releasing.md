# Release procedure

1. Review public scope and contributor rights. Work on a clean checkout of
   the public repository only. Do not copy a studio tree, credentials or production fixtures.
2. Update `aigc_director/__init__.py`, `package.json` and the changelog together.
3. Install development requirements in a fresh environment with Python 3.11+
   and Node.js 22.12+ on PATH. Run from the repository root:

```sh
python -m pip install build -r backend/requirements.txt
python -X utf8 tools/check.py
python -m build
python -X utf8 tools/bundle.py dist
```

4. Inspect archive contents. Install the wheel in a second empty environment;
   outside the checkout, run `aigc-director --demo --json`. Verify the
   downloaded zipapp works with `python -I -S`. Test both examples and the
   intentionally invalid example. The optional models require Pydantic 2.
5. Publish a versioned tag pointing to the tested commit. Attach the wheel,
   source tarball, standalone zipapp, sample HTML and SHA256SUMS.txt to GitHub
   Releases. Re-download and check every digest. Do not overwrite a release.
6. For CI, [ci.yml](ci.yml) is an opt-in template. A maintainer with workflow
   permissions can review it and copy it into `.github/workflows/ci.yml`.
   The template has read-only contents permissions, no secrets or deployment
   step and no production services. Its presence here is not a passing CI run.
