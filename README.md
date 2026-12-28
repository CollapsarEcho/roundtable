# Roundtable · 圆桌

Roundtable is a local web app for discussing ideas with AI partners, reviewing manuscripts and preparing edits for handoff.

[Download the latest ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) · [Release notes](https://github.com/CollapsarEcho/roundtable/releases) · [中文使用说明](#第一次启动)

## Getting started

Each teammate runs Roundtable on Linux or WSL2. Sign in to Codex CLI and Claude Code with your own accounts in the same environment. Model requests use the network. Only add projects whose contents you can share with your chosen providers.

Extract the ZIP into its own folder, or clone this private repository with `gh repo clone CollapsarEcho/roundtable`. From the Roundtable folder, run the following command with your paper's actual project path.

```bash
bash start.sh claude "/path/to/paper" --board "$HOME/.local/share/roundtable-board"
```

Open the private login link printed in the terminal, start a chat in the project and enter `/revise`. Review the changes in **Drafts**. Choose **Copy accepted edits** to hand them to the agent in your paper project for application and compilation.

## Updates

Stop Roundtable and back up your data and board folders. For a Git installation, run `git pull --ff-only` from the checkout. For a ZIP installation, extract the latest release into a new folder. Restart with the same project, `--home` and `--board` paths. If you kept boards inside the previous installation, preserve them before switching folders.

## Reporting issues

Include the release version, operating system and steps to reproduce the issue. Use sample text and remove private project details from screenshots. Keep manuscripts, chat history, credentials and access links out of this repository.

---

网页默认使用英文。聊天记录、论文和已保存的方案保留原文。正常讨论跟随你的输入语言，论文评语仍用中文，改稿沿用稿件语言。

你来做决定，两位 AI 分别给出意见、互相审阅。可选 Claude + GPT 或 Gemini + GPT。程序在本机运行，模型需要联网。

## 第一次启动

1. 在 Linux 或 Windows 的 WSL2 里解压到自己的文件夹。建议跟要讨论的项目分开放。需要 Bash、Python 3.8+，无需安装 Python 包。
2. 在同一个 Linux 环境安装并登录 [Codex CLI](https://developers.openai.com/codex/cli/)。用 `codex login status` 检查。
3. 如果选 Claude，安装 [Claude Code](https://code.claude.com/docs/en/quickstart)，运行 `claude auth login`。
4. 如果选 Gemini，无需安装 Claude。准备自己的 [Gemini API 密钥](https://aistudio.google.com/apikey)。启动时输入密钥，终端不会显示字符。也可在启动前自行设置环境变量 `GEMINI_API_KEY`。API 可能单独计费。
5. 在解压后的 roundtable 文件夹运行下面的命令，输入 1 或 2，再打开终端打印的完整本机链接。链接含访问码，请勿转发。按 Ctrl+C 退出。

```bash
bash start.sh
```

左侧添加一个具体的项目文件夹，例如 `~/projects/demo`，点击项目名右侧的 **+** 新建会话。建议先用无敏感内容的测试项目。也可以指定搭档和项目直接启动。

```bash
bash start.sh gemini ~/projects/demo
bash start.sh claude ~/projects/demo
```

### 让本地智能体接入论文

把下面这段交给管理圆桌的智能体，附上原始 ZIP 和论文项目路径。

> 请把圆桌解压到独立目录，先读包内 README。在同一个 Linux 或 WSL 环境用 `codex login status`、`claude auth status` 核对登录，只报告是否成功。先检查论文的正式 TeX 源文件和目录结构，排除投稿包副本、旧稿和构建目录。只添加指定论文目录，不移动、不改写稿件。检查 `/revise` 能否读到引言，告诉我具体要选的文件和范围。保留本机启动方式和数据目录，更新时备份数据，不要向他人发送访问码。

首次安装可用以下命令，把本机的方案和报告与程序目录分开。把引号内的示例路径换成实际论文目录。更新旧安装请沿用原有的 `--home` 和 `--board` 位置。

```bash
bash start.sh claude "/path/to/paper" --board "$HOME/.local/share/roundtable-board"
```

在项目下新建会话，输入 `/revise`。

- **分章论文**。项目中有 `latex/main.tex` 或 `main.tex`，主文件直接用 `\input` 或 `\include` 引用受支持目录中的章节时，可连续阅读。核对目录中是否包含所有目标章节。主文件内直接写的正文和嵌套引用不会自动展开。
- **单文件论文**。例如正文在 `writing/latex/manuscript.tex`。第一次 `/revise` 时在列表里选它，可同时选 `supplement.tex`。整篇按小节连续阅读。无需重命名论文或更换编译入口。
- **交接**。片段模式用 **Copy for project**，连续阅读用 **Drafts → Copy accepted edits**。交给论文项目的写作智能体，并指明圆桌中选择的项目目录，交接里的文件路径相对该目录。由它核对唯一原文、落稿和编译。

## 两种组合

| 功能 | Claude + GPT | Gemini + GPT |
|---|---|---|
| 聊天、辩论、起草和互评 | 双方 | 双方 |
| 查看本地项目文件 | 双方 | GPT |
| 定案、复制交接和导入回报 | 支持 | 支持 |
| 侧栏剩余额度 | Claude 5h / 7d，GPT 7d | GPT 7d，Gemini 只显示密钥配置状态 |

聊天、辩论、计划和改稿时，Claude 和 GPT 可按需只读查阅侧栏项目。还可在圆桌数据目录下创建 `read-roots.json`，例如 `["/home/me/projects/references", "/home/me/projects/other paper"]`。使用真实的绝对目录路径，避免符号链接。这些目录不会出现在侧栏，也不会创建会话。

每轮重新读取两份清单，已有会话也生效。要撤下某个目录，请检查侧栏和本机清单两处。已读入会话的内容会保留。Claude 每轮接收额外目录，Codex 继续使用只读沙箱。清单不提供系统级隔离。只列出可以一起讨论的项目。

侧栏可见时每 5 分钟自动更新。点模型名称左侧的图标，可单独刷新它的状态和可用额度。— 表示暂时查不到额度，Gemini 只检查密钥配置。

查询 Claude 额度时，圆桌会在已添加且受 Claude Code 信任的项目里以安全模式打开 `/usage`。没有这样的项目时，额度显示为 —。如订阅登录过期，在运行圆桌的终端环境里执行 `claude auth login --claudeai`，登录后点 Claude 图标。

普通讨论中，Gemini 每次收到本次会话的历史消息（长对话按预算节选，本机保留原文），包括之前的单独提问和 GPT 引用的文件内容。已粘贴的项目回报也可能包含在这些消息中。Gemini 无法自行打开文件或运行命令。使用前确认项目内容可以发送给所选服务，不要输入密钥或敏感数据。默认模型为 `gemini-3.5-flash-lite`，可用 `bash start.sh gemini --gemini-model 模型ID` 指定账户可用的 [generateContent 模型](https://ai.google.dev/gemini-api/docs/models)。

同一个数据目录只能由一个圆桌进程使用。更新时请保留完整的 `web/` 目录和同级的 Python 模块。

## 从讨论到交接

默认直接聊天。输入 `@` 选发言人，输入 `/` 调出命令。点会话名查看最新消息。侧栏顶部的 **Waiting for you** 汇总各会话等你处理的问题、已评审的方案和待审改动，点一项直接到对应位置。项目名右侧的 **+** 新建会话。

讨论显示为气泡。辩论按轮次分组，电脑上左右并排，手机上依次排列。**Feedback** 让你选择并补充意见，**Debate summary** 汇总共识、分歧、待验证项和下一步，**Plan** 展示草稿与评审，**Report** 展示对应版本的回报。已答问题、已用于起草的摘要、早期草稿和定案会收成带箭头的记录，点整行即可展开。绿色对勾标记当前已批准的方案。

想改主意时，点消息或卡片上的回复箭头，直接写要改的地方。输入框上方会显示引用，点 × 取消。发送后点引用可回到原文，折叠记录会自动展开。引用只用于讨论，回答、关闭或定案要在对应卡片上操作。聊天中途也可以用 `@` 指定下一位回答者。

**Feedback** 可以选一项点 **Confirm**，也可以直接写自己的答案点 **Answer**。推荐项不会自动选中，再点一次已选项可取消选择。点 **Later** 暂缓，**Resume** 恢复。点 **Close** 再确认可结束问题并保留原文。电脑和手机同步提醒状态。

| 命令 | 用途 |
|---|---|
| `/model` | 选回答者、模型与推理强度 |
| `/debate` | 双方独立判断、互相评议，最后总结共识、分歧与待验证项 |
| `/plan` | 起草一份独立方案，交给另一方评审 |
| `/delegate` | 打开当前会话的定案，复制到项目会话 |
| `/revise` | 连续阅读、独立试读、选段改稿，批量复制给论文项目会话 |

点消息旁的智能体头像，可调整对应模型及其支持的推理强度。还没有回复时，输入 `/model` 调整。设置从下一轮生效，也会用作新会话的初始设置。旧消息保留当时的署名。消息时间按设备本地时区显示，当天只显示时分。没有型号记录时显示发言人名称，未记录的强度省略。点名仍用 `@GPT`、`@Claude` 或 `@Gemini`。

辩论中双方会写明假设、比较取舍。只有你的偏好或范围会改变建议时，总结末尾才会用一句话提问。辩论不会生成选择卡或待办黄点。总结时插话，双方会补答后重新总结。总结结束后继续聊，点 **Update summary** 把后续讨论纳入摘要。旧摘要保留在原处，可以展开回看。

1. 可以直接用 **/plan**。已有辩论摘要时，点 **Draft plan** 也能起草。单方未完成的辩论不会生成双方总结。计划与辩论只影响下一条消息。
2. 点 **View plan** 查看全文，**Revise** 写具体意见。首轮有异议时自动修订一次，修订稿交回另一方复核。评审中断可点 **Retry review**。起草后继续发言、收到相关报告或修订失败，原稿会标记 **Revision needed** 并暂停批准。点 **Use discussion** 按后续讨论修订并复核，或继续用 **Revise**。决定放弃时，点 **Withdraw** 再确认，原稿和评审保留在历史里。
3. **Approve** 才会写入定案。复核仍有分歧时，可继续修改，或在 **Decide…** 写明取舍。两方同意也不代表证据已经核实。
4. 点右上角 **Plans** 选择定案。项目会话能读到本机文件时，用 **Copy instructions** 复制带路径和版本的短指令。否则用 **Copy full plan** 复制正文。粘贴到对应项目的 Codex 或 Claude Code 会话，在那里处理权限、进度和执行。浏览器拒绝剪贴板写入时会选中文本，手动复制即可。
5. 项目会话用 **Copy instructions** 里的路径写完报告后，圆桌自动把 **Project report** 放回原会话。长报告点 **Show full report** 展开，点 **View plan** 对照当时的方案。若项目会话无法写入，仍可在原版本点 **Add report** 粘贴全文或引用路径。单独粘贴路径只作记录。
6. 同一问题有新依据时，从当前定案或对应报告点 **Update plan** 并写明原因。新稿批准前原版仍有效，批准后可在两版之间切换。旧版仍能收迟到的报告，报告始终对应当时的版本。另起议题用 **/plan**，同名方案也不会相互覆盖。

## 连续阅读与改稿

在论文项目会话中输入 `/revise`。项目里有 `latex/main.tex` 或 `main.tex` 时直接打开。没有时先显示 **Choose manuscript**：选一个 `.tex` 主文件，需要时再勾上补充材料，也可以粘贴路径。列表按文件夹分组，最近改过的在前，不含存档和运行快照。选择按项目记住，之后直接打开，可在 **Drafts** 底部的 **Change manuscript** 更换。换稿件不会丢掉旧稿件的修改，选回来就会出现。

主文件引用各章时按章显示，每章从 ¶1 编号。正文写在一个文件里时整篇连续显示，目录直接列出小节，¶ 从头编到尾，补充材料用 ¶S1、¶S2。标题页信息和写在导言区的图注不显示，图注请在项目会话里改。第一次打开优先定位引言。点顶栏标题打开目录，点章名跳转，点右侧箭头展开小节。**Aa** 调整字号，放大镜搜索正文和已采纳的改稿。

同一论文项目的所有会话共用一份工作稿。已采纳正文和待审建议会同步，讨论留在各自会话，阅读位置、固定段落和字号由每台设备按会话记住。单独粘贴的片段仍留在本会话。

改稿聊天按时间顺序显示本会话各段落的批注和回复。批注旁标明当时的段落或章节。换段只改变下一条批注的目标，正在生成的回复会继续显示。切换搭档也会保留聊天阅读位置。

右上角 **Drafts** 旁的数字表示待审数。打开后，待审稿排在最前。点段号或预览回到正文，点 **History** 查看各版文字、来源会话和修改者。升级时圆桌从原会话记录恢复工作稿，保留各版建议。已采纳的版本作为底稿，此后基于该稿的最新建议仍待审。另一个旧会话中独立写的竞争版本保留在历史中。

**阅读范围和修改范围分开。** 固定段落或选中文字只限定修订位置。平时提问和改稿会附上当前章的工作稿正文、最近讨论和相关旧稿。选区外最多附带 6 万字符，长章优先保留附近的完整段落，待审稿单独标明。Claude 和 GPT 可按需只读查阅当前项目、圆桌目录、侧栏项目和本机配置的参考目录，核对其他章节、术语及资料。磁盘原稿可能尚未包含圆桌改动。Gemini 只接收文字，不能自行查阅本地项目。**First read** 只对这一次试读隐藏讨论、旧稿和选区外的上下文，下一次正常提问恢复查阅能力。

**在正文里选范围。** 手机上，段号在每段上方的空隙里，与正文左对齐。电脑上，段号位于首行左侧。点正文固定一段，点段号开始选范围，再点同一章的末段或它的段号，选中的段号和左侧竖线都会变紫。正选、倒选都可以，点 **Cancel** 能回到之前的选择。相隔较远时，点顶栏下方的 **Selection**（正在选段时显示 **By number…**），用 **From** 和 **Through** 指定起止段，再点 **Select range**。电脑也可以固定一段，按住 Shift 点另一段。

选好范围不会发送消息。点左下角的搭档图标或右下角的 GPT 图标，进入与它的聊天。两边都能讨论和改稿，在谁的聊天里就由谁改。提问只得到回答，明确要求改动时才出改稿。选好多段后，切换搭档、点正文或划词都会保留范围。要改选多段，重新点起止段号。要恢复单段或选词，先点 **Unpin**。阅读和聊天共用同一个选择栏。电脑上它并入顶栏，跟在章节名后面。手机和较窄的窗口里，它在顶栏下方。聊天时可直接点 **Selection** 调整范围，点左侧段号回到正文预览或采纳改稿。

**按讨论意见改稿。** 在建议下点 **Use feedback**，默认沿用这条建议对应的段落。可用 **From** 和 **Through** 调整同章内的起止段，补充要求后点 **Draft with Claude** 或 **Draft with GPT**，由当前聊天的一方起草。想让另一方改，先切到它的聊天，再点同一条回复的 **Use feedback**。起草者会拿到这条完整回复和当前工作稿。一次可以改多处，跨标题、图表或排版命令时分别改写两边的正文。查看多段改稿时，顶栏下方会标明实际改动的段数。点 **View changes** 看差异，用 **Preview** 通读。点 **Accept** 才会把整组改动存入圆桌工作稿，论文源文件保持原样。

**调整分段。** 点后一段，选 **Selection → Join with previous paragraph**，或在聊天里发“这里跟前面一段连起来”。选了连续几段后可点 **Join selected paragraphs**。也可以选两段，在聊天里发“这两段能不能合并一下”查看合段预览。只选了一段时，圆桌会保留批注。点 **Include previous** 或 **Include next**，核对范围后再发送。若有重叠的待审稿，先点 **Review pending** 查看并决定取舍。圆桌只合并相邻正文，遇到标题、图表或独立排版块会停下。选中文字后，选 **Split before selection** 或 **Split after selection**，在选区前或后断段。先看预览，点 **Accept** 后每段都可以继续单独修改。段号沿用原文位置，合段显示为 ¶9–10，拆段显示为 ¶9.1、¶9.2。历史保留，交接时同一处原文只替换一次。

**删除整段。** 固定一段，选 **Selection → Delete paragraph**。圆桌先给出待审稿，点 **Accept** 后该段才从正文隐去。交接前想找回，点 **Drafts** 里该段的 **Restore**。该段已有待审稿时先作决定。带标签或排版命令的段落请在论文项目里删除。

不同会话可以同时改不同段落。一个会话正在改的范围，其他会话可以阅读和讨论。重叠改写需等本轮结束，期间提问照常回答，只是不出改稿。选区内有别的待审稿时也一样。若有整节建议，请先从 **Drafts** 打开它，继续修改或作出决定，再改其中一段。若批注时该段被更新，输入内容会保留，请重新选定位置。

论文正文、片段、预览和红蓝修订对照优先使用本机的 Segoe UI，未安装时使用系统无衬线字体。连续阅读默认电脑 17 px、手机 16 px。聊天和公式沿用各自的字体。

阅读器支持 `\textbf` 加粗、`\emph` 强调、`\textit` 斜体和 `\texttt` 等宽。格式内可以单独选词。选区跨过格式边界时，圆桌会将跨界的格式块完整纳入选区，保留配对的花括号。

1. **选范围**。滚动停下后，屏幕中部的自然段左侧显示浅紫色细线。点段落或任一模型图标即可固定，左侧竖线随之加深加粗。也可在同一段内选词，或点正文里的标题选整节、整章。翻到别处后，顶栏下方的选择栏会在左侧高亮显示返回方向和固定的段号。点段号回到目标，点 **Unpin** 继续跟随阅读。
2. **讨论和修改**。阅读时正文一直延伸到屏幕底边，两个模型图标悬浮在左右下角。可在两者之间滚动正文、选择文字。选中文字后，选择栏会显示选文预览。点任一模型即可带着选区进入聊天。点选文右侧的 × 可清除选词，保留段落和批注。手机上向下阅读时，顶栏收成一条细线，显示章节、段号和进度，向上滚动或点细线即可恢复。在正文左滑进入上次的聊天，初次默认 GPT。画面跟随手指移动，滑到一半退回即可取消。在聊天记录上右滑返回原阅读位置，也可点顶部的 **‹ Text** 定位到固定段落。换搭档点输入框右侧的图标，或回到阅读页点另一个图标，切换时保留批注、选区和聊天阅读位置。点图标后，输入框从该图标处展开，返回时收回原位。输入框右侧的图标标明当前搭档。输入框空白时点它会向上展开两个图标，点另一个即可切换搭档。输入文字后图标变成向上箭头，点它发送。模型回复时，按钮变成圆形中的方块，点它即可停止。期间可以先写下一条批注，回复结束或停止后再发送。长批注可占满整行，按钮靠右下角。想让模型独立复述时，点聊天页顶部引文旁的 **First read**，圆桌会交给没写当前稿的一方。发送成功后，选中文字移到对应回复上方，长引用可展开。下一轮仍固定在原段落，需要限定词句时重新选取。发送失败会保留选区和批注。
3. **核对改动**。点 **View changes** 回到正文对照整段，红色删除线标出旧字，蓝色标出新增。审稿条位于屏幕底部，左侧的小图标标明这一稿由谁写，点 **‹ ›** 切换各处待审改动。决定一处后自动跳到下一处，还有未发送的批注时则留在原处。可以继续给意见、切换搭档复核，也可以点 **Preview**。点 **Accept** 后，新稿成为下一轮底稿。点 **Keep original** 则结束这次建议。回复右下角会标为 **Accepted** 或 **Original kept**，点状态可回看当时的改动和段落位置。提议和决定均保留在改稿历史中。选中文字要求删除时，先核对删去后的整段，再决定是否采纳。旧版未能处理的删除建议，如果原待审稿仍在，可点对应回复下的 **Preview deletion** 恢复预览。
4. **一次交接**。在该项目的任一会话中点 **Drafts → Copy accepted edits**，粘贴到论文项目的写作会话。圆桌按论文顺序整理原文、替换稿、文件名和编译检查要求，不带未采纳稿及评语。项目会话负责落稿和编译。落稿后，圆桌在下次打开或刷新阅读器、发送批注或复制时核对源文件。源文件与采纳稿一致的修改会移出待交接列表，归入 **Drafts → Earlier**，历史保留，同一段可以反复修改和交接。只是换行位置不同也算一致。若写入的文字与采纳稿不同，修改会留在 **Source changed**，复制时会指出段落，请先核对源文件和历史。

阅读器和聊天支持 `$…$`、`\(…\)`、`$$…$$`、`\[…\]`。阅读器还能预览 equation、align、gather 等独立公式和主文件导言区及其直接引用的 `macros.tex` 中的简单符号定义。长公式可左右滑动，点 **TeX** 查看原文。选中行内公式的一部分会选中整条公式。红蓝对照、采纳和复制交接均以原始 TeX 为准。

阅读器可预览简单双列表格及 `\contributionblock`、`\pubentry` 发表清单。表格只读，发表清单可在单个字段内选词。若论文已生成作者年份制的 `build/main.bbl` 或 `main.bbl`，则用其中的署名和年份显示文献。`\citet` 随正文显示，`\citep` 使用括注，`\citeyear` 只显示年份。缺少署名时保留叙述式引用原命令。

排版使用圆桌本地按需加载的 KaTeX 0.16.47（MIT，见 `web/katex-LICENSE.txt`）和浏览器原生 MathML，无需另外安装字体。阅读器不会编译论文或跟随图片路径。章节、图表与公式的 `\ref`、`\eqref` 编号来自论文上次编译的 `build/main.aux` 或 `main.aux`。缺少可靠编号时保留标签。重新编译后再打开阅读器即可更新编号。图表可展开看源码，无法解析的公式保留原文。单轮最多选约 9 万字符的正文，正文按空行、标题和独立排版块划分。

### 单独改片段

只想改一小段时，在 **Choose manuscript** 点 **Paste text instead**，或点 **Drafts** 底部的 **Edit a passage**。项目里找不到完整的 `.tex` 稿件时，会直接打开这个片段模式。片段版本单独保存，交接时单独复制。

1. 选择章节，例如 `latex/chapters/introduction.tex`，用 **From** 和 **Through** 选连续几段，再点 **Open passage**。也可以直接粘贴。打开只在本次会话保存 v1，不会启动模型。
2. 点 **First read** 让读者复述逻辑、指出跳步。圆桌只附上当前稿或正在对照的候选稿，不附聊天、旧稿、作者意图和输入框里的文字。然后用 **Review** 说明你想表达什么，让它指出落差。复核和修订会参考同一片段最近的讨论。
3. 点 **Use feedback** 引用评语，告诉另一方要采用哪几点。也可直接用 **GPT · Revise** 提出修改。要限制范围，在 **Draft** 或 **Preview** 中选中文字，确认出现 **Only** 后发送。圆桌只替换选区，其他文字原样保留。下拉菜单可互换读者和执笔者。
4. 点 **Changes** 看差异，**Preview** 读候选稿。可以再试读、继续改，也可以用 **Keep** 保留原稿。点 **Use revision** 或 **Edit → Save version** 才保存新版。旧版本可恢复为新版。点 **New** 换段，从旧记录点 **View draft → Resume passage** 可以接着改。
5. 满意后点 **Copy for project**，粘贴到论文项目的写作会话。复制内容包含原文、确认稿、替换范围和编译检查要求，不带评语。项目会话负责落稿、编译并返回 PDF。圆桌不会写入论文或自动发送消息。只要正文时点 **Copy text**。

章节列表只读取当前项目根目录以及 `latex/`、`chapters/`、`latex/chapters/` 下的普通 UTF-8 `.tex` 文件，文件上限 1 MB，每次最多 16,000 字符。选段按空行和常见章节命令划分，请先核对预览。复制交接时若源文件中的选段有变化或无法唯一定位，先重新选段核对。粘贴的原文由项目会话核对。

## 项目会话如何交回报告

新定案自带回报说明，旧定案用 **Copy instructions** 获取同样的说明。项目会话需要能写入对应的本机 `reports/` 目录。其他机器上的同名目录不会同步。圆桌不改项目权限，也不接管外部会话。原有执行记录和工作区仍然保留。

- 按指令给出的文件名新建 UTF-8 Markdown 文件，最多 10 万字符。末行单独写入指定的「对应定案」链接，去掉反引号。文件名和链接必须指向同一版本。补充报告在 `.md` 前加 `-2`、`-3` 等，避免改写已收录文件。
- 圆桌每 3 秒检查一次本机报告目录，启动时补收离线期间的报告。正在讨论的会话会等这轮结束。同一文件只收一次，未写完、无法匹配和符号链接文件会跳过。
- 报告只作参考，收录不会自动调用模型。后续讨论时双方都可能读到报告，请勿写入密钥或不宜分享的数据。可以问“逐项对照这版的验收标准，列出缺失证据和需要修订的判断”。

## Markdown 记录

每个项目的圆桌目录位于程序目录下，和实际项目分开。定案采用[保留原决策并记录替代关系的做法](https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/adr-process.html)。主讨论留在会话里，日常发言不会各自产生 Markdown 文件。

| 文件 | 何时写入 | 怎么看 |
|---|---|---|
| `DECISIONS.md` | 定案或添加回报时更新 | 当前定案在前，历史版本在后，回报紧跟对应版本 |
| `plans/*.md` | 每次批准一份新文件 | 版本、来源、评审、修订原因、前一版链接和完整方案 |
| `reports/*.md` | 项目写入或手动添加回报 | 独立保存，链接到当时的定案。同版重复提交相同文字只记一次 |
| `discussions/*.md` | **Plans → Save chat as Markdown** | 手动保存讨论快照。相同内容复用，新增内容另存 |

先按索引选择版本，避免按文件修改时间猜测。旧定案按 v1 展示。打开定案时若文件缺失或与批准记录不符，界面只提供原始正文。请用 **Update plan** 修订，避免直接改写快照。自己的笔记可以写在索引的两条 `roundtable:index` 标记之外。索引可从会话记录重新生成，若原索引包含无法匹配的记录，会保留原文件并提示检查。

备份时同时保留程序旁的项目目录和本机的会话数据。仅复制 Markdown 可以阅读定案与回报，无法恢复所有聊天和版本操作。分享给别人请使用原始分享包。

## 快速切换会话

模型思考时，圆弧边缘的细线缓缓明暗交替，圆环本身保持原色。浅色界面用浅蓝提示 GPT、浅橙提示 Claude 或 Gemini，深色界面统一用白光。两位模型同时思考时，两段细线轮流亮起。

如果系统开启了「减少动态效果」，细线默认常亮。想单独开启圆环呼吸，点侧栏头像，勾选 **Pulse logo on this device**，再点 **Save**。这个选项只在减少动态效果时出现，选择仅保存在当前浏览器。

电脑上点「圆桌」右侧的三色圆环，窄栏会跨项目显示最近 6 个会话。新建会话或收到新消息后，列表按时间更新。浏览会话不改变顺序，鼠标或键盘正在选择时暂缓重排。

缩写随标题自动生成。悬停查看全名和项目，点缩写直达会话。底部的放大镜能按会话名或项目名查找全部会话。再点圆环恢复项目分组。手机上点标题左侧的圆环打开侧栏，点侧栏外部收起。

## 保存和切换

聊天、项目列表和访问码保存在 `~/.local/share/roundtable`。定案、回报和手动保存的讨论保存在程序旁的项目子目录。Gemini 组合在上述两个位置分别使用独立的 `profiles/gemini/` 子目录。切回原组合可继续原来的聊天。分享时请转发原始压缩包，避免打包使用后的目录。

更新前请先备份上述两个位置。将新包解压到独立目录，保留原有项目目录和 `profiles/` 的相对位置。沿用原来的会话数据目录，确认能看到原聊天和定案后再整理旧目录。归档旧报告时可用 `legacy-` 作为文件名前缀，圆桌会跳过这些文件。

仅监听本机 127.0.0.1，默认端口 8765，没有自动隧道。端口占用时可加 `--port 8766`。在解压后的 `roundtable/` 目录运行 `python3 -B -m unittest` 可做离线测试，测试会临时监听本机端口。安装 Firefox 后，可用 `python3 -B -m tests.browser_test` 测试网页，选项有 `--portrait`、`--mobile`、`--mobile --small`、`--gemini`。

## 扩展搭档

目前是固定 GPT 加一个可替换搭档。参考 `gemini_provider.py` 和 `roundtable.py` 中的 LocalAgent。搭档声明 key 和 reads_files，提供 options、status、command、encode 和 parse。通过 stdin 传入请求，通过逐行 JSON 返回结果。新搭档在 NAMES 和 PARTNERS 中注册一个受信任的英文小写标识及工厂，再补充 `tests/test_roundtable.py` 的搭档测试。网页和编排共用搭档标识。只支持对话的搭档请保持 reads_files 为 False。

## 个人资料

首次使用默认显示 **Me** 和首字母。点击侧栏顶部的个人资料，输入昵称，点 **Choose photo** 选择 JPG、PNG 或 WebP 图片（不超过 12 MB），再点 **Save**。点 **Remove** 并保存可恢复首字母头像。浏览器只发送居中裁剪的 160 × 160 缩略图。昵称和头像保存在本机圆桌数据目录的 `profile.json`，两种搭档组合共用。更新时保留该文件。请勿把个人资料文件转发给其他人。

圆桌图标随网页深浅色切换，iPhone 主屏图标固定使用深色版。

聊天、卡片、历史记录和界面控件共用一套字体规则，电脑和手机的深浅色模式都适用。中文使用设备上的系统字体，西文和数字优先使用 Anthropic Serif Text，代码中的西文和数字优先使用 Anthropic Mono Web。不同设备的中文外观可能略有差异。

可将有权用于网页的常规字重 WOFF2 文件分别命名为 `serif.woff2` 和 `mono.woff2`，放入 `~/.local/share/roundtable/fonts/` 后重启圆桌。每个文件最多 512 KiB，两种搭档组合共用。浏览器优先使用已安装的对应字体，登录后按需加载并缓存网页字体。缺少文件或字形时使用备用字体。分享包不含个人字体文件。

Claude、OpenAI 和 Gemini 标志取自 [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0/icons)，已内嵌到本地页面。
