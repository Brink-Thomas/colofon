// Ready-made documents: a style with example text to type over.
import { Project, newThesis } from './project.js'

const TITLE = `/* The title sits above the text instead of on a page of its own. */
.doc .titlepage { margin: 0 0 8mm; }
.doc .titlepage p { margin: 0; }
`
const PAPER = `/* Paper in two columns, close to the IEEE layout. */
.doc { --font-body: 'Times New Roman', 'Liberation Serif', 'Libertinus Serif', serif; --size: 10pt; --leading: 1.2; }
.doc p { text-align: justify; hyphens: auto; margin: 0; text-indent: 1em; }
.doc li p, .doc td p, .doc .titlepage p, .doc .ref, .doc .table-caption { text-indent: 0; }
.doc h1 { font-size: 1em; font-weight: 400; text-align: center; text-transform: uppercase; letter-spacing: .04em; margin: 1.2em 0 .5em; }
.doc h2 { font-size: 1em; font-weight: 400; font-style: italic; margin: 1em 0 .3em; }
.doc h1.unnumbered { text-transform: none; letter-spacing: 0; text-align: left; font-weight: 700; font-style: italic; }
.doc blockquote { margin: .6em 1em; }
.doc .titlepage { text-align: center; margin: 0 0 7mm; }
.doc .titlepage .title { font-size: 2.3em; font-weight: 400; margin: 0 0 .3em; }
.doc .titlepage .author { font-size: 1.1em; }

@page { size: A4; margin: 19mm 16mm 25mm; @bottom-center { content: counter(page); font: 9pt 'Times New Roman', 'Liberation Serif', serif; } }
@media print {
  main.doc { column-count: 2; column-gap: 6mm; column-fill: balance; }
}
`
const SONGS = `/* Song sheet: columns, one verse per paragraph. \\newcolumn starts the next column. */
.doc { --font-body: Ubuntu, sans-serif; --size: 9.5pt; --leading: 1.35; --accent: #b3261e; }
.doc p { margin: 0 0 .8em; text-align: left; }
.doc h1 { font-size: 1.7em; margin: 0 0 .6em; }
.doc h2 { font-size: 1.15em; color: var(--accent); margin: 1.1em 0 .35em; }
.doc strong { color: var(--accent); }
.doc .titlepage { border-bottom: 1pt solid var(--accent); margin: 0 0 6mm; padding: 0 0 2mm; }
.doc .titlepage p { margin: 0; }
.doc .titlepage .title { font-size: 2em; }

@page { size: A4; margin: 14mm 12mm 16mm; @bottom-center { content: counter(page); font: 8pt Ubuntu, sans-serif; } }
@media print {
  main.doc { column-count: 3; column-gap: 7mm; }
  .doc p { break-inside: avoid; }
}
`
const SHEET = `/* Summary on as little paper as possible. */
.doc { --font-body: 'Source Sans 3', sans-serif; --size: 8.5pt; --leading: 1.25; --accent: #0b5cad; }
.doc p { margin: 0 0 .45em; }
.doc h1 { font-size: 1.15em; background: var(--accent); color: #fff; padding: .15em .5em; margin: .7em 0 .4em; }
.doc h2 { font-size: 1.05em; color: var(--accent); margin: .7em 0 .2em; }
.doc ul, .doc ol { margin: 0 0 .45em; padding-left: 1.2em; }
.doc table { margin: .3em 0 .6em; width: 100%; }
.doc th, .doc td { padding: .15em .4em; }
.doc .math-block { margin: .4em 0; }
.doc .titlepage { margin: 0 0 3mm; } .doc .titlepage p { margin: 0; } .doc .titlepage .title { font-size: 1.8em; }

@page { size: A4 landscape; margin: 9mm; }
@media print {
  main.doc { column-count: 4; column-gap: 5mm; }
}
`
const LETTER = `/* Letter */
.doc { --font-body: 'Libertinus Serif', serif; --size: 11.5pt; --leading: 1.45; }
.doc p { margin: 0 0 1em; }
.doc h1, .doc h2 { font-size: 1em; margin: 1.6em 0 1em; }

@page { size: A4; margin: 30mm 25mm 25mm; }
`
const MINUTES = TITLE + `.doc { --font-body: 'Source Sans 3', sans-serif; --size: 11pt; --leading: 1.45; }
.doc h1 { font-size: 1.35em; margin: 1.4em 0 .4em; }
.doc table { width: 100%; }
.doc .titlepage .title { color: var(--accent); }

@page { size: A4; margin: 22mm; @bottom-right { content: counter(page) " / " counter(pages); font: 9pt 'Source Sans 3', sans-serif; } }
`

const TEXT = {
  paper: {
    en: ['Title of your paper', `# Abstract {-}\n\nIn about 150 words: the problem, what you did, and what you found.\n\n# Introduction\n\nSay what is known, what is missing, and what this paper adds. Cite a source by typing \`[@\`.\n\n# Method\n\nDescribe what you did in enough detail for someone else to repeat it.\n\n## Data\n\nWhere the data come from.\n\n## Analysis\n\nHow you worked with them.\n\n$$\nE = mc^2\n$$\n\n# Results\n\n: Results per group\n\n| Group | Mean | SD |\n| --- | --: | --: |\n| A | 4.1 | 0.8 |\n| B | 5.6 | 1.1 |\n\n# Discussion\n\nWhat the results mean, and what they don't.\n\n# Conclusion\n\nThe answer to your question, in a few sentences.\n`],
    nl: ['Titel van je paper', `# Samenvatting {-}\n\nIn ongeveer 150 woorden: het probleem, wat je deed en wat je vond.\n\n# Inleiding\n\nVertel wat er bekend is, wat er ontbreekt en wat deze paper toevoegt. Verwijs naar een bron door \`[@\` te typen.\n\n# Methode\n\nBeschrijf wat je deed, zo precies dat iemand anders het kan herhalen.\n\n## Gegevens\n\nWaar de gegevens vandaan komen.\n\n## Analyse\n\nHoe je ermee werkte.\n\n$$\nE = mc^2\n$$\n\n# Resultaten\n\n: Resultaten per groep\n\n| Groep | Gemiddelde | SD |\n| --- | --: | --: |\n| A | 4,1 | 0,8 |\n| B | 5,6 | 1,1 |\n\n# Discussie\n\nWat de resultaten betekenen, en wat niet.\n\n# Besluit\n\nHet antwoord op je vraag, in enkele zinnen.\n`],
  },
  report: {
    en: ['Title of the report', `[TOC]\n\n# Summary {-}\n\nThe main points, for someone who reads only this page.\n\n# Background\n\nWhy this report exists.\n\n# Findings\n\n## First finding\n\nWhat you found, and how you know.\n\n## Second finding\n\n- A point\n- Another point\n\n# Recommendations\n\n1. What to do first\n2. What to do next\n`],
    nl: ['Titel van het verslag', `[TOC]\n\n# Samenvatting {-}\n\nDe hoofdpunten, voor wie alleen deze pagina leest.\n\n# Achtergrond\n\nWaarom dit verslag er is.\n\n# Bevindingen\n\n## Eerste bevinding\n\nWat je vond, en hoe je dat weet.\n\n## Tweede bevinding\n\n- Een punt\n- Nog een punt\n\n# Aanbevelingen\n\n1. Wat eerst moet gebeuren\n2. Wat daarna komt\n`],
  },
  songs: {
    en: ['Songbook', `## First song\n\nPaste your lyrics here\\\nevery line stays a line\\\nand a blank line\\\nstarts a new verse\n\n**Chorus**\\\nThe chorus goes here\\\nonce or twice\n\nA second verse\\\nwith its own lines\\\none below the other\n\n\\newcolumn\n\n## Second song\n\nThis song starts\\\nat the top of a column\\\nthanks to a column break\n\n**Chorus**\\\nSing it again\\\nall together\n\n\\newcolumn\n\n## Third song\n\nType / and choose\\\nColumn break\\\nto do the same\n`],
    nl: ['Liedbundel', `## Eerste lied\n\nPlak hier je tekst\\\nelke regel blijft een regel\\\nen een lege regel\\\nbegint een nieuwe strofe\n\n**Refrein**\\\nHier komt het refrein\\\néén of twee keer\n\nEen tweede strofe\\\nmet eigen regels\\\nonder elkaar\n\n\\newcolumn\n\n## Tweede lied\n\nDit lied begint\\\nbovenaan een kolom\\\ndankzij een kolomeinde\n\n**Refrein**\\\nZing het nog eens\\\nallemaal samen\n\n\\newcolumn\n\n## Derde lied\n\nTyp / en kies\\\nColumn break\\\nom hetzelfde te doen\n`],
  },
  sheet: {
    en: ['Course summary', `# Key terms\n\n- **Term**: what it means\n- **Another term**: what it means\n\n# Formulas\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n\n# Steps\n\n1. First step\n2. Second step\n3. Check the result\n\n\\newcolumn\n\n# Overview\n\n| Case | Use |\n| --- | --- |\n| One | This |\n| Two | That |\n\n## Watch out\n\nA mistake you made before.\n\n\\newcolumn\n\n# Examples\n\nA worked example in a few lines.\n\n\\newcolumn\n\n# Questions\n\n- What could be asked?\n`],
    nl: ['Samenvatting van het vak', `# Begrippen\n\n- **Begrip**: wat het betekent\n- **Ander begrip**: wat het betekent\n\n# Formules\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n\n# Stappen\n\n1. Eerste stap\n2. Tweede stap\n3. Controleer het resultaat\n\n\\newcolumn\n\n# Overzicht\n\n| Geval | Gebruik |\n| --- | --- |\n| Eén | Dit |\n| Twee | Dat |\n\n## Let op\n\nEen fout die je eerder maakte.\n\n\\newcolumn\n\n# Voorbeelden\n\nEen uitgewerkt voorbeeld in enkele regels.\n\n\\newcolumn\n\n# Vragen\n\n- Wat kan er gevraagd worden?\n`],
  },
  letter: {
    en: ['', `Your Name\\\nStreet 1\\\n1000 City\n\nName of the recipient\\\nOrganisation\\\nStreet 2\\\n2000 City\n\nCity, date\n\n**Subject: what this letter is about**\n\nDear Sir or Madam,\n\nStart with why you are writing.\n\nThen give the details, and say what you ask or offer.\n\nYours faithfully,\n\nYour Name\n`],
    nl: ['', `Je naam\\\nStraat 1\\\n1000 Stad\n\nNaam van de ontvanger\\\nOrganisatie\\\nStraat 2\\\n2000 Stad\n\nStad, datum\n\n**Betreft: waar deze brief over gaat**\n\nGeachte heer of mevrouw,\n\nBegin met waarom je schrijft.\n\nGeef daarna de details, en zeg wat je vraagt of voorstelt.\n\nMet vriendelijke groeten,\n\nJe naam\n`],
  },
  minutes: {
    en: ['Minutes', `**Present:** names\\\n**Absent:** names\n\n# Agenda\n\n1. First topic\n2. Second topic\n\n# First topic\n\nWhat was said, and what was decided.\n\n# Second topic\n\nWhat was said, and what was decided.\n\n# Actions\n\n| Who | What | When |\n| --- | --- | --- |\n| Name | Task | Date |\n\n- [ ] Send these minutes to everyone\n`],
    nl: ['Verslag van de vergadering', `**Aanwezig:** namen\\\n**Afwezig:** namen\n\n# Agenda\n\n1. Eerste onderwerp\n2. Tweede onderwerp\n\n# Eerste onderwerp\n\nWat er gezegd is, en wat er beslist is.\n\n# Tweede onderwerp\n\nWat er gezegd is, en wat er beslist is.\n\n# Acties\n\n| Wie | Wat | Wanneer |\n| --- | --- | --- |\n| Naam | Taak | Datum |\n\n- [ ] Dit verslag naar iedereen sturen\n`],
  },
}
const single = (key, meta, css) => (lang) => {
  const [title, body] = TEXT[key][lang] || TEXT[key].en
  return new Project({ meta: { ...(title ? { title } : {}), lang, citations: 'ieee', ...meta, ...(meta.author && lang === 'nl' ? { author: 'Je naam' } : {}) }, css, chapters: [{ name: (title || (lang === 'nl' ? 'Brief' : 'Letter')) + '.md', meta: {}, body }] })
}
const NL = { title: 'Titel van je bachelorproef', files: [['00-abstract.md', '# Samenvatting {-}\n\nVat je werk samen in ongeveer 250 woorden.\n\n[TOC]\n'], ['01-inleiding.md', '# Inleiding\n\nWat is de vraag, en waarom doet ze ertoe?\n'], ['02-methode.md', '# Methode\n\nHoe heb je het aangepakt?\n'], ['03-resultaten.md', '# Resultaten\n\nWat heb je gevonden?\n'], ['04-besluit.md', '# Besluit\n\nWat is het antwoord op je vraag?\n']] }
const EN = { title: 'Title of your thesis', files: [['00-abstract.md', '# Abstract {-}\n\nSum up your work in about 250 words.\n\n[TOC]\n'], ['01-introduction.md', '# Introduction\n\nWhat is the question, and why does it matter?\n'], ['02-method.md', '# Method\n\nHow did you go about it?\n'], ['03-results.md', '# Results\n\nWhat did you find?\n'], ['04-conclusion.md', '# Conclusion\n\nWhat is the answer to your question?\n']] }
function thesis(lang) {
  const t = lang === 'nl' ? NL : EN
  const p = newThesis({ title: t.title, author: lang === 'nl' ? 'Je naam' : 'Your Name', lang })
  p.chapters = t.files.map(([name, body]) => ({ name, meta: {}, body }))
  return p
}

/** make(lang) → a new document. Every template has its look in its theme and CSS. */
export const TEMPLATES = [
  { id: 'thesis', name: 'Thesis', about: 'A project with a file per chapter', make: thesis },
  { id: 'paper', name: 'Paper', about: 'Two columns, IEEE style', make: single('paper', { theme: 'none', numbered: 'true', author: 'Your Name' }, PAPER) },
  { id: 'report', name: 'Report', about: 'Contents and numbered headings', make: single('report', { theme: 'modern', numbered: 'true', author: 'Your Name' }, '') },
  { id: 'songs', name: 'Song sheet', about: 'Three columns, verses kept whole', make: single('songs', { theme: 'none' }, SONGS) },
  { id: 'sheet', name: 'Course summary', about: 'Four small columns, landscape', make: single('sheet', { theme: 'none' }, SHEET) },
  { id: 'minutes', name: 'Minutes', about: 'Agenda, decisions and actions', make: single('minutes', { theme: 'none' }, MINUTES) },
  { id: 'letter', name: 'Letter', about: 'Addresses, subject and closing', make: single('letter', { theme: 'none' }, LETTER) },
]
