# herdr bug issues, ready to file

Both reproduced on herdr-app 0.1.18, Windows 11, with the minimal mods below (no Kodr involved), on 2026-11-25.
herdr only takes issues in its bug template, with no root cause or fix, and no PRs from people outside
`.github/APPROVED_CONTRIBUTORS` (noxire-dev isn't on it). File each at github.com/herdrdev/herdr/issues/new?template=bug.yml.
Fill in the update channel (stable or preview); it isn't in the config files.

The webview ask and the image-refresh-folders question stay in the Discussion (docs/brief-upstream-webview.md).

---

## Issue 1

**Title:** Mod `fs.writeFile` with a `Uint8Array` writes an empty file

**Current behavior**
In a herdr-app mod, `fs.writeFile(path, new Uint8Array([1, 2, 3, 4]))` from `fs/promises` creates a 0-byte file and
doesn't throw. Writing a string to another path in the same mod gives the right bytes.

**Expected behavior**
A 4-byte file, or an error if binary contents aren't supported. `gpui-kit.d.ts` types `contents` as
`string | Uint8Array`.

**Reproduction**
1. Make a mod folder `~/.config/herdr-app/mods/repro-write` with `mod.json` = `{ "place": "none", "title": "repro" }` and
   this `main.js`:
   ```js
   import { View, div } from "gpui-kit";
   import { appHome } from "herdr";
   import * as fs from "fs/promises";
   export default class Repro extends View {
     init(_p, cx) {
       cx.spawn(async () => {
         await fs.writeFile(`${appHome()}/t-str.bin`, "hello");
         await fs.writeFile(`${appHome()}/t-u8.bin`, new Uint8Array([1, 2, 3, 4]));
       });
     }
     render() { return div(); }
   }
   ```
2. `herdr-app do tab.new '{"name":"repro","mod":"repro-write"}'`
3. `t-str.bin` in `~/.config/herdr-app` is 5 bytes; `t-u8.bin` is 0 bytes.

**Impact**
A mod can't write binary files such as images. My browser-pane mod has to wrap every JPEG frame in an SVG as base64 text.

**Environment**
- Herdr version: herdr-app 0.1.18
- Update channel: <fill in>
- Operating system: Windows 11 Home (build 26200)
- Terminal: herdr-app (desktop)

---

## Issue 2

**Title:** A mod's `image()` that is on screen goes blank while new large images keep loading

**Current behavior**
A mod draws a full-size SVG that never changes, and every 250 ms stacks a newly written, full-size, mostly transparent
SVG over it. The unchanging image disappears for moments: it was missing in 6 of 40 window captures taken 250 ms apart
(PrintWindow of the herdr window). A small image elsewhere on screen stays visible.

**Expected behavior**
An image that is drawn every frame stays visible.

**Reproduction**
1. Mod folder `~/.config/herdr-app/mods/repro-evict`, `mod.json` = `{ "place": "none", "title": "repro-evict" }`, and:
   ```js
   import { View, div, image } from "gpui-kit";
   import { appHome } from "herdr";
   import * as fs from "fs/promises";
   const W = 1460, H = 1300, DIR = "mods/repro-evict-img";
   export default class Repro extends View {
     init(_p, cx) {
       this.n = 0; this.top = null;
       cx.spawn(async (cx) => {
         await fs.mkdir(`${appHome()}/${DIR}`, { recursive: true });
         await fs.writeFile(`${appHome()}/${DIR}/base.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#d22"/></svg>`);
         this.ready = true; cx.notify();
         for (;;) {
           const n = this.n++;
           await fs.writeFile(`${appHome()}/${DIR}/f${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${n % 50}" width="40" height="40" fill="#22d"/></svg>`);
           this.top = `${DIR}/f${n}.svg`; cx.notify();
           await cx.sleep(250);
         }
       });
     }
     render() {
       if (!this.ready) return div();
       return div().relative().w(W / 1.29).h(H / 1.29)
         .child(image(`${DIR}/base.svg`).absolute().inset_0().size_full())
         .when(Boolean(this.top), (el) => el.child(image(this.top).absolute().inset_0().size_full()));
     }
   }
   ```
2. `herdr-app do tab.new '{"name":"repro-evict","mod":"repro-evict"}'` and watch the red area: it blinks to the pane
   background now and then.

**Impact**
My browser-pane mod (screencast frames as images) blinks blank on pages that animate. Declaring the frames at half size
and sending fewer of them makes it rarer but doesn't stop it.

**Environment**
- Herdr version: herdr-app 0.1.18
- Update channel: <fill in>
- Operating system: Windows 11 Home (build 26200)
- Terminal: herdr-app (desktop)
