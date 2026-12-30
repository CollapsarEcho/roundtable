# Roundtable

Review a LaTeX paper with two AI assistants. Ask Claude to critique a paragraph, have GPT revise it, and decide which changes to keep.

[Download the latest ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) · [Release notes](https://github.com/CollapsarEcho/roundtable/releases)

## Quick start

1. On Linux or WSL2, install Python 3.9+ and sign in to [Codex CLI](https://developers.openai.com/codex/cli/), [Claude Code](https://code.claude.com/docs/en/quickstart) or both in the same environment. One subscription is enough.
2. Extract the ZIP and open the `roundtable` folder in a terminal.
3. Run the command below and open the private link printed in the terminal.

```bash
bash start.sh claude --board "$HOME/.local/share/roundtable-board"
```

On the first page, select an assistant to see its possible partners, or open **All 21 pairings**. In the default mode, choose **GPT + Claude**, **GPT × 2** or **Claude × 2**. Two assistants from the same provider keep independent sessions and share one subscription and its limits. Grok, Qwen and DeepSeek are marked **Not integrated** and cannot be selected.

To use **GPT + Gemini** or **Gemini × 2**, replace `claude` with `gemini` in the launch command and enter your Gemini API key when prompted. API charges may apply. Gemini reads shared text only. Claude and Gemini use separate profiles and cannot be paired together.

Check the connection status below the picker and follow any sign-in instructions. Choose your paper's folder to open your first chat. Click **+** beside a project to start another one. While a chat is empty, **Change assistants** lets you pick a different pair. Press **Ctrl+C** in the terminal to stop Roundtable.

## Review a paper

1. Type `/revise` and choose your manuscript if prompted.
2. Select any words and write a comment. Add as many as you like, then open the chat and send them together to Claude or GPT. You can also just ask, for example *“Where does the argument become hard to follow?”*
3. Open **View changes**. Removed words fade to grey and new words take the colour of the assistant that wrote them. **Accept** saves the edit in Roundtable and leaves your source files unchanged.
4. Choose **Drafts → Copy accepted edits**. Paste the instructions into your project agent to update the files and compile the PDF.

Swipe sideways on a wide table or equation to see the rest. The reader includes [XCharter Math](web/XCharter-Math-LICENSE.txt) and keeps the original TeX when you select a formula.

For discussion, use `/debate` to compare views or `/plan` to draft a proposal.

## Privacy and updates

Roundtable runs locally and sends model requests to your providers. Only add projects you can share with them. Keep your login link private.

Before updating, stop the app and back up `~/.local/share/roundtable` and your board folder. Extract the latest ZIP into a new folder or run `git pull --ff-only` in a Git checkout. Restart with the same command.
