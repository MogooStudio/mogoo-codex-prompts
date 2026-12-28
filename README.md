# mogoo-codex-prompts

**English** | [简体中文](README.zh-CN.md)

[Website](https://mogoostudio.github.io/mogoo-codex-prompts/)

Keep the prompts you reuse beside your Codex chat.

Click a home card or press `1`–`6` in the panel to append a prompt to the current Codex input. Edit the text and send it when ready.

![Mogoo Prompts home with six shortcut cards and recently used prompts](design/panel-overview.png)

[Try the interactive demo](https://mogoostudio.github.io/mogoo-codex-prompts/#demo-title)

## Install

Requires Python 3.10+, Git, and a version of Codex that supports `codex plugin`. Installation has been verified on Windows.

Git prompts look for the session index in the directory set by `sqlite_home` in the user's `config.toml`, then by `CODEX_SQLITE_HOME`. If neither is set, they use the Codex home directory. An unavailable custom location raises an error to avoid reading a stale database.

Prefer absolute paths. Relative paths in the configuration file start at the Codex home directory. Relative paths in the environment variable start at the process working directory. If you set `sqlite_home` on Python 3.10, run `python -m pip install tomli` in the plugin's Python environment.

Ask Codex to install the plugin:

```text
Install mogoo-codex-prompts from the mogoo-codex-plugin marketplace at https://github.com/MogooStudio/mogoo-codex-plugin.git.
```

Or run these commands in a terminal. The last command lists installed plugins so you can check the version and enabled status.

```powershell
codex plugin marketplace add https://github.com/MogooStudio/mogoo-codex-plugin.git --ref main --json
codex plugin add mogoo-codex-prompts@mogoo-codex-plugin --json
codex plugin list --marketplace mogoo-codex-plugin --json
```

If you previously installed `mogoo-codex-prompts@mogoo-codex-prompts`, open the new installation in a fresh chat and check your saved prompts. You can then remove the old installation with `codex plugin remove mogoo-codex-prompts@mogoo-codex-prompts --json`. If a marketplace with the same name points elsewhere, follow the [marketplace migration guide](https://github.com/MogooStudio/mogoo-codex-plugin#已登记同名旧目录时).

## First use

1. Open a new Codex chat and select **Mogoo 常用提示词** in the sidebar, or type `打开常用提示词面板`. The panel uses Chinese labels.
2. Click **＋** in the top right and paste a prompt. Leave the title blank to use the first nonempty line. Create a category or use the last one you saved to.
3. Enable **设为常用** (Pin to home), choose a position, and click **保存并复用** (Save and reuse). You decide when to send. If the chat cannot accept text, the panel tells you and copies the prompt instead.

## Features

- Drag cards or use `Shift` with the arrow keys on a focused card to reorder them. Click the star in **全部** (All) to pin or unpin a prompt. Unpinning preserves the text and favorite status.
- Click **全部** or press `/` to search titles, text, and categories. Use the up and down arrows to select a result and press Enter to insert it. Click any entry in **最近使用** (Recently used) to reuse it.
- The **Git** category contains six prompts you can search, edit, favorite, move, or delete.
- Any prompt can use placeholders. Type them or choose **插入变量** (Insert variable) in the editor. When you use or copy a prompt, `{当前仓库}` and `{当前分支}` expand to the current chat’s repository name and branch. Use `{选择分支}` to pick or type a local branch and `{任务名}` to enter a task name.
- Use a prompt’s **•••** menu to edit, move, duplicate, or unfavorite it. Choose **删除提示词** (Delete prompt) and confirm to permanently remove the prompt and its recent activity.
- In **全部**, open **管理与设置** (Management and settings) and choose **批量处理** (Bulk actions) to select prompts or all current results. Move them to a category, add or remove favorites, or confirm deletion.
- Create categories while saving. In **管理分类** (Manage categories), you can rename, reorder, or delete them. Deleting a category keeps its prompts under **未分类** (Uncategorized) with their favorite status by default. Select **同时删除分类内的提示词** to permanently delete its prompts and their recent activity as well.
- Follow the Codex theme or choose light or dark mode. All chats share the collection and appearance setting.

## Updates and local data

Click the version number in the panel footer to check now, toggle automatic checks, or dismiss a release. The updater reads stable `vMAJOR.MINOR.PATCH` tags from this GitHub repository and reuses a successful check for six hours. When you confirm an update, it verifies the marketplace, release tag, and `main` branch before asking Codex to install the package. Open a new chat or restart Codex to load the new version. The panel also provides terminal commands for manual updates. See the [changelog (Chinese)](CHANGELOG.zh.md).

Prompts, categories, recent activity, and appearance are stored in `mogoo-codex-prompts/prompts.sqlite3` under the Codex user directory. Update state is stored separately. The collection stays on this machine when you switch projects or upgrade the plugin.

## Development

The installable package is in [plugin/](plugin/). To run the Python tests and check the panel JavaScript, run these commands from the repository root with Python and Node.js installed:

```powershell
python -B -m unittest discover -s tests
node --check plugin/panel.js
```

Set `MOGOO_PROMPTS_DATA` to a temporary directory when testing with a separate collection. For a release, update both plugin manifests and the changelog, then point the stable version tag and `main` at the same commit. The MCP service and panel read their running version from the package manifest.

## Feedback

For a bug report, include the plugin version shown in the footer, your Codex version, and the steps that reproduce the issue. Use sample text if the problem involves a private prompt. [Open an issue](https://github.com/MogooStudio/mogoo-codex-prompts/issues).
