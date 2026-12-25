const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decode(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

export function parsePage(html: string, base: string) {
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim() || base;
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|noscript|iframe|object|embed|template|svg)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|iframe|object|embed|base)\b[^>]*>/gi, "")
    .replace(/<meta[^>]+http-equiv[^>]*>/gi, "");
  const main = /<(article|main)\b[\s\S]*<\/\1>/i.exec(clean)?.[0];
  const body = main && main.length > 600 ? main : clean;
  const text = decode(
    body
      .replace(/<(style|nav|footer|header|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|pre|blockquote)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\r]+/g, " ")
    .replace(/\n\s*\n\s*/g, "\n")
    .trim()
    .slice(0, 60000);
  const links: { text: string; url: string }[] = [];
  for (const m of clean.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    try {
      const u = new URL(decode(m[1]), base);
      if (label && /^https?:$/.test(u.protocol)) links.push({ text: label.slice(0, 100), url: u.href });
    } catch {
      /* ignore bad links */
    }
    if (links.length >= 80) break;
  }
  return { title, text, links, html: clean.slice(0, 800_000) };
}
