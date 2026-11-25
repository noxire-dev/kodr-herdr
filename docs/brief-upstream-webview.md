# Upstream: a webview element for herdr-app mods

For the person to post. herdr's CONTRIBUTING says feature work needs a maintainer's go-ahead on an issue first, and that
agents must not open issues, so this starts as a GitHub Discussion on ogulcancelik/herdr. Paste the text below the line.
It names the two bugs separately, since those are small fixes they may take as-is.

---

**Title:** Mods: a native webview element (and two small mod-runtime bugs found on the way)

I built a browser pane as a herdr-app mod: [kodr-herdr/mod/kodr-browser](https://github.com/noxire-dev/kodr-herdr/tree/main/mod/kodr-browser).
It runs a headless Edge/Chrome and draws its CDP screencast frames with `image()`, sending clicks, wheel and keys back over CDP.
Each pane is one Chromium window with a tab strip. Agents drive it through a small MCP server that ships with the mod
([feed/kodr-browser-tools.mjs](https://github.com/noxire-dev/kodr-herdr/blob/main/feed/kodr-browser-tools.mjs), Node only,
no dependencies): `read_page` returns page text plus numbered elements (about a third of Playwright MCP's snapshot tokens),
then `click`, `type`, `scroll`, `navigate`, tab tools and `screenshot`. An agent's first call opens a pane beside it, and you
watch every tab it opens. Playwright `connectOverCDP` works on the same port too.
It works, but the drawing is a workaround, and a native element would be better. If herdr wants the agent side built
in (say `herdr-app browser mcp`), the tools file is MIT and I'm happy to port it.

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

**Bug 3: an image on screen gets evicted.** When a mod shows a stream of new large images (each frame a new file,
about 1460×1300), images that are still being drawn every frame go blank for a second at a time, while a small static
`image()` beside them stays. It looks like decoded images are evicted oldest-first over a memory budget, regardless of
whether they're drawn. Declaring the SVG at half its size (it still rasterizes sharp) and capping the rate at 4 frames a
second takes the blank share from ~35% of samples to ~5%. Never evicting an image drawn in the last frame would fix it.

Happy to help with any of these if they're wanted.

---

Status on our side: the mod works today without any of this. When herdr ships a webview element, `mod/kodr-browser`
swaps its frame loop for it and keeps the toolbar, Preview and link-handler wiring.
