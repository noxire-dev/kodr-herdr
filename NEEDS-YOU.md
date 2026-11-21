# Needs you

- Click Start once on a card in a repo with a setup command (gear → Setup command, e.g. `node -e "console.log(1)"`) and check its
  Claude opens after "Setup done". The agent can't click, so this ran only in pieces: setup in a new worktree, the card's
  states, and launching.
- In Mission (Ctrl+Shift+G), click once each: `+` and add a todo; open a todo and Start a Claude on it (it should open a
  tab and mark the todo Ongoing with that agent); Delete (asks first); Reply on a question; Take down on a note.
  None of these clicks could be made by the agent; the paths behind them ran from the command line.
- Press Ctrl+F in a chat once. The agent can't send keys to the window, so the find bar was only opened by command.
- issues-scratch has test issues #44, #45, #47 and merged PRs #46, #48 from these runs. Delete them if they're noise.

## Published (2026-11-21)
https://github.com/noxire-dev/kodr-herdr is public. It holds one commit built by `bin/publish.mjs`: HEAD's files without
the working notes, authored with your GitHub noreply address, so neither the local history nor your Gmail is on it.
Still yours:
- The LICENSE is MIT in your name. Change it if you want something else, then run `node bin/publish.mjs "license" --push`.
- Try it once on a Mac if you can.
