import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugin"))
import server


class GitContextTests(unittest.TestCase):
    def git(self, *args):
        subprocess.run(["git", *args], env=self.env, check=True)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env = patch.object(os, "environ", dict(self.env, CODEX_HOME=str(home)))
        env.start()
        self.addCleanup(env.stop)
        self.repo = home / "repo"
        self.git("init", "-qb", "main", self.repo)
        self.git("-C", self.repo, "-c", "user.name=QA", "-c", "user.email=qa@example.test",
                 "-c", "commit.gpgSign=false", "commit", "-q", "--allow-empty", "-m", "base")
        tree = home / "linked tree"
        self.git("-C", self.repo, "worktree", "add", "-qb", "topic", tree)
        sub = tree / "subfolder"
        sub.mkdir()
        db = sqlite3.connect(home / "state_5.sqlite")
        try:
            db.execute("CREATE TABLE threads(id TEXT PRIMARY KEY, cwd TEXT)")
            db.executemany("INSERT INTO threads VALUES (?,?)",
                           [("one", str(self.repo)), ("two", str(sub)), ("nonrepo", str(home))])
            db.commit()
        finally:
            db.close()

    def read(self, owner):
        return server.dispatch("tools/call", dict(name="prompts_git_context",
                               _meta={"threadId": owner}, arguments={"threadId": "one"}))

    def test_current_chat_and_linked_worktree(self):
        self.assertEqual(self.read("one")["structuredContent"]["branch"], "main")
        self.assertEqual(self.read("two")["structuredContent"],
                         dict(threadId="two", name="linked tree", branch="topic", branches=["main", "topic"]))
        self.git("-C", self.repo, "checkout", "-q", "--detach")
        self.assertEqual(self.read("one")["structuredContent"]["branch"], "")

    def test_unbound_chat_cannot_borrow_another_repository(self):
        for owner in (None, "missing", "nonrepo"):
            with self.subTest(owner=owner):
                self.assertTrue(self.read(owner)["isError"])
