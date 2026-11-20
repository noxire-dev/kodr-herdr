# kodr-herdr (spike)

Structured Claude chat inside herdr, without the T3 Code fork.

- `sidecar/kodr-agent.mjs`: one headless Claude session (Agent SDK). Writes `~/.kodr-herdr/t/<terminal>/view.json`, reads `inbox/*.json` (`say`, `answer`, `interrupt`) or typed lines, reports state over OSC 7501.
- `mod/kodr-chat`: herdr mod that renders that view beside the focused kodr terminal, with a composer and Allow/Deny.

Run: `cd sidecar && npm i`, copy `mod/kodr-chat` to `~/.config/herdr-app/mods/`, then in herdr:
`herdr-app do tab.new '{"name":"claude","argv":["node","<this repo>/sidecar/kodr-agent.mjs","--cwd","<project>"]}'`
and `herdr-app do pane.split '{"direction":"right","mod":"kodr-chat"}'`.
