"""Read the repository for the chat identified by Codex's tool metadata."""
import os
from pathlib import Path
import re
import sqlite3
import subprocess


def _needs_tomli(text):
    """Python 3.10 没有解析器时，只探测顶层赋值，不自行解析路径。"""
    # 跳过注释和字符串（包括多行示例）。首个表头之后不再有顶层键。
    tokens = re.finditer(r'''
        ^[ \t]*(?P<key>sqlite_home|"sqlite_home"|'sqlite_home')[ \t]*=
      | ^[ \t]*(?P<table>\[)
      | \#[^\n]*
      | """(?:\\.|[^"\\]|"(?!""))*"{3,5}
      | "(?:\\.|[^"\\])*"
      | '{3}.*?'{3,5}
      | '[^'\n]*'
      | (?P<bracket>[\[\]])
    ''', text, re.MULTILINE | re.DOTALL | re.VERBOSE)
    depth = 0
    for token in tokens:
        if token.lastgroup == "key":
            return True
        if token.lastgroup == "table" and not depth:
            return False
        if token.lastgroup in ("table", "bracket"):
            depth += -1 if token.group() == "]" else 1
    return False


def sqlite_directory(home):
    """仅读取用户级 SQLite 目录，配置优先于环境变量，不读取项目配置。"""
    try:
        text = (home / "config.toml").read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        text = ""
    settings = {}
    if text:
        try:
            import tomllib
        except ImportError:  # Python 3.10
            try:
                import tomli as tomllib
            except ImportError:
                if _needs_tomli(text):
                    raise ImportError("Python 3.10 读取 sqlite_home 需要 tomli，请运行 "
                                      "python -m pip install tomli。") from None
                tomllib = None
        if tomllib is not None:
            settings = tomllib.loads(text)
    configured = "sqlite_home" in settings
    value = settings.get("sqlite_home", os.environ.get("CODEX_SQLITE_HOME") or None)
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise ValueError("sqlite_home 必须是非空目录路径。")
    # 配置文件里的相对路径以 Codex 主目录为基准，环境变量则沿用进程工作目录。
    directory = home / Path(value).expanduser() if configured else Path(value)
    if not directory.is_dir():
        raise ValueError("sqlite_home 指向的目录不可用。")
    return directory.absolute()


def repository(thread_id):
    if not isinstance(thread_id, str) or not thread_id:
        raise ValueError("请从当前 Codex 聊天打开提示词面板以读取仓库。")
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    try:
        storage = sqlite_directory(home) or home.absolute()
    except ImportError as exc:
        raise ValueError(str(exc)) from exc
    except (OSError, ValueError, RuntimeError) as exc:
        raise ValueError("无法读取 Codex 的 sqlite_home，请检查用户配置和目录。") from exc
    try:
        db = sqlite3.connect((storage / "state_5.sqlite").as_uri() + "?mode=ro", uri=True, timeout=1)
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
