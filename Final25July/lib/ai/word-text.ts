import mammoth from "mammoth";

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

function decode(text: string): string {
  return text
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}

function plain(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
}

/** One table's HTML as rows of " | " separated cells. Merged cells keep their column count. */
function tableToRows(tableHtml: string): string {
  const rows: string[] = [];
  for (const row of tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells: string[] = [];
    for (const m of row.matchAll(/<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
      const span = Number(/colspan="(\d+)"/i.exec(m[1])?.[1] ?? 1);
      // Paragraphs inside a cell are joined on one line, so the row stays one line.
      cells.push(plain(m[2].replace(/<\/(p|li|h\d)>/gi, " ")).replace(/\s+/g, " ").trim());
      for (let i = 1; i < span; i++) cells.push("");
    }
    if (cells.length) rows.push(cells.join(" | "));
  }
  return rows.join("\n");
}

/**
 * Reads a .docx as text like mammoth's plain-text mode does, but writes each
 * table row on one line with " | " between its cells, so that tables survive
 * and come back as tables in the translation.
 */
export async function wordToTextWithTables(buffer: Buffer): Promise<string> {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const withTables = html.replace(
    /<table[\s\S]*?<\/table>/gi,
    (table) => `\n\n${tableToRows(table)}\n\n`
  );
  const text = plain(
    withTables.replace(/<\/(p|h\d|li)>/gi, "\n\n").replace(/<\/(ul|ol)>/gi, "\n\n")
  );
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
