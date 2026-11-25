# Upstream: a webview element for herdr-app mods

For the person to post as a GitHub Discussion on herdrdev/herdr (feature requests go there; herdr takes no PRs from
people outside `.github/APPROVED_CONTRIBUTORS`). Paste the text below the line. The two reproduced bugs go out as
issues instead, in herdr's bug template: docs/brief-herdr-issues.md. Link them in the Discussion once filed.

---

**Title:** Mods: a native webview element

I built a browser pane as a herdr-app mod: [herdr-browser](https://github.com/noxire-dev/herdr-browser). It runs a
headless Edge/Chrome and draws its CDP screencast frames with `image()`, sending clicks, wheel and keys back over CDP.
Each pane is one browser window with a tab strip, and agents drive it through a small MCP server that comes with it
(`read_page`, `click`, `type`, tabs). It works, but the drawing is a workaround, and a native element would be better.

**Ask: a `webview(url)` element for mods.** GPUI can host one: [gpui-wry](https://docs.rs/gpui-wry) and
[gpui-component's WebView](https://longbridge.github.io/gpui-component/docs/components/webview) put a Wry child window
over an element's bounds (WebView2 on Windows, WKWebView on macOS). A minimal surface would be `webview(url)` with
`.on_navigate(url => …)`, plus `back()` / `forward()` / `reload()` / `load(url)` on a handle, and a
`remote_debugging_port` option so agents can drive it. The known catch is that a child window always draws above GPUI
content, so overlays and popups over a webview pane would be hidden; a webview that hides while an overlay is open
would cover that.

What the workaround costs today: every frame is a ~150 KB file write and a new image, about 4 frames a second at most,
no IME, no file pickers or downloads, and the display scale has to be guessed because mods can't read it.

A smaller step that would also help: an `image()` that takes bytes (`Uint8Array`) instead of a path. Today a changed
image file is picked up only under `mods/`, and not in a dot-folder there, so a mod that shows generated images has to
write them into `mods/`.

Two bugs I hit on the way are filed as issues: <links>.
