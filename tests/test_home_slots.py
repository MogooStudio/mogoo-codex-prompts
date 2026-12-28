import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugin"))
import server


class HomeSlotsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data = patch.object(server, "DATA", Path(tmp.name))
        data.start()
        self.addCleanup(data.stop)

    def test_legacy_layout_favorites_then_recent_without_changing_either(self):
        old = server.initial()
        old["recent"] = ["verify", "git-commit", "missing", "git-task"]
        db = sqlite3.connect(server.DATA / "prompts.sqlite3")
        self.addCleanup(db.close)
        with db:
            db.execute("CREATE TABLE collection(id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
            db.execute("INSERT INTO collection VALUES(1,?)", (json.dumps(old),))
        current = server.collection("list", {})
        expected = ["review", "verify", "discuss", "git-commit", "git-task", None]
        self.assertEqual(current["homeSlots"], expected)
        self.assertEqual(current["prompts"], old["prompts"])
        self.assertEqual(current["recent"], old["recent"])
        self.assertEqual(json.loads(db.execute("SELECT data FROM collection").fetchone()[0]), old)
        server.collection("use", {"id": "git-merge"})
        self.assertEqual(server.collection("list", {})["homeSlots"], expected)

    def test_broken_positions_do_not_displace_valid_prompts(self):
        state = server.initial()
        state["homeSlots"] = ["verify", {}, "missing", "verify", "review", None]
        self.assertEqual(server.home_slots(state), ["verify", None, None, None, "review", None])

    def test_reorder_survives_reload_and_rejects_invalid_or_stale_positions(self):
        before = server.collection("list", {})
        order = ["git-commit", "verify", None, "review", "discuss", None]
        server.collection("set_slots", dict(slots=order, revision=before["revision"]))
        saved = server.collection("list", {})
        self.assertEqual(saved["homeSlots"], order)
        self.assertEqual(saved["prompts"], before["prompts"])
        self.assertEqual(saved["recent"], before["recent"])
        for slots in (order[:5], ["missing"]*6, ["verify"]*6, [None]*5+[{}], "123456"):
            with self.assertRaises(ValueError):
                server.collection("set_slots", dict(slots=slots, revision=saved["revision"]))
        with self.assertRaises(ValueError):
            server.collection("set_slots", dict(slots=[None]*6, revision=before["revision"]))
        self.assertEqual(server.collection("list", {}), saved)

    def test_capture_and_slot_are_atomic_and_deletion_keeps_other_positions(self):
        before = server.collection("list", {})
        args = dict(title="测试", body="正文", category="开发", revision=before["revision"])
        for slot in (True, -1, 6, "2"):
            with self.assertRaises(ValueError):
                server.collection("create", dict(args, slot=slot))
        self.assertEqual(server.collection("list", {}), before)
        created = server.collection("create", dict(args, slot=0))
        pid = created["prompts"][0]["id"]
        self.assertEqual(created["homeSlots"][0], pid)
        self.assertIn("review", [p["id"] for p in created["prompts"]])
        args.update(id=pid, revision=created["revision"], slot=4)
        edited = server.collection("edit", args)
        self.assertEqual(edited["homeSlots"], [None, "verify", "discuss", None, pid, None])
        deleted = server.collection("bulk_prompts", dict(
            ids=[pid, "verify"], operation="delete", revision=edited["revision"]))
        self.assertEqual(deleted["homeSlots"], [None, None, "discuss", None, None, None])
        self.assertEqual(deleted, server.collection("list", {}))
