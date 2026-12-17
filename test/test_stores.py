"""Check both browser-only payloads and an offline build from reviewer sources."""
import json
from io import BytesIO
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools import package_stores as build


class StorePackages(unittest.TestCase):
    def test_only_catalog_scripts_and_storage(self):
        for target in build.TARGETS:
            with self.subTest(target=target):
                files = build.payload(target)
                self.assertEqual(set(files), {
                    "manifest.json", "bridge.js", "content.js", "popup.css", "popup.html",
                    "popup.js", "consent.js", "icon16.png", "icon32.png", "icon48.png", "icon128.png",
                    "palette.css", "scrollbars.css", "Values.txt", "LICENSE", "ATTRIBUTION.txt",
                })
                manifest = json.loads(files["manifest.json"])
                self.assertEqual(manifest["manifest_version"], 3)
                self.assertEqual(manifest["permissions"], ["storage"])
                self.assertEqual(manifest["incognito"], "not_allowed")
                for key in ("background", "host_permissions", "optional_permissions",
                            "optional_host_permissions", "externally_connectable", "update_url"):
                    self.assertNotIn(key, manifest)
                self.assertLessEqual(len(manifest["description"]), 132)
                self.assertEqual([(s["world"], s["js"]) for s in manifest["content_scripts"]],
                                 [("MAIN", ["content.js"]), ("ISOLATED", ["bridge.js"])])
                for script in manifest["content_scripts"]:
                    self.assertEqual(script["matches"], ["https://www.rolimons.com/catalog*"])
                    self.assertIn(b"location.pathname !== '/catalog'", files[script["js"][0]])
                self.assertNotIn(b"onclick=", files["content.js"])
                self.assertIn(b'id="btn-copy"', files["popup.html"])
                self.assertIn(b'id="btn-download"', files["popup.html"])
                body = b"\n".join(files[n] for n in files if n.endswith((".html", ".js", ".json")))
                for token in [b"Stage in", b"sendNativeMessage", b"rcf_allowed_items", b"localhost",
                              b"127.0.0.1", b"activeTab", b"chrome.alarms", b"rcfSnapshotFilters",
                              b"document.cookie", b"nativeMessaging", b"eval(", b"new Function("]:
                    self.assertNotIn(token, body)

    def test_privacy_boundary_for_both_store_packages(self):
        for target in build.TARGETS:
            files = build.payload(target)
            self.assertIn(b'<script src="consent.js">', files["popup.html"])
            self.assertNotIn(b'<script src="popup.js">', files["popup.html"])
            self.assertIn(b'id="main-view" hidden', files["popup.html"])
            for control in ("allow-filtering", "not-now", "turn-off"):
                self.assertIn(f'id="{control}"'.encode(), files["popup.html"])
            self.assertNotIn(b"rcf_drop_cfg", files["content.js"])
            self.assertNotIn(b"rcfDropCfg", files["content.js"])
            self.assertNotIn(b"localStorage.setItem", files["bridge.js"])
            self.assertIn(b"rcfConsentV1", files["bridge.js"])
            self.assertNotIn(b"// STORE_FILTERS", files["content.js"])
            self.assertNotIn(b"// STORE_BRIDGE", files["bridge.js"])
        with self.assertRaises(ValueError):
            build.insert("a a", "a", "a")

    def test_store_specific_metadata(self):
        chrome = build.manifest("chrome")
        firefox = build.manifest("firefox")
        self.assertNotIn("browser_specific_settings", chrome)
        self.assertNotIn("minimum_chrome_version", firefox)
        gecko = firefox["browser_specific_settings"]["gecko"]
        self.assertEqual(gecko["id"], "catalog@limdex.app")
        self.assertEqual(gecko["data_collection_permissions"], {"required": ["none"]})
        with self.assertRaises(ValueError):
            build.manifest("unknown")

    def test_stripping_rejects_missing_nested_and_unmatched_markers(self):
        start, end = "// @companion\n", "// @end-companion\n"
        for text in ["", start, end, start + start + end + end, start + end + start + end]:
            with self.subTest(text=text), self.assertRaises(ValueError):
                build.standalone(text, 1)
        self.assertEqual(build.standalone("keep\n" + start + "omit\n" + end + "keep", 1),
                         "keep\nkeep")

    def test_reviewer_source_is_identical_for_crlf_checkout(self):
        files = build.reviewer_sources()
        with TemporaryDirectory() as directory:
            root = Path(directory)
            for name, data in files.items():
                if not name.endswith(".png"):
                    self.assertNotIn(b"\r", data, name)
                    data = data.replace(b"\n", b"\r\n")
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_bytes(data)
            with patch.object(build, "ROOT", root):
                self.assertEqual(build.archive(build.reviewer_sources()), build.archive(files))

    def test_reviewer_source_recreates_each_archive_without_git(self):
        source = build.archive(build.reviewer_sources())
        with TemporaryDirectory() as directory, ZipFile(BytesIO(source)) as inputs:
            inputs.extractall(directory)
            subprocess.run([sys.executable, "-B", "tools/package_stores.py", "--from-source"],
                           check=True, cwd=directory, stdout=subprocess.PIPE)
            output = Path(directory, "build/stores")
            self.assertEqual(len(list(output.glob("*.zip"))), 2)
            for target in build.TARGETS:
                version = build.manifest(target)["version"]
                expected = build.archive(build.payload(target))
                target_zip = output / f"limdex-catalog-{target}-{version}.zip"
                self.assertEqual(target_zip.read_bytes(), expected)
                self.assertNotIn("commit", json.loads(target_zip.with_suffix(".zip.build.json").read_bytes()))
