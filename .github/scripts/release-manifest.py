#!/usr/bin/env python3
"""Check the release inventory and assemble the manifest from verified receipts."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import runpy


ROOT = Path(__file__).resolve().parents[2]
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")


def inventory():
    items = json.loads(os.environ["IMAGE_MATRIX"])["include"]
    names = [item["name"] for item in items]
    expected = set(runpy.run_path(ROOT / "scripts/verify-release.py")["SERVICES"])
    if len(names) != len(set(names)) or set(names) != expected:
        missing = sorted(expected - set(names))
        unexpected = sorted(set(names) - expected)
        raise ValueError(f"Release inventory differs from the deployment contract. Missing: {missing}. Unexpected: {unexpected}.")
    return sorted(names)


def assemble(receipts, output, names):
    repository = os.environ["GITHUB_REPOSITORY"]
    revision = os.environ["GITHUB_SHA"]
    run_id = os.environ["GITHUB_RUN_ID"]
    attempt = os.environ["GITHUB_RUN_ATTEMPT"]
    web_host = os.environ["STAGING_WEB_HOST"]
    ref = os.environ["GITHUB_REF"]
    if ref != "refs/heads/develop" or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Invalid release source ref or revision.")

    expected_dirs = {f"verified-release-{attempt}-{name}" for name in names}
    if {path.name for path in receipts.iterdir()} != expected_dirs:
        raise ValueError("The verified image receipt set is incomplete or has unexpected entries.")

    images = {}
    evidence = {}
    for name in names:
        folder = receipts / f"verified-release-{attempt}-{name}"
        receipt = json.loads((folder / "receipt.json").read_text())
        expected = dict(name=name, revision=revision, run_id=run_id, attempt=attempt, web_host=web_host)
        if any(receipt.get(key) != value for key, value in expected.items()):
            raise ValueError(f"{name}: receipt does not belong to the approved attempt.")
        package = f"ghcr.io/{repository.split('/')[0].lower()}/circleup-{name}"
        if receipt["package"] != package or not DIGEST.fullmatch(receipt["digest"]):
            raise ValueError(f"{name}: invalid package or registry digest.")
        if not DIGEST.fullmatch(receipt["config_digest"]) or not DIGEST.fullmatch(receipt["image_id"]):
            raise ValueError(f"{name}: invalid image config or build identity.")
        sbom = (folder / "sbom.spdx.json").read_bytes()
        if hashlib.sha256(sbom).hexdigest() != receipt["sbom_sha256"]:
            raise ValueError(f"{name}: SBOM checksum mismatch.")
        images[name] = f"{package}@{receipt['digest']}"
        evidence[name] = {
            "config_digest": receipt["config_digest"],
            "scanned_image_id": receipt["image_id"],
            "sbom_sha256": receipt["sbom_sha256"],
        }
        output.joinpath(f"{name}.spdx.json").write_bytes(sbom)

    manifest = {
        "repository": repository,
        "revision": revision,
        "ref": ref,
        "workflow_run_id": int(run_id),
        "workflow_run_attempt": int(attempt),
        "frontend": {"web_host": web_host, "admin_base": "/admin/"},
        "images": images,
        "evidence": evidence,
    }
    output.joinpath("release.json").write_text(json.dumps(manifest, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipts", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if bool(args.receipts) != bool(args.output):
        parser.error("Provide both --receipts and --output to assemble a manifest.")
    try:
        names = inventory()
        if args.receipts:
            args.output.mkdir(parents=True, exist_ok=True)
            assemble(args.receipts, args.output, names)
        print(f"Verified release inventory of {len(names)} application images.")
    except (KeyError, TypeError, ValueError, OSError) as exc:
        parser.exit(1, f"Release rejected: {exc}\n")


if __name__ == "__main__":
    main()
