"""Read the repository for the chat identified by Codex's tool metadata."""
import os
from pathlib import Path
import sqlite3
import subprocess


def repository(thread_id):
    if not isinstance(thread_id, str) or not thread_id:
        raise ValueError("请从当前 Codex 聊天打开提示词面板以读取仓库。")
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    try:
        db = sqlite3.connect((home / "state_5.sqlite").as_uri() + "?mode=ro", uri=True, timeout=1)
        try:
            row = db.execute("SELECT cwd FROM threads WHERE id=?", (thread_id,)).fetchone()
        finally:
            db.close()
    except sqlite3.Error as exc:
        raise ValueError("无法读取当前聊天的工作目录。") from exc
    if not row or not row[0] or not Path(row[0]).is_absolute() or not Path(row[0]).is_dir():
        raise ValueError("当前聊天没有可用的工作目录。")

    def git(*args, check=True):
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        return subprocess.run(["git", "--no-optional-locks", "-C", row[0], *args], env=env,
                              stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
                              errors="replace", timeout=2, check=check,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    root = git("rev-parse", "--show-toplevel", check=False)
    if root.returncode:
        raise ValueError("当前聊天目录没有可读取的 Git 工作区。")
    head = git("symbolic-ref", "--quiet", "--short", "HEAD", check=False)
    if head.returncode not in (0, 1):
        raise ValueError("无法读取当前分支。")
    branches = git("for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads/").stdout.splitlines()
    return dict(threadId=thread_id, name=Path(root.stdout.rstrip("\r\n")).name,
                branch=head.stdout.rstrip("\r\n"), branches=branches)
