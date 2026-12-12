import { strFromU8, unzipSync } from "fflate";

/** Browser-side readers for Office files, so big decks never have to travel to the server whole. */

const IMG_EXT = /\.(jpe?g|png|webp)$/i;
const MIN_IMAGE_BYTES = 20 * 1024; // skips icons, bullets and logos

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

/** Text of each paragraph (<a:p> / <w:p>), made of its text runs (<a:t> / <w:t>). */
function paragraphs(xml: string, para: string, run: string): string[] {
  const out: string[] = [];
  const paraRe = new RegExp(`<${para}[ >][\\s\\S]*?</${para}>`, "g");
  const runRe = new RegExp(`<${run}(?: [^>]*)?>([\\s\\S]*?)</${run}>`, "g");
  for (const p of xml.match(paraRe) ?? []) {
    const text = [...p.matchAll(runRe)].map((m) => decodeXml(m[1] ?? "")).join("");
    if (text.trim()) out.push(text.trim());
  }
  return out;
}

const slideNumber = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);

export async function readPptx(file: File): Promise<{ text: string; images: { blob: Blob; label: string }[] }> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const slides = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => slideNumber(a) - slideNumber(b));

  const parts: string[] = [];
  for (const name of slides) {
    const n = slideNumber(name);
    const body = paragraphs(strFromU8(files[name]!), "a:p", "a:t").join("\n");
    const notesFile = files[`ppt/notesSlides/notesSlide${n}.xml`];
    const notes = notesFile ? paragraphs(strFromU8(notesFile), "a:p", "a:t").join("\n") : "";
    if (body || notes) parts.push(`شريحة ${n}:\n${body}${notes ? `\nملاحظات: ${notes}` : ""}`);
  }

  const images = Object.entries(files)
    .filter(([n, data]) => n.startsWith("ppt/media/") && IMG_EXT.test(n) && data.length >= MIN_IMAGE_BYTES)
    .map(([n, data], i) => {
      const ext = n.split(".").pop()!.toLowerCase();
      const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      return { blob: new Blob([new Uint8Array(data)], { type }), label: `صورة ${i + 1}` };
    });

  return { text: parts.join("\n\n"), images };
}

export async function readDocx(file: File): Promise<string> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const doc = files["word/document.xml"];
  return doc ? paragraphs(strFromU8(doc), "w:p", "w:t").join("\n\n") : "";
}

/** Shrinks a picture to at most `max` px on its long side and re-encodes it as JPEG (keeps uploads small and fast). */
export async function compressImage(blob: Blob, max = 1600, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.fillStyle = "#fff"; // transparent PNGs would turn black as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("compress failed"))), "image/jpeg", quality));
}
