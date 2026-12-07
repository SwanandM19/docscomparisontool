import React from "react";
import { renderToBuffer, Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { PDF_FONT_FAMILY, pdfFontFamilyForLanguage, registerLatinFont } from "@/lib/pdf/fonts";
import { columnWidths, parseBlocks } from "@/lib/translation/tables";
import {
  directionSource,
  directionTarget,
  type TranslationDirection,
  type TranslationLanguage,
} from "@/types/translation";

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: PDF_FONT_FAMILY, color: "#1e1b2e", lineHeight: 1.5 },
  title: { fontSize: 18, fontWeight: 700, lineHeight: 1.4, marginBottom: 4 },
  subtitle: { fontSize: 9, color: "#64748b", marginBottom: 2 },
  rule: { borderBottomWidth: 1.5, borderBottomColor: "#1e1b2e", marginVertical: 14 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: 700,
    marginTop: 16,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    color: "#4c1d95",
  },
  para: { fontSize: 10, marginBottom: 4 },
  spacer: { height: 6 },
  table: { marginVertical: 6, borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: "#475569" },
  row: { flexDirection: "row" },
  cell: {
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderRightWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: "#475569",
    minHeight: 16,
  },
  headerCell: { backgroundColor: "#eef2f7" },
  cellText: { fontSize: 9, lineHeight: 1.35 },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    fontSize: 8,
    color: "#94a3b8",
    textAlign: "center",
  },
});

export interface TranslationPdfInput {
  fileName: string;
  directionLabel: string;
  sourceLabel: string;
  targetLabel: string;
  sourceText: string;
  translatedText: string;
  confidence: number;
  direction: TranslationDirection;
  /** Model used and warnings, so a shared copy doesn't lose them. */
  notes?: string[];
}

/** Draws a document's text, keeping line breaks and drawing table rows as real tables. */
function TextBlock({ text, fontFamily }: { text: string; fontFamily: string[] }) {
  const blocks = parseBlocks(text || "—");
  return (
    <View>
      {blocks.map((block, b) =>
        block.type === "table" ? (
          <View key={b} style={styles.table}>
            {block.rows.map((row, r) => {
              const widths = columnWidths(block.rows, block.columns);
              const header = block.header && r === 0;
              return (
                <View key={r} style={styles.row} wrap={false}>
                  {row.map((cell, c) => (
                    <View
                      key={c}
                      style={[styles.cell, header ? styles.headerCell : {}, { width: `${widths[c]}%` }]}
                    >
                      <Text style={[styles.cellText, { fontFamily, fontWeight: header ? 700 : 400 }]}>
                        {cell}
                      </Text>
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        ) : (
          block.text.split("\n").map((line, i) =>
            line.trim() === "" ? (
              <View key={`${b}-${i}`} style={styles.spacer} />
            ) : (
              <Text key={`${b}-${i}`} style={[styles.para, { fontFamily }]}>
                {line}
              </Text>
            )
          )
        )
      )}
    </View>
  );
}

function TranslationDocument(input: TranslationPdfInput) {
  // The PDF fonts have no arrow glyph.
  const direction = input.directionLabel.replace("→", "to");
  // Source and target can be different scripts (e.g. English -> Tamil), so
  // each text block picks its own font family rather than sharing one.
  // Each list falls back to the Devanagari/Latin family, for English words and
  // punctuation that a script's own font lacks.
  const base = pdfFontFamilyForLanguage("en");
  const latin = registerLatinFont();
  const familiesFor = (lang: TranslationLanguage) => [
    ...new Set([latin, pdfFontFamilyForLanguage(lang), base]),
  ];
  const sourceFontFamily = familiesFor(directionSource(input.direction));
  const targetFontFamily = familiesFor(directionTarget(input.direction));
  const anyFontFamily = [...new Set([latin, base, ...sourceFontFamily, ...targetFontFamily])];

  return (
    <Document title={`${input.fileName} — ${direction}`} subject="Translation">
      <Page size="A4" style={[styles.page, { fontFamily: anyFontFamily }]} wrap>
        <Text style={[styles.title, { fontFamily: anyFontFamily }]}>{input.fileName}</Text>
        <Text style={styles.subtitle}>{direction}</Text>
        {input.notes?.map((note, i) => (
          <Text key={i} style={[styles.subtitle, { fontFamily: anyFontFamily }]}>
            {note}
          </Text>
        ))}

        <View style={styles.rule} />

        <TextBlock text={input.translatedText} fontFamily={targetFontFamily} />

        <Text style={[styles.footer, { fontFamily: anyFontFamily }]} fixed>
          {input.fileName} · {direction} · Generated with DocIntel
        </Text>
      </Page>
    </Document>
  );
}

export async function generateTranslationPdf(input: TranslationPdfInput): Promise<Buffer> {
  return renderToBuffer(<TranslationDocument {...input} />);
}
