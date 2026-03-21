#!/usr/bin/env python3
"""Check required configs for Athena project.

Usage: python scripts/check_configs.py feature-list.json [--feature <id>]
"""

import argparse
import json
import os
import sys


def load_env_file(path: str = ".env") -> dict:
    """Load .env file into a dict (simple KEY=VALUE parser)."""
    env_vars = {}
    if not os.path.exists(path):
        return env_vars
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                key, _, value = line.partition("=")
                env_vars[key.strip()] = value.strip()
    return env_vars


def main():
    parser = argparse.ArgumentParser(description="Check required configs")
    parser.add_argument("feature_list", help="Path to feature-list.json")
    parser.add_argument("--feature", type=int, default=None, help="Check only configs for this feature ID")
    args = parser.parse_args()

    with open(args.feature_list, encoding="utf-8") as f:
        data = json.load(f)

    configs = data.get("required_configs", [])
    if not configs:
        print("No required configs defined.")
        sys.exit(0)

    # Load .env file values into environment (don't override existing)
    dotenv_vars = load_env_file(".env")
    for key, value in dotenv_vars.items():
        if key not in os.environ:
            os.environ[key] = value

    missing = []
    for cfg in configs:
        # Filter by feature if specified
        if args.feature is not None:
            if args.feature not in cfg.get("required_by", []):
                continue

        cfg_type = cfg.get("type", "env")
        name = cfg.get("name", "unknown")

        if cfg_type == "env":
            key = cfg.get("key", "")
            value = os.environ.get(key, "")
            if not value:
                missing.append(cfg)
        elif cfg_type == "file":
            path = cfg.get("path", "")
            if not os.path.exists(path):
                missing.append(cfg)

    if missing:
        print(f"MISSING {len(missing)} required config(s):\n")
        for cfg in missing:
            print(f"  - {cfg['name']}")
            if cfg.get("key"):
                print(f"    Key: {cfg['key']}")
            if cfg.get("path"):
                print(f"    Path: {cfg['path']}")
            print(f"    Hint: {cfg.get('check_hint', 'N/A')}")
            print()
        sys.exit(1)
    else:
        scope = f" for feature {args.feature}" if args.feature else ""
        print(f"All required configs present{scope}.")
        sys.exit(0)


if __name__ == "__main__":
    main()
