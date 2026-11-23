// The chat's text size and font, from the Ctrl+Shift+M menu (shared, so every chat follows): sizes scale every
// text_size in the chat's views; the font replaces herdr's UI font for prose (code keeps the terminal's).
import { shared, settings } from "herdr";

export const SIZES = [["s", "Small", 0.9], ["m", "Medium", 1], ["l", "Large", 1.12]];
export const FONTS = [["default", "Default"], ["system", "System"], ["mono", "Mono"]];
export const zoom = () => SIZES.find(([k]) => k === shared("kodr.chat.size"))?.[2] ?? 1;
export const ts = (n) => Math.round(n * zoom() * 2) / 2;
export function chatFont() {
  const f = shared("kodr.chat.font");
  return f === "system" ? ".SystemUIFont" : f === "mono" ? settings().font_family ?? "monospace" : null;
}
