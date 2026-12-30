# Roundtable

Review a LaTeX paper with two AI assistants. Ask Claude to critique a paragraph, have GPT revise it, and decide which changes to keep.

[Download the latest ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) · [Release notes](https://github.com/CollapsarEcho/roundtable/releases)

## Quick start

You need Linux or WSL2 with Python 3.9 or later. There is nothing else to install first.

1. Extract the ZIP and open the `roundtable` folder in a terminal.
2. Run this command and leave the terminal open.

   ```bash
   bash start.sh
   ```

3. Open the private link from the terminal in your web browser.
4. Follow the two steps on the page. **Connect your assistants** shows whether [Codex CLI](https://developers.openai.com/codex/cli/) and [Claude Code](https://code.claude.com/docs/en/quickstart) are ready. If one is missing, it shows the command to install it or sign in. One subscription is enough. Then choose your paper's folder to open your first chat.

With only one of the two, click **Continue with Claude only** or **Continue with GPT only**. For other combinations, open **Use other assistants**, select one to see its possible partners, or open **All 21 pairings**. In the default mode, choose **GPT + Claude**, **GPT × 2** or **Claude × 2**. Two assistants from the same provider keep independent sessions and share one subscription and its limits. Grok, Qwen and DeepSeek are marked **Not integrated** and cannot be selected.

To use **GPT + Gemini** or **Gemini × 2**, run `bash start.sh gemini` instead and enter your Gemini API key when prompted. API charges may apply. Gemini reads shared text only. Claude and Gemini use separate profiles and cannot be paired together.

Click **+** beside a project to start another one, or the name **Roundtable** at the top of the sidebar to return to the start page. While a chat is empty, **Change assistants** lets you pick a different pair. Press **Ctrl+C** in the terminal to stop Roundtable.

## Review a paper

The interface is in English. **First read** and **Rewrite** follow the language of your instructions and recent comments. You can ask for another language. Edits keep the manuscript's language unless you request a translation. For an independent first read, only a language tag from prior conversations accompanies the selected passage and your optional note. Language detection uses [ELD profiles](languages/NOTICE.txt) locally.

1. Type `/revise` and choose your manuscript if prompted.
2. Select any words. For a common request, tap **Polish**, **Shorten** or **Connect**. It goes out at once, with nothing to type. **Polish** improves the wording and keeps the meaning, terms, numbers, citations and length. **Connect** links a paragraph to the text before it. When you select several paragraphs, **Merge** takes its place and joins them into one.
   To say something else, write a comment. The arrow sends it right away. **Save** keeps it, so you can collect several, then open the chat and send them together to Claude or GPT. You can also just ask, for example *“Where does the argument become hard to follow?”*
3. Open **View changes**. Removed words fade to grey and new words take the colour of the assistant that wrote them. Tap **Rewrite** between **Discard** and **Accept** to ask the other assistant for a fresh version. They receive your original request and the wording you rejected. **Accept** saves the edit in Roundtable and leaves your source files unchanged.
4. Choose **Drafts → Copy accepted edits**. Paste the instructions into your project agent to update the files and compile the PDF.

To make a small change yourself, tap the **¶** number above a paragraph, or **Equation** or **Cells** above an equation or table. A small heading opens together with its text, and disappears if you leave it empty. Equations and tables open as TeX and are drawn again when you save. The headings listed in **Contents**, which go as deep as those in your printed paper, stay as they are.

Swipe sideways on a wide table or equation to see the rest. The reader includes [XCharter Math](web/XCharter-Math-LICENSE.txt) and keeps the original TeX when you select a formula.

To have one assistant act on the other's advice, choose **Use feedback** on the reply you want. The next assistant gets that reply's recorded checks, even if you have since discussed something else. Quoting a reply, following up on a pending change or switching assistants on the same passage also carries the relevant checks.

When reviewing or revising a passage, both assistants are asked to consider its role in the section and how it connects to the surrounding paragraphs. For example, a transition in the discussion should build on what the introduction established and what the results support. Your instructions about wording, emphasis and scope take priority. **First read** stays independent.

Use `/debate` to compare independent views or `/plan` to draft a proposal. Debate reviews and summaries include the other assistant's recent checks. Plan revisions use the review of the specific version you are updating.

## Privacy and updates

Roundtable runs locally and sends model requests to your providers. Only add projects you can share with them. Keep your login link private.

The shared list identifies actions, failures and recognizable project files and line ranges. Working draft files are marked separately. The list omits command text, search terms, URLs, external paths and tool outputs. Gemini receives only action types and status. Local step details, messages and manuscript text are separate from this list. An empty list means no supported checks were recorded.

Before updating, stop the app and back up `~/.local/share/roundtable` and `~/.local/share/roundtable-board`, or your own folder if you start with `--board`. Extract the latest ZIP into a new folder or run `git pull --ff-only` in a Git checkout. Restart with the same command. If you started an older version from its menu, its board is in the folder of that version. Keep it with `--board`.

## License

Roundtable is available under the [MIT License](LICENSE). Third-party files keep their own licenses: [KaTeX](web/katex-LICENSE.txt), [XCharter Math](web/XCharter-Math-LICENSE.txt), the [language profiles](languages/NOTICE.txt) and the [provider icons](web/providers/NOTICE.txt).
