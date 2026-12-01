import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugin"))
import server


class CollectionDeletionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data = patch.object(server, "DATA", Path(tmp.name))
        data.start()
        self.addCleanup(data.stop)

    def change(self, action, **args):
        revision = server.collection("list", {})["revision"]
        return server.collection(action, {"revision": revision, **args})

    def test_delete_category_preserves_prompts_and_history(self):
        self.change("favorite", id="discuss")
        before = self.change("use", id="discuss")
        self.change("delete_category", category="开发")
        after = server.collection("list", {})
        self.assertEqual(after["categories"], [c for c in before["categories"] if c != "开发"])
        self.assertEqual(after["recent"], before["recent"])
        self.assertEqual(after["prompts"], [
            dict(p, category="") if p["category"] == "开发" else p for p in before["prompts"]
        ])

    def test_last_category_and_uncategorized_capture(self):
        for name in server.initial()["categories"]:
            self.change("delete_category", category=name)
        result = self.change("create", title="新条目", body="正文", category="")
        self.assertEqual(result["categories"], [])
        self.assertTrue(all(p["category"] == "" for p in result["prompts"]))

    def test_delete_prompt_removes_only_its_own_history(self):
        self.change("use", id="review")
        before = self.change("use", id="discuss")
        self.change("delete_prompt", id="review")
        after = server.collection("list", {})
        self.assertEqual(after["recent"], ["discuss"])
        self.assertEqual(after["prompts"], [p for p in before["prompts"] if p["id"] != "review"])
        self.assertEqual(after["categories"], before["categories"])
        with self.assertRaises(ValueError):
            self.change("use", id="review")
        self.assertEqual(server.collection("list", {}), after)

    def test_stale_deletions_leave_newer_data_intact(self):
        updated = self.change("edit", id="review", title="已改名", body="新正文", category="审查")
        for action, target in [("delete_category", {"category": "审查"}), ("delete_prompt", {"id": "review"})]:
            with self.subTest(action=action), self.assertRaises(ValueError):
                server.collection(action, {"revision": updated["revision"] - 1, **target})
        self.assertEqual(server.collection("list", {}), updated)

    def test_upgrade_adds_editable_git_prompts_once_to_existing_category(self):
        personal = dict(id="personal", category="git", title="我的指令", body="原文", saved=True)
        legacy = dict(categories=["git"], prompts=[personal], recent=["personal"], appearance="dark",
                      revision=7, lastCaptureCategory="git")
        db = sqlite3.connect(server.DATA / "prompts.sqlite3")
        try:
            db.execute("CREATE TABLE collection(id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
            db.execute("INSERT INTO collection VALUES(1, ?)", (json.dumps(legacy),))
            db.commit()
        finally:
            db.close()
        state = server.collection("list", {})
        self.assertEqual(state["revision"], 8)
        self.assertEqual(state["categories"], ["git"])
        self.assertEqual(state["recent"], ["personal"])
        self.assertEqual(state["lastCaptureCategory"], "git")
        self.assertEqual([p for p in state["prompts"] if p["saved"]], [personal])
        self.assertEqual(len(state["prompts"]), 7)
        self.change("edit", id="git-squash", title="我的模板", body="{当前分支}", category="git")
        self.change("favorite", id="git-squash")
        self.change("delete_prompt", id="git-commit")
        self.change("rename_category", category="git", name="版本管理")
        reopened = server.collection("list", {})
        self.assertEqual(reopened["categories"], ["版本管理"])
        self.assertEqual(len(reopened["prompts"]), 6)
        edited = next(p for p in reopened["prompts"] if p["id"] == "git-squash")
        self.assertTrue(edited["saved"])
        self.assertEqual(edited["body"], "{当前分支}")
        self.assertEqual(edited["category"], "版本管理")
