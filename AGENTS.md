# Roundtable

## Fast path for visual changes

Use this by default for localized icon, color, spacing and label changes that leave behavior intact.

- Check the affected component with mock data. Prefer an existing state in `tests/preview/states.py`. For example, `roundtable preview capture --only R37 --view phone` shows the model picker in both themes. Verify the affected action and any relevant size or theme. Skip the full browser matrix, unrelated manuscript tests and real model calls.
- If the change affects interactions, shared layout, model routing, data, permissions or the server, use tests covering that behavior. Expand the checks if the focused check exposes a wider problem.

## Local rollout and publication

- Test and commit finished changes locally. By default, deploy application changes to the maintainer's running Roundtable service. Documentation and other changes that leave the running application unchanged need no restart.
- The server loads web assets at startup. Check for unfinished work from other agents and active Roundtable turns. When the service is idle, restart it once with the existing launch arguments and verify the changed resource or behavior on the running service. An unchanged build needs no repeat of the full test suite.
- Skip local share ZIPs and release archives. Push to GitHub or publish a GitHub release only when explicitly requested.

## Repository

This folder is a working copy of https://github.com/CollapsarEcho/roundtable.

- Everything in the repository is public and in English. `.gitignore` lists what belongs to it and leaves out all other files, so check `git status` after adding one.
- Never commit discussions, manuscripts, access codes, addresses or other personal details.
- The maintainer's computer also has files that are not in the repository: a guide in Chinese, `service.sh` for the background service, the phone and VPN tools, and the preview tool in `tests/preview`. Where they are missing, use the browser tests instead.
- `python3 -B -m unittest tests.test_roundtable` checks the application. `python3 -B -m tests.browser_test all` runs every page in every window size and needs Firefox. Name parts and windows to run only some.
