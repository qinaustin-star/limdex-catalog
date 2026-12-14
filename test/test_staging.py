"""Exercise the catalog native host against disposable application folders."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import rolimons_sync_host as host


class StagingTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.enterContext(patch.object(host, "app_root", return_value=str(root)))
        self.package = root / "dist" / "data" / "config.json"
        self.source = root / "data" / "config.json"
        self.exe = root / "dist" / "RolimonsApp.exe"

    def stage(self, files=1):
        result = host.handle_message(b'{"snipe_item_ids":[12,12,33],"filters":{"min":"5"}}')
        self.assertEqual(result, {"ok": True, "count": 2, "files": files})

    def test_first_export_before_desktop_setup(self):
        self.exe.parent.mkdir()
        self.exe.touch()
        self.stage()
        self.assertFalse(self.source.exists())
        cfg = json.loads(self.package.read_text())["adurite"]
        self.assertNotIn("snipe_item_ids", cfg)
        self.assertEqual(cfg["pending_app_export"]["ids"], [12, 33])
        self.assertEqual(cfg["pending_app_export"]["filters"], {"min": "5"})

    def test_source_checkout_with_empty_dist(self):
        self.exe.parent.mkdir()
        self.stage()
        self.assertTrue(self.source.exists())
        self.assertFalse(self.package.exists())

    def test_existing_configs_keep_independent_active_lists(self):
        for path, item in [(self.source, 10), (self.package, 20)]:
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps({"adurite": {"snipe_item_ids": [item]}}))
        self.stage(files=2)
        for path, item in [(self.source, 10), (self.package, 20)]:
            cfg = json.loads(path.read_text())["adurite"]
            self.assertEqual(cfg["snipe_item_ids"], [item])
            self.assertEqual(cfg["pending_app_export"]["ids"], [12, 33])

    def test_malformed_id_input_does_not_modify_data(self):
        self.assertFalse(host.handle_message(b'{"snipe_item_ids":123}')["ok"])
        self.assertFalse(self.source.exists())
        self.assertFalse(self.package.exists())

    def test_failed_update_does_not_leave_a_config_copy(self):
        self.source.parent.mkdir()
        self.source.write_text('{"marker":"original"}')
        with patch.object(host.os, "replace", side_effect=PermissionError("locked")):
            result = host.handle_message(b'{"snipe_item_ids":[101]}')
        self.assertFalse(result["ok"])
        self.assertNotIn(str(self.source), result["error"])
        self.assertEqual(list(self.source.parent.iterdir()), [self.source])
        self.assertEqual(json.loads(self.source.read_text()), {"marker": "original"})


class LocationTests(unittest.TestCase):
    def test_missing_sibling_never_targets_a_parent_installation(self):
        with tempfile.TemporaryDirectory() as temp:
            parent = Path(temp) / "Rolimons Ecosystem"
            extension = Path(temp) / "new" / "Rolimons Extension"
            parent.mkdir()
            extension.mkdir(parents=True)
            with patch.object(host, "HOST_DIR", str(extension)):
                response = host.handle_message(b'{"snipe_item_ids":[101]}')
            self.assertFalse(response["ok"])
            self.assertFalse(list(parent.iterdir()))
            self.assertFalse((extension.parent / "Rolimons Ecosystem").exists())
