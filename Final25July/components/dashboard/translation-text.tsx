import React from "react";
import { cn } from "@/lib/utils";
import { columnWidths, parseBlocks } from "@/lib/translation/tables";

/**
 * Shows transcribed or translated text, keeping line breaks and drawing table
 * rows as tables. The text itself is unchanged; Copy and .txt still use it as is.
 */
export function TranslationText({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  return (
    <div className={cn("text-xs leading-relaxed font-sans break-words space-y-3", className)}>
      {blocks.map((block, b) =>
        block.type === "table" ? (
          <div key={b} className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse">
              <colgroup>
                {columnWidths(block.rows, block.columns).map((width, c) => (
                  <col key={c} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
              <tbody>
                {block.rows.map((row, r) => {
                  const header = block.header && r === 0;
                  return (
                    <tr key={r} className={header ? "bg-secondary/60 font-semibold" : undefined}>
                      {row.map((cell, c) => (
                        <td key={c} className="border border-border px-2 py-1 align-top whitespace-pre-wrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <pre key={b} className="whitespace-pre-wrap font-sans">
            {block.text}
          </pre>
        )
      )}
    </div>
  );
}
