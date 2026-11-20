# kodr-herdr

Kodr on herdr: Claude Code's own terminal, with a structured chat beside it, a checkpoint per
turn, checks Kodr runs (not the agent), and a review queue.

- `hooks/kodr-hook.mjs`: Claude Code hooks, loaded only via `claude --settings ~/.kodr-herdr/claude-settings.json`.
  SessionStart maps the herdr terminal to its session; PermissionRequest puts the ask on the chat card
  (the terminal prompt still works); Stop checkpoints to `refs/kodr/checkpoints/<session>/<n>` and runs
  `.kodr/checks.json` from the session's base commit in a temp worktree (`hooks/kodr-verify.mjs`).
- `feed/kodr-feed.mjs`: the transcript's tail as chat rows, for the mod.
- `mod/kodr-chat`: the chat pane. `mod/kodr-review`: the review queue (sets herdr's agent order).
- `herdr/themes/kodr-zed.json`, `herdr/layout-kodr.json`: the Zed-style look.

Install: `node bin/install.mjs`, then start a session:
`herdr-app do tab.new '{"name":"claude","argv":["claude","--settings","~/.kodr-herdr/claude-settings.json","--allow-dangerously-skip-permissions"]}'`
and open the review with `herdr-app do tab.new '{"name":"Review","mod":"kodr-review"}'`.

Bypass is in the mode menu only because of --allow-dangerously-skip-permissions; it is never the default.

Self-checks: `node lib/checkpoint.mjs`, `node lib/verify.mjs`.
