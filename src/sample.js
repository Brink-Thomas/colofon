export const SAMPLE_BIB = `@article{knuth1984,
  author  = {Knuth, Donald E.},
  title   = {Literate Programming},
  journal = {The Computer Journal},
  month = may, volume  = {27}, number = {2}, pages = {97--111}, year = {1984},
  doi     = {10.1093/comjnl/27.2.97}
}

@book{bringhurst2004,
  author    = {Bringhurst, Robert},
  title     = {The Elements of Typographic Style},
  edition   = {3},
  address   = {Vancouver, BC, Canada},
  publisher = {Hartley \\& Marks},
  year      = {2004}
}
`
const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 260" font-family="sans-serif" font-size="15"><rect width="640" height="260" fill="#fff"/>${[['Draft', 38], ['Revision', 61], ['Layout', 22], ['References', 17]].map(([l, v], i) => `<text x="112" y="${52 + i * 52}" text-anchor="end" fill="#222">${l}</text><rect x="126" y="${32 + i * 52}" width="${v * 6.6}" height="30" fill="#1f3fd1"/><text x="${136 + v * 6.6}" y="${52 + i * 52}" fill="#222">${v} h</text>`).join('')}</svg>`
export const SAMPLE = `---
title: Writing long documents in plain text
subtitle: A sample thesis
author: Your Name
supervisor: Prof. Your Supervisor
institution: Your University
degree: Submitted for the degree of Bachelor
date: 2027
lang: en
theme: thesis
numbered: true
citations: ieee
---

# Abstract {-}

This is a sample document. Everything you see is **ordinary Markdown**, shown as finished text while you type. Replace it with your own work, or start a new file.

[TOC]

# Introduction

Type \`/\` on an empty line to insert a heading, table, figure, equation or note. Select some words to make them *italic*, add a link, or {==leave a comment on them==}{>>Supervisor (2026-12-01 10:15): Can you make this claim more specific?<<}{>>You (2026-12-02 09:40): Will do, I'll add a figure.<<}.

Citations use keys from your bibliography, as in this reference to literate programming [@knuth1984, p. 97]. The list of references at the end writes itself.[^1]

## What a thesis needs

- [x] Numbered headings and a table of contents
- [x] Footnotes, figures and captions
- [ ] The actual writing

> The page numbers, margins and fonts all come from one CSS file, which you can change under Style.

# Method

Equations are written in LaTeX notation. Inline, such as $\\bar{x}$, or on their own line:

$$
s = \\sqrt{\\frac{1}{n-1} \\sum_{i=1}^{n} (x_i - \\bar{x})^2}
$$

![Invented hours per phase, to show a figure with a caption](data:image/svg+xml;base64,${btoa(chart)}){width=80%}

: Invented hours per phase, as a table

| Phase      | Hours | Share |
| ---------- | ----: | ----: |
| Draft      |    38 |  28 % |
| Revision   |    61 |  44 % |
| Layout     |    22 |  16 % |
| References |    17 |  12 % |

# Conclusion

Typography should serve the text [@bringhurst2004]. Export to PDF when you are done, or to ODT to continue in LibreOffice.

[^1]: Citations are numbered in IEEE style. You can switch to author and year under Document.
`
