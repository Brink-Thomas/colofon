// Plain text from the clipboard, as paragraphs and lines.

/** Paragraphs as lists of lines. Blank lines separate paragraphs. */
export const plainLines = (text) => text.replace(/\r\n?|[\u2028\v]/g, '\n').replace(/[\f\u2029]/g, '\n\n').split(/\n[^\S\n]*\n/)
  .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length)

/** One paragraph per block: its lines kept apart with line breaks, or joined into one. */
export function plainParagraphs(schema, blocks, unwrap, marks) {
  const node = (t) => schema.text(t, marks)
  return blocks.map((lines) => schema.nodes.paragraph.create(null, unwrap ? node(lines.join(' ')) : lines.flatMap((l, i) => (i ? [schema.nodes.hardBreak.create(), node(l)] : [node(l)]))))
}
