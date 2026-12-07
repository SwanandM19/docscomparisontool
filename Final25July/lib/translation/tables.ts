/**
 * Turns the plain text of a transcription or translation into blocks: ordinary
 * lines, and tables. The text keeps table rows as lines with cells separated by
 * " | "; this reads them back as rows and cells so they can be drawn as tables.
 * Safe to import from both the server (PDF) and the browser (screen).
 */

export type TextBlock =
  | { type: "text"; text: string }
  | { type: "table"; rows: string[][]; columns: number; header: boolean };

const cellsOf = (line: string): string[] => line.split("|").map((cell) => cell.trim());
const isRow = (line: string) => line.includes("|");

/** A heading row has words in every cell it fills and no number-only cell. */
function looksLikeHeader(row: string[]): boolean {
  const filled = row.filter(Boolean);
  return filled.length >= 2 && filled.every((cell) => /\p{L}/u.test(cell));
}

/**
 * Lines with "|" form a table. One blank line (a page break) inside a run of
 * rows doesn't end the table. A single line with one "|" stays ordinary text,
 * since it's more likely prose than a table.
 */
export function parseBlocks(text: string): TextBlock[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: TextBlock[] = [];
  let plain: string[] = [];

  const flushText = () => {
    if (!plain.length) return;
    const joined = plain.join("\n").replace(/^\n+|\n+$/g, "");
    if (joined) blocks.push({ type: "text", text: joined });
    plain = [];
  };

  for (let i = 0; i < lines.length; ) {
    if (!isRow(lines[i])) {
      plain.push(lines[i++]);
      continue;
    }

    const rows: string[][] = [];
    let end = i;
    for (let j = i; j < lines.length; j++) {
      if (isRow(lines[j])) {
        rows.push(cellsOf(lines[j]));
        end = j + 1;
      } else if (!lines[j].trim() && j + 1 < lines.length && isRow(lines[j + 1])) {
        continue;
      } else {
        break;
      }
    }

    const lone = rows.length === 1 && lines[i].split("|").length <= 2;
    if (lone) {
      plain.push(lines[i]);
    } else {
      flushText();
      const columns = Math.max(...rows.map((row) => row.length));
      blocks.push({
        type: "table",
        rows: rows.map((row) => [...row, ...Array(columns - row.length).fill("")]),
        columns,
        header: looksLikeHeader(rows[0]),
      });
    }
    i = end;
  }
  flushText();
  return blocks;
}

/**
 * Relative widths for a table's columns, from the longest text in each, so a
 * narrow code column isn't given as much room as a wide remarks column.
 */
export function columnWidths(rows: string[][], columns: number): number[] {
  const weights = Array.from({ length: columns }, (_, c) => {
    const longest = Math.max(...rows.map((row) => (row[c] ?? "").length), 0);
    return Math.min(Math.max(longest, 4), 40) + 3;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (w / total) * 100);
}
