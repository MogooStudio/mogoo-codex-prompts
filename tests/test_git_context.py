from importlib.util import find_spec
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
        self.env.pop("CODEX_SQLITE_HOME", None)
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

    def relocated_database(self):
        home = self.repo.parent
        storage = home / "外部 data"
        storage.mkdir()
        db = sqlite3.connect(storage / "state_5.sqlite")
        try:
            db.execute("CREATE TABLE threads(id TEXT PRIMARY KEY, cwd TEXT)")
            db.execute("INSERT INTO threads VALUES (?,?)", ("one", str(home / "linked tree")))
            db.commit()
        finally:
            db.close()
        return storage

    def test_environment_paths_use_working_directory(self):
        storage = self.relocated_database()
        with patch.dict(os.environ, CODEX_SQLITE_HOME=str(storage)):
            self.assertEqual(self.read("one")["structuredContent"]["branch"], "topic")
        # Both directories contain the same thread, on different branches.
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(storage)
        with patch.dict(os.environ, CODEX_SQLITE_HOME="."):
            self.assertEqual(self.read("one")["structuredContent"]["branch"], "topic")
        with patch.dict(os.environ, CODEX_SQLITE_HOME="missing"):
            self.assertTrue(self.read("one")["isError"])
            self.assertFalse((storage / "missing").exists())

    @unittest.skipUnless(find_spec("tomllib") or find_spec("tomli"), "requires a TOML parser")
    def test_config_paths_use_codex_home_and_override_environment(self):
        home = self.repo.parent
        storage = self.relocated_database()
        with patch.dict(os.environ, CODEX_SQLITE_HOME=str(home)):
            for value in (storage.name, storage.as_posix()):
                (home / "config.toml").write_text(f"sqlite_home = '{value}'\n", encoding="utf-8-sig")
                self.assertEqual(self.read("one")["structuredContent"]["branch"], "topic")
                self.assertTrue(self.read("two")["isError"])
            for invalid in ('"missing"', 'false', '"unterminated'):
                (home / "config.toml").write_text("sqlite_home = " + invalid, encoding="utf-8")
                self.assertTrue(self.read("one")["isError"])
            self.assertFalse((home / "missing").exists())

    def test_missing_tomli_only_blocks_user_setting_and_explains_installation(self):
        config = self.repo.parent / "config.toml"
        storage = self.relocated_database()
        with patch.dict(sys.modules, {"tomllib": None, "tomli": None}), \
                patch.dict(os.environ, CODEX_SQLITE_HOME=str(storage)):
            config.write_text("""# sqlite_home = 'old'
description = "sqlite_home"  # sqlite_home = 'old'
instructions = '''
sqlite_home = 'example'
'''
[profiles.example]
sqlite_home = 'ignored'
""", encoding="utf-8")
            self.assertEqual(self.read("one")["structuredContent"]["branch"], "topic")
            for key in ("sqlite_home", '"sqlite_home"', "'sqlite_home'"):
                config.write_text(f"items = [\n [1, 2]\n]\n  {key} = 'custom'\n", encoding="utf-8")
                reply = self.read("one")
                self.assertTrue(reply["isError"])
                self.assertIn("pip install tomli", reply["content"][0]["text"])

    def test_unbound_chat_cannot_borrow_another_repository(self):
        for owner in (None, "missing", "nonrepo"):
            with self.subTest(owner=owner):
                self.assertTrue(self.read(owner)["isError"])
