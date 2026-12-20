#!/usr/bin/env python3
"""Print the UDID of the newest available iOS simulator with the requested name.

Reads `xcrun simctl list devices available -j` JSON from stdin.
"""
import json
import re
import sys


def version(runtime):
    match = re.search(r"iOS-(\d+)(?:-(\d+))?", runtime)
    return (int(match.group(1)), int(match.group(2) or 0)) if match else (0, 0)


def main():
    if len(sys.argv) != 2:
        print("usage: resolve-simulator.py <device name>", file=sys.stderr)
        return 2
    name = sys.argv[1]
    devices = json.load(sys.stdin)["devices"]
    for runtime in sorted(devices, key=version, reverse=True):
        if ".iOS-" not in runtime:
            continue
        for device in devices[runtime]:
            if device.get("name") == name and device.get("isAvailable", True):
                print(device["udid"])
                return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
