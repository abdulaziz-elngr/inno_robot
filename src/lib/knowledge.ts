import { dbConfigured, readKnowledge } from "@/lib/store";

export type KbImage = { id: string; name: string; caption: string; keywords: string[] };
type KbDoc = { name: string; chunks: string[] };
type Kb = { instructions: string; docs: KbDoc[]; images: KbImage[] };

export const imageUrl = (id: string) => `/api/kb/image/${id}`;

/** Everything fits in the prompt below this size, so nothing needs to be searched. */
const INCLUDE_ALL_BELOW = 24_000;
const TOP_CHUNKS = 6;
const MAX_CONTEXT_CHARS = 8_000;
const MAX_IMAGES_IN_PROMPT = 30;

const STOP = new Set(
  "ايه اي ازاي هو هي في من علي الي اللي عن ده دي دا مين فين كام انت انا لو يا ممكن عايز عاوز قولي قولىلي احكيلي حاجه لي ليا ليه امتي وريني اعرض صوره صور the a an of is are what where who how".split(" "),
);

/** Arabic-friendly normalisation: drops diacritics, unifies alef / ya / ta-marbuta. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ");
}

function tokens(s: string): string[] {
  return norm(s)
    .split(/\s+/)
    .map((t) => t.replace(/^(وال|بال|فال|كال|لل|ال)/, ""))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

type Indexed = { text: string; norm: string; tf: Map<string, number>; label: string };

function index(items: { text: string; label: string }[]): { items: Indexed[]; idf: Map<string, number> } {
  const df = new Map<string, number>();
  const out = items.map(({ text, label }) => {
    const tf = new Map<string, number>();
    for (const t of tokens(text)) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { text, label, norm: norm(text), tf };
  });
  const idf = new Map<string, number>();
  for (const [t, n] of df) idf.set(t, Math.log(1 + out.length / n));
  return { items: out, idf };
}

function score(query: string[], item: Indexed, idf: Map<string, number>): number {
  let s = 0;
  for (const q of new Set(query)) {
    const w = idf.get(q) ?? 1;
    const tf = item.tf.get(q);
    if (tf) s += (1 + Math.log(tf)) * w;
    else if (q.length >= 4 && item.norm.includes(q)) s += 0.5 * w;
  }
  return s;
}

type Prepared = {
  kb: Kb;
  chunkIndex: ReturnType<typeof index>;
  imageIndex: ReturnType<typeof index>;
  totalChars: number;
};

const EMPTY: Kb = { instructions: "", docs: [], images: [] };

function prepare(kb: Kb): Prepared {
  return {
    kb,
    chunkIndex: index(kb.docs.flatMap((d) => d.chunks.map((c) => ({ text: c, label: d.name })))),
    imageIndex: index(kb.images.map((i) => ({ text: `${i.name} ${i.caption} ${i.keywords.join(" ")}`, label: i.id }))),
    totalChars: kb.docs.reduce((n, d) => n + d.chunks.reduce((m, c) => m + c.length, 0), 0),
  };
}

/** The dashboard writes to the database; instances re-read it at most every few seconds. */
const TTL_MS = 8_000;
let cache: { at: number; value: Prepared } | null = null;

export async function loadKnowledge(): Promise<Prepared> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  if (!dbConfigured()) return (cache = { at: Date.now(), value: prepare(EMPTY) }).value;
  try {
    const value = prepare(await readKnowledge());
    cache = { at: Date.now(), value };
    return value;
  } catch (e) {
    console.error("knowledge load failed", e);
    return cache?.value ?? prepare(EMPTY); // keep serving the last good copy
  }
}

export function dropKnowledgeCache() {
  cache = null;
}

/** Builds the knowledge block for the system prompt, based on what the user just asked. */
export function buildKnowledgePrompt(p: Prepared, userMessages: string[]): { prompt: string; hasImages: boolean } {
  const { kb, chunkIndex, imageIndex, totalChars } = p;
  // The last question counts most; the one before it helps with follow-ups ("وإيه مواعيده؟").
  const last = tokens(userMessages[userMessages.length - 1] ?? "");
  const query = [...last, ...last, ...tokens(userMessages[userMessages.length - 2] ?? "")];

  let context = "";
  if (chunkIndex.items.length > 0) {
    let picked: Indexed[];
    if (totalChars <= INCLUDE_ALL_BELOW) picked = chunkIndex.items;
    else {
      picked = chunkIndex.items
        .map((it) => ({ it, s: score(query, it, chunkIndex.idf) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, TOP_CHUNKS)
        .map((x) => x.it);
    }
    let used = 0;
    const parts: string[] = [];
    for (const it of picked) {
      if (used + it.text.length > MAX_CONTEXT_CHARS && parts.length > 0) break;
      parts.push(`[من: ${it.label}]\n${it.text}`);
      used += it.text.length;
    }
    context = parts.join("\n\n---\n\n");
  }

  let imgs = kb.images;
  if (imgs.length > MAX_IMAGES_IN_PROMPT) {
    imgs = imageIndex.items
      .map((it, i) => ({ img: kb.images[i]!, s: score(query, it, imageIndex.idf) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, MAX_IMAGES_IN_PROMPT)
      .map((x) => x.img);
  }

  let prompt = "";
  if (context) {
    prompt += `\n\nمعلومات مرجعية (من الملفات اللي اتحطت لإنّو). اعتمد عليها في الإجابة. لو السؤال عن الجامعة أو الكلية أو حاجة المفروض تكون هنا وملقتهاش، قول إنك مش متأكد وماتألفش معلومة:\n\n${context}`;
  } else if (kb.docs.length > 0) {
    prompt += `\n\nعندك ملفات معلومات بس مفيش جزء منها مرتبط بالسؤال ده. لو السؤال عن الجامعة أو الكلية قول إنك مش متأكد وماتألفش.`;
  }
  if (imgs.length > 0) {
    prompt += `\n\nصور تقدر تعرضها جنب وشك (id | الوصف):\n${imgs.map((i) => `${i.id} | ${i.caption} (${i.name})`).join("\n")}\n\nلو المستخدم سأل عن حاجة ليها صورة في القايمة دي (مبنى، كلية، مكان…) أو طلب يشوف صورة، اكتب في آخر ردك وسم [[img:ID]] بالـ id بالظبط، ولحد 3 صور. الوسم مش بيتنطق، فماتذكرهوش في كلامك. ماتستخدمش وسم لو مفيش صورة مناسبة فعلاً، وماتألفش ids.`;
  }
  return { prompt, hasImages: imgs.length > 0 };
}
