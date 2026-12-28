# mogoo-codex-prompts

[English](README.md) | **简体中文**

[网站](https://mogoostudio.github.io/mogoo-codex-prompts/)

把常用提示词放在 Codex 聊天侧栏，跨项目复用。

点击首页卡片或按数字键 `1`–`6`，即可将提示词填入当前对话框。已有文字会保留，你可以继续编辑，再从 Codex 发送。

![Mogoo 常用提示词首页的六张快捷卡片和最近使用列表](design/panel-overview.png)

[试用在线演示](https://mogoostudio.github.io/mogoo-codex-prompts/#demo-title)

## 安装

需要 Python 3.10+、Git 和支持 `codex plugin` 命令的 Codex。已在 Windows 上验证安装。

Git 提示词优先从用户 `config.toml` 的 `sqlite_home` 指定的目录读取会话索引，其次使用环境变量 `CODEX_SQLITE_HOME`，两者都未设置时使用 Codex 主目录。自定义目录不可用时会报错，避免误读旧库。

建议使用绝对路径。配置文件中的相对路径以 Codex 主目录为基准，环境变量中的相对路径以进程工作目录为基准。使用 Python 3.10 且配置了 `sqlite_home` 时，请在插件使用的 Python 环境中运行 `python -m pip install tomli`。

可以直接让 Codex 安装：

```text
请从 GitHub 上的 mogoo-codex-plugin 插件市场安装 mogoo-codex-prompts，市场地址为 https://github.com/MogooStudio/mogoo-codex-plugin.git。
```

也可以在终端运行以下命令。最后一条会列出已安装的插件，方便核对版本和启用状态。

```powershell
codex plugin marketplace add https://github.com/MogooStudio/mogoo-codex-plugin.git --ref main --json
codex plugin add mogoo-codex-prompts@mogoo-codex-plugin --json
codex plugin list --marketplace mogoo-codex-plugin --json
```

如果之前安装的是 `mogoo-codex-prompts@mogoo-codex-prompts`，先在新聊天里打开新版，核对原收藏，再用 `codex plugin remove mogoo-codex-prompts@mogoo-codex-prompts --json` 移除旧安装。如果已登记的同名市场指向其他地址，参见[市场迁移指南](https://github.com/MogooStudio/mogoo-codex-plugin#已登记同名旧目录时)。

## 第一次使用

1. 新开一个 Codex 聊天，在侧栏选择 **Mogoo 常用提示词**，或输入 `打开常用提示词面板`。
2. 点击右上角 **＋** 新建提示词，粘贴正文。标题留空时会取正文首个非空行。可以新建分类，或沿用上次保存的分类。
3. 打开 **设为常用** 并选择首页位置，点击 **保存并复用**。填入后由你确认发送。当前对话不支持填入时，面板会提示并改为复制正文。

## 功能

- 拖动卡片或在卡片上按 `Shift` 加方向键调整位置。在 **全部** 中点击星标可更换常用提示词，移出常用会保留原文和收藏状态。
- 点击 **全部** 或按 `/` 搜索标题、正文或分类。用上下键选择，按回车填入。首页的 **最近使用** 也支持一键复用。
- **Git** 分类提供六条普通提示词，可以搜索、编辑、收藏、移动或删除。
- 在任意提示词正文中写入变量，也可以在编辑时点 **插入变量**。例如 `帮我审查 {当前分支} 上的改动` 会使用当前聊天的分支名。`{当前仓库}` 取仓库名，`{选择分支}` 可输入或选择本地分支，`{任务名}` 会在使用时询问。填入对话框和复制到剪贴板都会替换变量。
- 在条目的 **•••** 菜单里可以编辑、更改分类、复制或移出收藏。选择 **删除提示词** 并确认后，正文和对应的最近使用记录会一并删除。
- 在 **全部** 的 **管理与设置** 中点 **批量处理**，可勾选多条提示词或全选当前筛选结果，一次移动分类、加入或移出收藏，或确认删除。
- 收藏时可以新建分类，**管理分类** 支持改名、调整顺序或删除分类。删除分类时，默认把提示词保留在 **未分类**，并保留收藏状态。勾选 **同时删除分类内的提示词** 并确认，会永久删除该分类内的全部提示词及其最近使用记录。
- 外观可跟随 Codex，也可手动选择浅色或深色。所有聊天共用收藏和外观设置。

## 更新与本机数据

点击面板底部的版本号，可立即检查更新、开关自动检查或忽略某个新版。更新器读取本 GitHub 仓库的稳定版标签 `v主版本.次版本.修订号`，自动检查成功后六小时内复用结果。确认更新后，插件核对市场地址、发行标签和 `main` 分支，再由 Codex 安装。新开聊天或重启 Codex 后生效。需要手动更新时，可以复制面板给出的终端命令。[更新记录](CHANGELOG.zh.md)

收藏、分类、最近使用和外观保存在 Codex 用户目录下的 `mogoo-codex-prompts/prompts.sqlite3`，更新状态单独保存。切换项目或升级插件后仍可使用本机原有收藏。

## 开发

[plugin/](plugin/) 包含可安装的插件。安装 Python 和 Node.js 后，在仓库根目录运行以下命令，执行 Python 测试并检查面板 JavaScript 语法。

```powershell
python -B -m unittest discover -s tests
node --check plugin/panel.js
```

测试时可将 `MOGOO_PROMPTS_DATA` 指向临时目录，使用独立收藏库。发版时同步两份插件清单和更新记录，让稳定版标签与 `main` 指向同一提交。MCP 服务和面板从包内清单读取运行版本。

## 反馈

报告问题时，请附上面板底部的插件版本、Codex 版本和复现步骤。涉及私人提示词时，可以用示例文字复现。[提交 Issue](https://github.com/MogooStudio/mogoo-codex-prompts/issues)
