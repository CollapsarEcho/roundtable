# Roundtable

**Revise a LaTeX paper with two AI assistants.** Choose a pair and open your project folder. Highlight a passage, leave a comment and decide which edits to keep.

[Download the latest ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) · [Quick start](#quick-start) · [Review a paper](#review-a-paper) · [Debate](#debate) · [Release notes](https://github.com/CollapsarEcho/roundtable/releases)

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-desktop.png" alt="The setup page shows connected assistants, available pairings and three example project folders."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-phone.png" alt="The phone setup page shows both assistants and the project folder picker."></a></td>
  </tr></tbody>
</table>

*Open any image for a full-size view. The example projects, paper and conversations are fictional.*

## Review a paper

### 1. Select the words and add a comment

In `/revise`, the author highlights **“lowered air temperature”** and asks a question about the results.

> Check this against Table 1.1. What did we actually measure?

Send the comment to one assistant or both. **Save** lets you collect comments and send them together. The phone shows the note as it is written. On the desktop, Claude spots the mismatch. The sensors measured pavement temperature.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-desktop.png" alt="Claude and GPT discuss the highlighted phrase and the author’s comment about Table 1.1."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-phone.png" alt="The author highlights “lowered air temperature” and adds a comment to the passage."></a></td>
  </tr></tbody>
</table>

### 2. Review the change and choose Discard, Rewrite or Accept

Choose **Use feedback** on Claude’s reply and ask GPT to correct the claim. Open **View changes** to see the whole paragraph. The old wording fades to grey. GPT’s proposed text appears in blue.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-desktop.png" alt="Claude flags a claim about air temperature and GPT revises it beside the manuscript."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-phone.png" alt="The same change in the phone reader with Discard, Rewrite and Accept controls."></a></td>
  </tr></tbody>
</table>

<p align="center"><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/gpt-edit-desktop.png"><img width="680" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/gpt-edit-desktop.png" alt="GPT changes the claim to a comparison of shaded and sunlit pavement, leaving comfort as an open question."></a></p>

<p align="center"><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/review-controls-desktop.png"><img width="560" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/review-controls-desktop.png" alt="The original comment stays above Changes, Preview, Discard, Rewrite and Accept."></a></p>

- **Discard** keeps the current text and reopens this comment.
- **Rewrite** sends the other assistant the original request and the wording you rejected. The new version still needs your approval.
- **Accept** makes this version the starting point for your next edit. The LaTeX source files stay unchanged.

To ask for a different version, type your instructions while the suggestion is open. If it covers several paragraphs, use the up and down arrows or tap a paragraph to choose one. The number above the keyboard shows which passage your note goes with. **All 5 places**, for example, includes all five places in this suggestion. Other suggestions stay pending. Paragraphs that move text between them stay together.

Once you start typing, your note keeps its target as you scroll. Tap its number to return to the passage, or **×** to detach the note and keep the suggestion for later. You still review the new wording before accepting it.

### 3. Ask the other assistant to rewrite the same passage

Here the author chooses **Rewrite**. GPT left pedestrian comfort as an open question. Claude spells out exactly what the study did and did not measure. The new wording appears in orange.

<p align="center"><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/claude-edit-desktop.png"><img width="680" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/claude-edit-desktop.png" alt="Claude reports the 5.2 °C difference across 24 blocks and states that air temperature and pedestrian comfort were unmeasured."></a></p>

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/rewrite-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/rewrite-desktop.png" alt="The conversation shows Rewrite from GPT to Claude. The earlier edit is marked Replaced and the new paragraph is ready for review."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/rewrite-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/rewrite-phone.png" alt="Claude’s alternative appears in orange. The GPT icon on Rewrite shows who would take the next turn."></a></td>
  </tr></tbody>
</table>

### 4. Accept and hand off the draft

Use **Preview** to read the paragraph without markup. After **Accept**, open **Drafts** to see the accepted version, inspect earlier suggestions or undo the change. Choose **Copy accepted edits** and paste the instructions into your project agent’s chat to update the LaTeX files and compile the PDF.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-desktop.png" alt="Drafts shows the accepted Claude revision, the earlier GPT proposal and Copy accepted edits."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-phone.png" alt="The phone shows the new text and the accepted change with Earlier, Undo and Copy accepted edits."></a></td>
  </tr></tbody>
</table>

<details>
<summary>Shortcuts, independent reading and language preferences</summary>

Select text and choose **Polish**, **Shorten** or **Connect** to send a request immediately. **Polish** asks the assistant to keep the meaning, terms, numbers, citations and length. **Connect** links a paragraph to the text before it. When you select several paragraphs, **Merge** takes its place and joins them into one.

The interface is in English. **First read** and **Rewrite** follow the language of your instructions and recent comments. You can ask for another language. Edits keep the manuscript's language unless you request a translation. For an independent first read, only a language tag from prior conversations accompanies the selected passage and your optional note. Language detection uses [ELD profiles](languages/NOTICE.txt) locally.

When reviewing or revising a passage, both assistants are asked to consider its role in the section and how it connects to the surrounding paragraphs. For example, a transition in the discussion should build on what the introduction established and what the results support. Your instructions about wording, emphasis and scope take priority. **First read** stays independent.

Choosing **Use feedback** also passes along the checks recorded for that reply, even after the discussion moves on. Quoting a reply, following up on a pending change or switching assistants on the same passage also carries the relevant checks.

</details>

## Quick start

You need Python 3.9 or later. One assistant subscription is enough to get started. [Download the ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) and extract it.

### Windows

1. Install [Python for Windows](https://www.python.org/downloads/windows/) if needed. Enable **Add Python to PATH** if the installer offers it. WSL is optional.
2. In the extracted `roundtable` folder, double-click **Start Roundtable.bat**. Keep the terminal open. If your browser stays closed, open the private link printed in the terminal.
3. Use your Windows installations of Codex CLI and Claude Code. The setup page gives you PowerShell commands for any missing steps. Choose a local project folder such as `C:\Projects\paper`.

Windows and WSL keep separate sign-ins, chats and drafts. For Claude subscriptions, native Windows shows sign-in status only. Usage estimates are available on Linux and WSL.

### Linux or WSL2

![Extract the ZIP, run bash start.sh in the roundtable folder, then open the private link in your browser.](https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/start.svg)

1. Open a terminal in the extracted `roundtable` folder. Run the command below and leave the terminal open.

   ```bash
   bash start.sh
   ```

2. Open the private link printed in the terminal.

### Open your paper

**Connect your assistants** checks [Codex CLI](https://developers.openai.com/codex/cli/) and [Claude Code](https://code.claude.com/docs/en/quickstart) and shows any commands needed to install them or sign in. Choose the folder containing your paper. In the first chat, type `/revise` and select the manuscript if prompted.

<details>
<summary>Assistant pairings, Gemini mode and new chats</summary>

With only one of the two, click **Continue with Claude only** or **Continue with GPT only**. For other combinations, open **Use other assistants**, select one to see its possible partners, or open **All 21 pairings**. In the default mode, choose **GPT + Claude**, **GPT × 2** or **Claude × 2**. Two assistants from the same provider keep independent sessions and share one subscription and its limits. Grok, Qwen and DeepSeek are marked **Not integrated** and cannot be selected.

To use **GPT + Gemini** or **Gemini × 2**, run `bash start.sh gemini` on Linux or WSL and enter your Gemini API key when prompted. On Windows, set `GEMINI_API_KEY` in your PowerShell session and run `& ".\Start Roundtable.bat" --partner gemini` from the extracted folder. API charges may apply. Gemini reads shared text only. Claude and Gemini use separate profiles and cannot be paired together.

Click **+** beside a project to start another one, or the name **Roundtable** at the top of the sidebar to return to the start page. While a chat is empty, **Change assistants** lets you pick a different pair. Press **Ctrl+C** in the terminal to stop Roundtable.

</details>

## Edit LaTeX in context

Select a **¶** number to edit a paragraph, **Equation** to edit a formula or **Cells** to edit a table. The reader shows the TeX for that passage and renders it again when you save.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-desktop.png" alt="Editing a paragraph with a LaTeX cross-reference between a rendered equation and a temperature table."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-phone.png" alt="The phone editor shows the same equation, editable paragraph and table with Save and Cancel controls."></a></td>
  </tr></tbody>
</table>

Swipe sideways on wide tables and equations. The reader uses [XCharter Math](web/XCharter-Math-LICENSE.txt) and keeps the original TeX when you select a formula. Small headings open with their paragraphs and disappear if left empty. Headings listed in **Contents** stay in place.

## Debate

Use `/debate` to hear independent views before the assistants critique each other’s reasoning. In this example, three measurements cannot establish a daily mean. The assistants agree on a more precise opening for the abstract.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-desktop.png" alt="Claude and GPT compare two openings for the abstract, critique them and propose a sentence together."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-phone.png" alt="The same debate stacks the independent views and critiques vertically on the phone."></a></td>
  </tr></tbody>
</table>

Use `/plan` to draft a proposal. Debate reviews and summaries include the other assistant’s recent checks. Plan revisions use the review of the specific version you are updating.

## Privacy and updates

Roundtable runs locally and sends model requests to your providers. Only add projects you can share with them. Keep your login link private.

The shared list identifies actions, failures and recognizable project files and line ranges. Working draft files are marked separately. The list omits command text, search terms, URLs, external paths and tool outputs. Gemini receives only action types and status. Local step details, messages and manuscript text are separate from this list. An empty list means no supported checks were recorded.

Before updating, stop the app and back up the `roundtable` and `roundtable-board` folders under `%USERPROFILE%\.local\share` on Windows or `~/.local/share` on Linux and WSL. If you use `--board`, back up that folder too. Extract the latest ZIP into a new folder or run `git pull --ff-only` in a Git checkout. Restart with the same command. If you started an older version from its menu, its board is in the folder of that version. Keep it with `--board`.

## License

Roundtable is available under the [MIT License](LICENSE). Third-party files keep their own licenses: [KaTeX](web/katex-LICENSE.txt), [XCharter Math](web/XCharter-Math-LICENSE.txt), the [language profiles](languages/NOTICE.txt) and the [provider icons](web/providers/NOTICE.txt).
