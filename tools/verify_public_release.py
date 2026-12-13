"""Verify a Nabu public source download and optionally prepare local diagnostics."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from build_identity import (
    COMMIT, MANIFEST, PUBLIC_MANIFEST, STATIC_MANIFEST, _atomic_json, _labels,
    release_config, runtime_identity, schema_issues, source_files,
)


def verify(root, prepare=False):
    receipt = json.loads((root / STATIC_MANIFEST).read_text(encoding="utf-8"))
    mirror = json.loads((root / PUBLIC_MANIFEST).read_text(encoding="utf-8"))
    commit = receipt.get("sourceCommit", "")
    if not isinstance(commit, str) or not COMMIT.fullmatch(commit):
        raise ValueError("Invalid public release commit.")
    config = release_config(root)
    files = source_files(root)
    expected = _labels(config, commit, files, False)
    if expected != receipt or receipt != mirror or schema_issues(root, config):
        raise ValueError("Public release checksum or version mismatch.")
    if prepare:
        if not (root / MANIFEST).exists():
            _atomic_json(root / MANIFEST, {**receipt, "files": files})
        if runtime_identity(root)["integrityStatus"] != "matched":
            raise ValueError("The local build differs from this release.")
    return commit


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", action="store_true", help="Prepare local build diagnostics after verification.")
    args = parser.parse_args()
    try:
        print("Verified Nabu public release " + verify(ROOT, args.prepare))
    except (OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
