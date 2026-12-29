#!/usr/bin/env python3
"""Render both Compose models with synthetic values. Does not contact Docker Engine."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
verifier = ROOT / "scripts/verify-release.py"
spec = importlib.util.spec_from_file_location("release_manifest", verifier)
release = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(release)

revision = "a" * 40
web_host = "circleup.example.test"
manifest = {
    "repository": "CircleUp-Platform/CircleUp",
    "ref": "refs/heads/develop",
    "revision": revision,
    "workflow_run_id": 1,
    "workflow_run_attempt": 1,
    "frontend": {"web_host": web_host, "admin_base": "/admin/"},
    "images": {
        name: f"ghcr.io/circleup-platform/circleup-{name}@sha256:{'b' * 64}"
        for name in release.SERVICES
    },
}

env = {key: val for key, val in os.environ.items() if not key.startswith(("COMPOSE_", "IMAGE_", "STAGING_"))}
env.update(DB_HOST="unused-remote.example.test", NOTIFICATION_DB_URL="jdbc:postgresql://unused-remote.example.test/db")


def render(file, *opts):
    output = subprocess.check_output(
        ["docker", "compose", "-f", file, *opts, "config", "--no-env-resolution", "--format", "json"],
        cwd=ROOT, env=env, text=True,
    )
    return json.loads(output)["services"]


with tempfile.TemporaryDirectory(prefix="circleup-compose-model-") as temp:
    path = Path(temp) / "manifest.json"
    path.write_text(json.dumps(manifest))
    verify = [
        sys.executable, str(verifier), str(path), "--revision", revision,
        "--web-host", web_host, "--admin-cidr", "192.0.2.10/32",
    ]
    verified = subprocess.check_output(verify, text=True)
    manifest["images"].pop("chat-service")
    path.write_text(json.dumps(manifest))
    rejected = subprocess.run(verify, text=True, capture_output=True)
    assert rejected.returncode and f"exactly {len(release.SERVICES)}" in rejected.stderr
    env.update(line.split("=", 1) for line in verified.splitlines())
    env.update(
        STAGING_STATE_DIR=temp, STAGING_WEB_HOST=web_host,
        STAGING_ADMIN_CIDR="192.0.2.10/32", STAGING_MEDIA_HOST="media.example.test",
        STAGING_LIVEKIT_HOST="live.example.test", STAGING_PUBLIC_IP="192.0.2.2",
    )

    lightweight = render("compose.local.yaml")
    local = render("compose.local.yaml", "--profile", "full")
    staging = render("compose.deploy.yaml")
    private = render("compose.deploy.yaml", "-f", "compose.deploy.ssm.yaml")
    assert set(name for name, service in private.items() if service.get("ports")) == {"edge"}
    assert [(port["host_ip"], str(port["published"]), port["target"], port["protocol"])
            for port in private["edge"]["ports"]] == [("127.0.0.1", "443", 443, "tcp")]
    assert private["auth-service"]["environment"] == staging["auth-service"]["environment"]
    migrations = {volume["target"] for volume in staging["migrate"]["volumes"]
                  if volume["target"].startswith("/migrations/")}
    assert migrations == {f"/migrations/{name.removesuffix('-service')}"
                          for name in release.SERVICES if name.endswith("-service")}
    assert staging["chat-service"]["environment"]["CHAT_WS_ALLOWED_ORIGINS"] == f"https://{web_host}"
    assert staging["gateway"]["environment"]["CHAT_UPSTREAM_HOST"] == "chat-service"
    assert staging["location-service"]["environment"]["NOTIFICATION_GRPC_ENABLED"] == "true"
    assert "circleup-location" in staging["notification-service"]["environment"]["NOTIFICATION_GRPC_ALLOWED_CLIENTS"].split(",")
    assert sum(name.endswith("-service") for name in lightweight) == 4
    assert all("build" in local[name] for name in release.SERVICES)
    assert "mailpit" in local and "mailpit" not in staging
    assert all("build" not in service for service in staging.values())
    assert set(name for name, service in staging.items() if service.get("ports")) == {"edge", "livekit"}
    assert all(
        port["host_ip"] == "127.0.0.1"
        for service in local.values() for port in service.get("ports", [])
    )
    for name in release.SERVICES:
        assert staging[name]["image"].endswith("@" + "sha256:" + "b" * 64)
        if name.endswith("-service"):
            local_db = local[name]["environment"]["SPRING_DATASOURCE_URL"]
            staging_db = staging[name]["environment"]["SPRING_DATASOURCE_URL"]
            assert local_db.startswith("jdbc:postgresql://postgres:5432/circleup_local?")
            assert staging_db.startswith("jdbc:postgresql://postgres:5432/circleup_staging?")
            assert "sslmode=verify-full" in staging_db
    assert staging["auth-service"]["environment"]["AUTH_REFRESH_COOKIE_SECURE"] == "true"
    for name in ("auth-service", "group-service", "expense-service", "event-service", "call-service", "report-service"):
        assert staging[name]["environment"]["NOTIFICATION_GRPC_ENABLED"] == "true"
    assert staging["notification-service"]["environment"]["NOTIFICATION_GRPC_TLS_ENABLED"] == "true"

print("Verified both local modes, 14 digest-only staging images, private backends, and rejection of an incomplete release.")
