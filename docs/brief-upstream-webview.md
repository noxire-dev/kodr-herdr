# Upstream: a webview element for herdr-app mods

For the person to post. herdr's CONTRIBUTING says feature work needs a maintainer's go-ahead on an issue first, and that
agents must not open issues, so this starts as a GitHub Discussion on ogulcancelik/herdr. Paste the text below the line.
It names the two bugs separately, since those are small fixes they may take as-is.

---

**Title:** Mods: a native webview element (and two small mod-runtime bugs found on the way)

I built a browser pane as a herdr-app mod: [kodr-herdr/mod/kodr-browser](https://github.com/noxire-dev/kodr-herdr/tree/main/mod/kodr-browser).
It runs a headless Edge/Chrome and draws its CDP screencast frames with `image()`, sending clicks, wheel and keys back over CDP.
Agents attach to the same Chromium (Playwright `connectOverCDP`), so you watch them drive the page beside their terminal.
It works, but it's a workaround, and a native element would be better.

**Ask: a `webview(url)` element for mods.** GPUI can host one: [gpui-wry](https://docs.rs/gpui-wry) and
[gpui-component's WebView](https://longbridge.github.io/gpui-component/docs/components/webview) put a Wry child window
over an element's bounds (WebView2 on Windows, WKWebView on macOS). A minimal surface would be:
`webview(url)` with `.on_navigate(url => …)`, plus `back()` / `forward()` / `reload()` / `load(url)` on a handle, and a
`remote_debugging_port` option so agents can drive it. The known catch is that a child window always draws above GPUI
content, so overlays and popups over a webview pane would be hidden. A webview that hides while an overlay is open
would cover that.

What the workaround costs today: every frame is a ~300 KB file write and an image reload, there's no IME, no file
pickers or downloads, and the display scale has to be guessed because mods can't read it.

**Bug 1: `fs.writeFile(path, Uint8Array)` writes an empty file.** herdr-app 0.1.17, Windows 11. `gpui-kit.d.ts` types
`contents` as `string | Uint8Array`. A string writes correctly, but a `Uint8Array` or a `Buffer` leaves a 0-byte file and
doesn't throw. Repro, in a mod's `init`:

```js
import * as fs from "fs/promises";
await fs.writeFile(`${appHome()}/t-str.bin`, "hello");                    // 5 bytes
await fs.writeFile(`${appHome()}/t-u8.bin`, new Uint8Array([1, 2, 3, 4])); // 0 bytes, no error
```

**Bug 2 (or a doc gap): changed images refresh only in some folders.** `image(path)` picks up a rewritten file only
under `mods/`, and not in a dot-folder there (`mods/.frames/`). A file outside `mods/` keeps its first version forever.
A write inside a mod's own folder reloads that mod, which the guide does say. Either refreshing every `image()` path on
change, or an `image_bytes(Uint8Array)` element, would remove the need for the file round-trip entirely.

Happy to help with any of these if they're wanted.

---

Status on our side: the mod works today without any of this. When herdr ships a webview element, `mod/kodr-browser`
swaps its frame loop for it and keeps the toolbar, Preview and link-handler wiring.
