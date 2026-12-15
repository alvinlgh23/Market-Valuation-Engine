#!/usr/bin/env python3
"""Import local .env files into Bitwarden Secrets Manager, one project per area.

Run it yourself, in your own terminal, with BWS_ACCESS_TOKEN set to a machine
account token that has *write* access to the target projects. It never prints
secret values, only key names.

    python3 scripts/secrets/bws_import_env.py --dry-run   # show the plan
    python3 scripts/secrets/bws_import_env.py             # import

Create the projects in the Bitwarden web app first (names in PROJECTS below).
Keys that already exist in a project are skipped, so it is safe to re-run.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

# .env file (relative to repo root) -> Bitwarden project name.
# Free plan allows a small number of projects, so related areas share one.
PROJECTS: dict[str, str] = {
    ".env": "valuation-engine",
    "Centralbank-Compass/central-bank-compass/.env": "valuation-engine",
    "KOSPI/.env": "valuation-engine",
    "Automation/.env": "automation",
    "On-chain-analysis/.env": "onchain",
}

KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def parse_env(path: Path) -> dict[str, str]:
    """Minimal dotenv parser: KEY=VALUE, optional `export`, quotes, # comments."""
    out: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        if "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        if not KEY_RE.match(key):
            continue
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        else:
            val = re.split(r"\s+#", val, maxsplit=1)[0].rstrip()
        if val:  # skip empty placeholders
            out[key] = val
    return out


def bws(*args: str) -> list | dict:
    res = subprocess.run(
        ["bws", *args, "--output", "json"], capture_output=True, text=True
    )
    if res.returncode != 0:
        # stderr from bws does not contain secret values
        sys.exit(f"bws {args[0]} {args[1]} failed: {res.stderr.strip()}")
    return json.loads(res.stdout or "null")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="show plan, change nothing")
    args = ap.parse_args()

    plan: dict[str, dict[str, str]] = {}
    for rel, project in PROJECTS.items():
        f = REPO / rel
        if not f.exists():
            print(f"- skip {rel} (not found)")
            continue
        for key, val in parse_env(f).items():
            prev = plan.setdefault(project, {})
            if key in prev and prev[key] != val:
                print(f"! {project}/{key}: differs between files, keeping the first")
                continue
            prev.setdefault(key, val)

    for project, kv in plan.items():
        print(f"\n[{project}] {len(kv)} keys")
        for key in sorted(kv):
            print(f"  {key}")

    if args.dry_run:
        print("\nDry run: nothing imported.")
        return

    if not shutil.which("bws"):
        sys.exit("bws CLI not found. Install: cargo install bws --locked")
    if not os.environ.get("BWS_ACCESS_TOKEN"):
        sys.exit("Set BWS_ACCESS_TOKEN to a machine-account access token first.")

    ids = {p["name"]: p["id"] for p in bws("project", "list")}
    missing = [p for p in plan if p not in ids]
    if missing:
        sys.exit(
            "Create these projects in the Bitwarden web app and give the machine "
            f"account write access, then re-run: {', '.join(missing)}"
        )

    existing: dict[str, set[str]] = {}
    for s in bws("secret", "list"):
        existing.setdefault(s.get("projectId") or "", set()).add(s["key"])

    print("\nImporting (about 1-2 s per key)...", flush=True)
    created = skipped = 0
    for project, kv in plan.items():
        pid = ids[project]
        for key, val in kv.items():
            if key in existing.get(pid, set()):
                skipped += 1
                continue
            bws("secret", "create", key, val, pid)
            created += 1
            print(f"  + {project}/{key}", flush=True)
    print(f"\nDone: {created} created, {skipped} already there.")
    print("Project ids (put these in your run commands / deploy config):")
    for project in plan:
        print(f"  {project}: {ids[project]}")


if __name__ == "__main__":
    main()
