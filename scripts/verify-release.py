#!/usr/bin/env python3
"""Validate the shape of a trusted CI manifest and render non-secret Compose inputs."""

import argparse
import ipaddress
import json
import re
from pathlib import Path

SERVICES = (
    "auth-service", "user-service", "group-service", "expense-service", "event-service",
    "media-service", "call-service", "report-service", "location-service",
    "notification-service", "chat-service", "gateway", "member-web", "admin-portal",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--revision", required=True, help="Approved develop commit (full SHA)")
    parser.add_argument("--web-host", required=True)
    parser.add_argument("--admin-cidr", required=True)
    args = parser.parse_args()

    try:
        data = json.loads(args.manifest.read_text())
        if not isinstance(data, dict) or not re.fullmatch(r"[0-9a-f]{40}", args.revision):
            raise ValueError("Expected a manifest and a full lowercase commit SHA.")
        if data.get("revision") != args.revision or data.get("repository") != "CircleUp-Platform/CircleUp":
            raise ValueError("Release metadata does not match the approved repository and revision.")
        if data.get("ref") != "refs/heads/develop":
            raise ValueError("The release must refer to develop.")
        for key in ("workflow_run_id", "workflow_run_attempt"):
            if type(data.get(key)) is not int or data[key] < 1:
                raise ValueError(f"Missing or invalid {key}.")
        if not re.fullmatch(r"[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}", args.web_host):
            raise ValueError("Provide a valid DNS hostname without a scheme or port.")
        if ipaddress.ip_network(args.admin_cidr).prefixlen == 0:
            raise ValueError("Admin access requires a restricted CIDR.")
        if data.get("frontend") != {"web_host": args.web_host, "admin_base": "/admin/"}:
            raise ValueError("The release frontend build settings do not match staging.")
        images = data.get("images")
        if not isinstance(images, dict) or set(images) != set(SERVICES):
            raise ValueError(f"The manifest must contain exactly {len(SERVICES)} application images.")

        output = []
        for service in SERVICES:
            image = images[service]
            prefix = f"ghcr.io/circleup-platform/circleup-{service}@sha256:"
            if not isinstance(image, str) or not re.fullmatch(re.escape(prefix) + r"[0-9a-f]{64}", image):
                raise ValueError(f"{service} requires its own GHCR package and a SHA-256 digest.")
            output.append(f"IMAGE_{service.upper().replace('-', '_')}={image}")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Release rejected: {exc}\n")

    print("\n".join(output))


if __name__ == "__main__":
    main()
