# Roundtable

## Fast path for visual changes

Use this by default for localized icon, color, spacing and label changes that leave behavior intact.

- Check the affected component with mock data. Prefer an existing state in `tests/preview/states.py`. For example, `roundtable preview capture --only R37 --view phone` shows the model picker in both themes. Verify the affected action and any relevant size or theme. Skip the full browser matrix, unrelated manuscript tests and real model calls.
- If the change affects interactions, shared layout, model routing, data, permissions or the server, use tests covering that behavior. Expand the checks if the focused check exposes a wider problem.
- For a requested local rollout, check for unfinished work from other agents and active Roundtable turns before restarting. The server loads web assets at startup. Preserve its launch arguments, restart once when idle, and verify the updated resource on the running service. No full retest for an unchanged build.
- Keep the local share ZIP current with `python3 -B share/package.py` for releases. Publish to GitHub when requested.

## Repository

This folder is a working copy of https://github.com/CollapsarEcho/roundtable. Commit finished changes, and push only when asked.

- Everything in the repository is public and in English. `.gitignore` lists what belongs to it and leaves out all other files, so check `git status` after adding one.
- Never commit discussions, manuscripts, access codes, addresses or other personal details.
- The maintainer's computer also has files that are not in the repository: a guide in Chinese, `service.sh` for the background service, the phone and VPN tools, and the preview tool in `tests/preview`. Where they are missing, use the browser tests instead.
- `python3 -B -m unittest tests.test_roundtable tests.test_package` takes seconds. `python3 -B -m tests.browser_test all` runs every page in every window size and needs Firefox. Name parts and windows to run only some.
