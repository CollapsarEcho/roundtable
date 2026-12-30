# Roundtable

Review a LaTeX paper with two AI assistants. Ask Claude to check a claim, let GPT revise the passage, and decide which edits to keep. Your source files stay unchanged until you hand off the draft.

[Download the latest ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) · [Quick start](#quick-start) · [Review a paper](#review-a-paper) · [Debate](#debate) · [Release notes](https://github.com/CollapsarEcho/roundtable/releases)

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-desktop.png" alt="Claude flags a claim about air temperature and GPT revises it beside the manuscript."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/revision-phone.png" alt="The same change in the phone reader with Discard, Rewrite and Accept controls."></a></td>
  </tr></tbody>
</table>

*The paper and conversations in these screenshots are fictional. Open any image for a full-size view.*

## Quick start

You need Linux or WSL2 and Python 3.9 or later. One assistant subscription is enough to get started.

![Extract the ZIP, run bash start.sh in the roundtable folder, then open the private link in your browser.](https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/start.svg)

1. [Download the ZIP](https://github.com/CollapsarEcho/roundtable/releases/latest/download/Roundtable-latest.zip) and extract it. Open a terminal in the `roundtable` folder.
2. Run the command below and leave the terminal open.

   ```bash
   bash start.sh
   ```

3. Open the private link printed in the terminal. **Connect your assistants** checks [Codex CLI](https://developers.openai.com/codex/cli/) and [Claude Code](https://code.claude.com/docs/en/quickstart) and shows any commands needed to install them or sign in.
4. Choose the folder containing your paper. In the first chat, type `/revise` and select the manuscript if prompted.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-desktop.png" alt="The setup page shows connected assistants, available pairings and three example project folders."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/setup-phone.png" alt="The phone setup page shows both assistants and the project folder picker."></a></td>
  </tr></tbody>
</table>

<details>
<summary>Assistant pairings, Gemini mode and new chats</summary>

With only one of the two, click **Continue with Claude only** or **Continue with GPT only**. For other combinations, open **Use other assistants**, select one to see its possible partners, or open **All 21 pairings**. In the default mode, choose **GPT + Claude**, **GPT × 2** or **Claude × 2**. Two assistants from the same provider keep independent sessions and share one subscription and its limits. Grok, Qwen and DeepSeek are marked **Not integrated** and cannot be selected.

To use **GPT + Gemini** or **Gemini × 2**, run `bash start.sh gemini` instead and enter your Gemini API key when prompted. API charges may apply. Gemini reads shared text only. Claude and Gemini use separate profiles and cannot be paired together.

Click **+** beside a project to start another one, or the name **Roundtable** at the top of the sidebar to return to the start page. While a chat is empty, **Change assistants** lets you pick a different pair. Press **Ctrl+C** in the terminal to stop Roundtable.

</details>

## Review a paper

### Ask about a specific phrase

Select words and write a comment. Send it now or choose **Save** to collect several notes. Ask one assistant or both. Here the author asks what the sensors measured, and both assistants check the claim against the results table.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-desktop.png" alt="Two assistants respond to a comment on the highlighted phrase about air temperature."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/comments-phone.png" alt="The author selects a phrase and writes a comment asking what the study actually measured."></a></td>
  </tr></tbody>
</table>

Choose **Use feedback** on a reply to pass it to the other assistant. Open **View changes** to compare the original wording in grey with the proposed wording in the writer’s colour. **Rewrite** asks the other assistant for a fresh version with your request and the rejected wording. **Accept** saves the edit in the shared Roundtable draft.

<details>
<summary>Shortcuts, independent reading and language preferences</summary>

Select text and choose **Polish**, **Shorten** or **Connect** to send a request immediately. **Polish** asks the assistant to keep the meaning, terms, numbers, citations and length. **Connect** links a paragraph to the text before it. When you select several paragraphs, **Merge** takes its place and joins them into one.

The interface is in English. **First read** and **Rewrite** follow the language of your instructions and recent comments. You can ask for another language. Edits keep the manuscript's language unless you request a translation. For an independent first read, only a language tag from prior conversations accompanies the selected passage and your optional note. Language detection uses [ELD profiles](languages/NOTICE.txt) locally.

When reviewing or revising a passage, both assistants are asked to consider its role in the section and how it connects to the surrounding paragraphs. For example, a transition in the discussion should build on what the introduction established and what the results support. Your instructions about wording, emphasis and scope take priority. **First read** stays independent.

Choosing **Use feedback** also passes along the checks recorded for that reply, even after the discussion moves on. Quoting a reply, following up on a pending change or switching assistants on the same passage also carries the relevant checks.

</details>

### Edit LaTeX in context

Select a **¶** number to edit a paragraph, **Equation** to edit a formula or **Cells** to edit a table. The reader shows the TeX for that passage and renders it again when you save.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-desktop.png" alt="Editing a paragraph with a LaTeX cross-reference between a rendered equation and a temperature table."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/latex-phone.png" alt="The phone editor shows the same equation, editable paragraph and table with Save and Cancel controls."></a></td>
  </tr></tbody>
</table>

Swipe sideways on wide tables and equations. The reader uses [XCharter Math](web/XCharter-Math-LICENSE.txt) and keeps the original TeX when you select a formula. Small headings open with their paragraphs and disappear if left empty. Headings listed in **Contents** stay in place.

### Debate

Use `/debate` to hear independent views before the assistants critique each other’s reasoning. In this example, three measurements cannot establish a daily mean. The assistants agree on a more precise opening for the abstract.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-desktop.png" alt="Claude and GPT compare two openings for the abstract, critique them and propose a sentence together."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/debate-phone.png" alt="The same debate stacks the independent views and critiques vertically on the phone."></a></td>
  </tr></tbody>
</table>

Use `/plan` to draft a proposal. Debate reviews and summaries include the other assistant’s recent checks. Plan revisions use the review of the specific version you are updating.

### Hand off accepted edits

Open **Drafts** to review accepted changes or undo one. Choose **Copy accepted edits** and paste the instructions into your project agent’s chat to update the LaTeX files and compile the PDF.

<table>
  <thead><tr><th width="76%">Desktop</th><th width="24%">Phone</th></tr></thead>
  <tbody><tr>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-desktop.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-desktop.png" alt="The Drafts panel lists an accepted change alongside the conversation and offers Copy accepted edits."></a></td>
    <td><a href="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-phone.png"><img width="100%" src="https://raw.githubusercontent.com/CollapsarEcho/roundtable/main/screenshots/handoff-phone.png" alt="The phone Drafts sheet shows the accepted change with Undo and Copy accepted edits."></a></td>
  </tr></tbody>
</table>

## Privacy and updates

Roundtable runs locally and sends model requests to your providers. Only add projects you can share with them. Keep your login link private.

The shared list identifies actions, failures and recognizable project files and line ranges. Working draft files are marked separately. The list omits command text, search terms, URLs, external paths and tool outputs. Gemini receives only action types and status. Local step details, messages and manuscript text are separate from this list. An empty list means no supported checks were recorded.

Before updating, stop the app and back up `~/.local/share/roundtable` and `~/.local/share/roundtable-board`, or your own folder if you start with `--board`. Extract the latest ZIP into a new folder or run `git pull --ff-only` in a Git checkout. Restart with the same command. If you started an older version from its menu, its board is in the folder of that version. Keep it with `--board`.

## License

Roundtable is available under the [MIT License](LICENSE). Third-party files keep their own licenses: [KaTeX](web/katex-LICENSE.txt), [XCharter Math](web/XCharter-Math-LICENSE.txt), the [language profiles](languages/NOTICE.txt) and the [provider icons](web/providers/NOTICE.txt).
