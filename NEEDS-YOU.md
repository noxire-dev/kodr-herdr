# Needs you

- Click Start once on a card in a repo with a setup command (gear → Setup command, e.g. `node -e "console.log(1)"`) and check its
  Claude opens after "Setup done". The agent can't click, so this ran only in pieces: setup in a new worktree, the card's
  states, and launching.
- In Mission (Ctrl+Shift+G), click once each: `+` and add a todo; open a todo and Start a Claude on it (it should open a
  tab and mark the todo Ongoing with that agent); Delete (asks first); Reply on a question; Take down on a note.
  None of these clicks could be made by the agent; the paths behind them ran from the command line.
- Press Ctrl+F in a chat once. The agent can't send keys to the window, so the find bar was only opened by command.
- issues-scratch has test issues #44, #45, #47 and merged PRs #46, #48 from these runs. Delete them if they're noise.

## Before publishing (the publish pass is done up to here)
- Create the GitHub repo. The README's clone line assumes `noxire-dev/kodr-herdr`; change it if you name it otherwise.
- Pick what history goes public. Pushing this repo as it is publishes every commit, including the working notes
  (HANDOFF.md, NEEDS-YOU.md, docs/brief-*) and the email on your commits. Your options:
  - push as is;
  - start the public repo from one squashed commit;
  - drop the notes first.
- The LICENSE is MIT with your name as a placeholder. Change it if you want something else.
- Try it once on a Mac if you can. Everything except notifications is meant to work there, but nothing has run on macOS.
