// Herdr draws only pictures that lie in its own folder, so the ones a conversation shows are copied
// to data/quiet there, from this computer or from the agent's machine. Copies go after a week.
import { exec, appHome, home } from "herdr";
import * as fs from "fs/promises";
import { Buffer } from "buffer";
import { shell } from "./source.js";

const PLACE = "data/quiet";
const LARGEST = 5 * 1024 * 1024; // As base64 it has to fit through what Herdr hands over.

const FETCH = { sh: `f=$1; case $f in "~/"*) f="$HOME/\${f#??}";; esac; [ -n "$2" ] && cd "$2"; [ "$(wc -c < "$f")" -le "$3" ] && base64 < "$f"`,
  power: String.raw`$path = full $a[0]; if ($a[1]) { $path = [IO.Path]::Combine($a[1], $path) }
$file = Get-Item -LiteralPath $path -Force; if ($file -isnot [IO.FileInfo] -or $file.Length -gt [long]$a[2]) { exit 1 }
$f = open $file.FullName; if (!$f) { exit 1 }
$to = New-Object IO.MemoryStream; $f.CopyTo($to); say ([Convert]::ToBase64String($to.ToArray()))` };

/** @type {Map<string, "coming" | "failed" | { path: string, width: number, height: number }>} */
const known = new Map();
let ready = null;

function prepare() {
  ready ??= (async () => {
    await fs.mkdir(`${appHome()}/${PLACE}`, { recursive: true });
    await exec("find", [`${appHome()}/${PLACE}`, "-type", "f", "-mtime", "+7", "-delete"]).catch(() => {});
  })();
  return ready;
}

function mark(text) {
  let a = 5381, b = 52711;
  const step = Math.max(1, Math.floor(text.length / 20000));
  for (let at = 0; at < text.length; at += step) {
    const code = text.charCodeAt(at);
    a = (a * 33) ^ code; b = (b * 31) ^ code;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${text.length.toString(36)}`;
}

/** Width, height and kind, from the first bytes of a PNG, GIF, JPEG, WebP or SVG.
 * @returns {[number, number, string] | null} */
export function sizeOf(bytes) {
  const at = (n) => bytes[n], two = (n) => (at(n) << 8) | at(n + 1), little = (n) => at(n) | (at(n + 1) << 8);
  if (at(0) === 0x89 && at(1) === 0x50) return [two(16) * 65536 + two(18), two(20) * 65536 + two(22), "png"];
  if (at(0) === 0x47 && at(1) === 0x49) return [little(6), little(8), "gif"];
  if (at(0) === 0xff && at(1) === 0xd8) {
    for (let n = 2; n + 9 < bytes.length;) {
      if (at(n) !== 0xff) { n++; continue; }
      const kind = at(n + 1);
      if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [two(n + 7), two(n + 5), "jpg"];
      n += 2 + (kind === 0xff ? -1 : two(n + 2));
    }
    return null;
  }
  if (at(0) === 0x52 && at(8) === 0x57) {
    const kind = String.fromCharCode(at(12), at(13), at(14), at(15));
    if (kind === "VP8X") return [1 + little(24) + (at(26) << 16), 1 + little(27) + (at(29) << 16), "webp"];
    if (kind === "VP8 ") return [little(26) & 0x3fff, little(28) & 0x3fff, "webp"];
    if (kind === "VP8L") return [1 + (little(21) & 0x3fff), 1 + (((at(22) >> 6) | (at(23) << 2) | (at(24) << 10)) & 0x3fff), "webp"];
    return null;
  }
  const head = bytes.slice(0, 2000).toString("utf8");
  if (!/<svg[\s>]/i.test(head)) return null;
  const box = /viewBox\s*=\s*["'][\d.\-]+[\s,]+[\d.\-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(head);
  const side = (name) => Number(new RegExp(`<svg[^>]*\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, "i").exec(head)?.[1]);
  return [side("width") || Number(box?.[1]) || 480, side("height") || Number(box?.[2]) || 320, "svg"];
}

/** Where the picture lies in Herdr's folder, or how far that has come. Asks for it the first time.
 * One file can be shown twice and have changed in between, so each `spot` has a copy of its own.
 * @param {{ data?: string, path?: string, mark?: string }} picture */
export function look(picture, on, folder, spot, cx) {
  const path = picture.path?.startsWith("~/") && !on ? home() + picture.path.slice(1) : picture.path;
  picture.mark ??= mark(picture.data ?? `${on ?? ""}:${folder ?? ""}:${path}:${spot}`);
  const id = picture.mark, found = known.get(id);
  if (found) return found;
  known.set(id, "coming");
  cx.spawn(async (cx) => {
    try {
      await prepare();
      let data = picture.data;
      if (!data) {
        const got = await shell(FETCH, [path, folder ?? "", String(LARGEST)], on);
        if (got.code !== 0 || !got.stdout) throw new Error("unreadable");
        data = got.stdout.replace(/\s+/g, "");
      }
      const bytes = Buffer.from(data, "base64");
      const size = sizeOf(bytes);
      if (!size?.[0] || !size[1]) throw new Error("not a picture");
      const place = `${PLACE}/${id}.${size[2]}`;
      await fs.writeFile(`${appHome()}/${place}`, bytes);
      known.set(id, { path: place, width: size[0], height: size[1] });
    } catch { known.set(id, "failed"); }
    cx.notify();
  });
  return "coming";
}

/** The largest size that keeps the shape and fits. */
export function fit({ width, height }, most, tallest) {
  const scale = Math.min(1, most / width, tallest / height);
  return [Math.max(8, Math.round(width * scale)), Math.max(8, Math.round(height * scale))];
}
