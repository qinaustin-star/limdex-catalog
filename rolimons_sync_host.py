#!/usr/bin/env python3
r"""Chrome Native Messaging host: Rolimons Extension -> Rolimons App sync.

Chrome launches this script (via run_host.bat) and writes length-prefixed
JSON messages on stdin: 4-byte little-endian u32 length + UTF-8 JSON body.
Each message carries {snipe_item_ids: [..], filters: {...}|absent}; we stage
them in the sibling Rolimons Ecosystem configuration. Only the pending
export changes. It becomes active when the user loads it in Deals.
If both the dist and source configurations exist, stage into both.
Stdlib only. Exits when stdin closes.
"""

import json
import os
import struct
import sys
import time

HOST_DIR = os.path.dirname(os.path.abspath(__file__))


def app_root():
    """Only the documented sibling can receive an export."""
    return os.path.join(os.path.dirname(HOST_DIR), "Rolimons Ecosystem")


def config_paths():
    """Every live config target; dist preferred when present."""
    root = app_root()
    if not os.path.isdir(root):
        raise FileNotFoundError("Place Rolimons Extension beside Rolimons Ecosystem first.")
    dist_cfg = os.path.join(root, "dist", "data", "config.json")
    src_cfg = os.path.join(root, "data", "config.json")
    # The packaged app may receive an export before its first settings save.
    targets = []
    if os.path.isfile(dist_cfg) or os.path.isfile(os.path.join(root, "dist", "RolimonsApp.exe")):
        targets.append(dist_cfg)
    if os.path.isfile(src_cfg):
        targets.append(src_cfg)
    return targets or [src_cfg]  # fresh install: create in the tree


def clean_ids(value):
    """Positive-int list from a mixed id list (strings/numbers)."""
    out = []
    seen = set()
    for v in value or []:
        if type(v) not in (str, int):
            continue
        try:
            n = int(v)
        except (TypeError, ValueError):
            continue
        if n > 0 and n not in seen:
            seen.add(n)
            out.append(n)
    return out


def clean_filters(value):
    """Filters snapshot: {key: string}, cap ~100 keys / 64KB total."""
    if not isinstance(value, dict):
        return None
    out = {}
    for k, v in value.items():
        if isinstance(k, str) and isinstance(v, (str, int, float)):
            out[k] = str(v)
    if len(out) > 100:
        return None
    if len(json.dumps(out)) > 65536:
        return None
    return out


def handle_message(raw):
    """Merge one raw stdin frame into every existing config location."""
    try:
        msg = json.loads(raw.decode("utf-8"))
        if not isinstance(msg, dict):
            raise ValueError("message must be a JSON object")
    except (UnicodeDecodeError, ValueError) as exc:
        return {"ok": False, "error": "bad message: %s" % exc}

    if not isinstance(msg.get("snipe_item_ids"), list):
        return {"ok": False, "error": "snipe_item_ids must be a list"}
    ids = clean_ids(msg["snipe_item_ids"])
    filters = clean_filters(msg.get("filters"))

    errors = []
    written = 0
    try:
        targets = config_paths()
    except FileNotFoundError as exc:
        return {"ok": False, "error": str(exc)}
    for path in targets:
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            cfg = {}
            if os.path.isfile(path):
                with open(path, "r", encoding="utf-8") as fh:
                    cfg = json.load(fh)
                if not isinstance(cfg, dict):
                    raise ValueError("config root is not an object")
            ad = cfg.setdefault("adurite", {})
            if not isinstance(ad, dict):
                raise ValueError("adurite section is not an object")
            # STAGING only: the App's Deals-tab "App Export" button is what
            # actually copies this into snipe_item_ids. Never touch the live
            # snipe list here.
            staged = {"ids": ids, "saved_at": int(time.time())}
            if filters is not None:
                staged["filters"] = filters
            ad["pending_app_export"] = staged
            tmp = "%s.host-%d.tmp" % (path, os.getpid())
            try:
                with open(tmp, "w", encoding="utf-8") as fh:
                    json.dump(cfg, fh, indent=2)
                os.replace(tmp, path)
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
            written += 1
        except (ValueError, OSError):
            # One locked/corrupt target must not abort the remaining ones.
            errors.append("Check that the Market configuration is valid and writable.")

    if errors:
        prefix = "Only some configurations were staged. " if written else ""
        return {"ok": False, "error": prefix + errors[0]}
    return {"ok": True, "count": len(ids), "files": written}


def read_message():
    """Read one length-prefixed frame. None when stdin closes."""
    raw_len = sys.stdin.buffer.read(4)
    if len(raw_len) < 4:
        return None
    (length,) = struct.unpack("<I", raw_len)
    if length == 0:
        return b""
    return sys.stdin.buffer.read(length)


def send_message(payload):
    encoded = json.dumps(payload).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def main():
    while True:
        raw = read_message()
        if raw is None:
            break
        try:
            reply = handle_message(raw)
        except Exception as exc:  # never crash Chrome's pipe
            reply = {"ok": False, "error": repr(exc)}
        send_message(reply)


if __name__ == "__main__":
    main()
