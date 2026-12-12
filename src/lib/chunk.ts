/** Splits text into ~`size`-character pieces on paragraph boundaries, so retrieval returns focused passages. */
export function chunkText(text: string, size = 1000): string[] {
  const paras = text.replace(/\r/g, "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) chunks.push(cur.trim());
    cur = "";
  };
  for (const p of paras) {
    if (p.length > size) {
      push();
      for (let i = 0; i < p.length; i += size) chunks.push(p.slice(i, i + size).trim());
    } else if (cur.length + p.length + 2 > size) {
      push();
      cur = p;
    } else {
      cur += (cur ? "\n\n" : "") + p;
    }
  }
  push();
  return chunks;
}
