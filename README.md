# Colofon

A small, free desktop editor for long documents. You type Markdown and see finished text at once. Chapters are separate files, the look comes from CSS, and the result goes to PDF or ODT.

## Install

**Windows:** run `Colofon-windows-setup.exe`, or build it yourself as below. It installs Microsoft's WebView2 if your computer lacks it; Windows 11 has it already.

**From GitHub, for Windows, macOS and Linux:** put this folder in a GitHub repository of its own. The *Build* action runs by itself and puts installers under **Releases** after about fifteen minutes.

The installers are not signed. Windows shows a blue warning: choose *More info → Run anyway*. On macOS, open the app once, then allow it under *System Settings → Privacy & Security*.

**From source:** install [Rust](https://rustup.rs), Node 22 and the [Tauri requirements](https://tauri.app/start/prerequisites/), then run `npm ci` and `npx tauri build`. For development: `npx tauri dev`.

PDF export prints through Chrome, Edge, Chromium or Brave, whichever is installed. Windows always has Edge. Without any of them, the finished pages open in your default browser and you choose *Save as PDF* there.

## Updates, without installing again

Open **File → Update Colofon**. There are two ways:

- **From a file:** choose a `Colofon.colofon-update` file. The app restarts in a second with the new version.
- **From GitHub:** fill in the repository with Colofon's code, such as `yourname/colofon`. The app then looks for a new release every day and shows a green button in the status bar. This is easiest when that repository is public (it holds no documents). If it is private, your GitHub token must be allowed to read it.

To make a release, raise the version number in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and push.

Documents and settings are never touched. If an update does not start, Colofon goes back to the version from the installer by itself. Update files are not signed, so only use ones from someone you trust: they are programs. When the desktop part itself changes, Windows downloads and runs the new installer for you; other systems ask you to install it once.

## Every day

- The ring in the toolbar counts today's words against your daily goal. Click it for your streak and the last two weeks. Deleted words are subtracted.
- `Ctrl+Alt+P`, or *Continuous* in the status bar, switches to page view: the pages of the PDF themselves, on which you can write. While you type, the editor shows the text; when you pause, the pages are laid out again.
- `Ctrl+J` is focus mode: only the paragraph you are writing stays bright.
- **View → Typewriter mode** keeps the line you write at the same height.
- The clock starts 25 minutes of writing, then suggests a break.
- `Ctrl+K` lists every command and chapter. `Ctrl+F` searches all chapters and replaces in the open one.
- **View** also has light, dark and five accent colors. The cursor follows the accent.

## Writing

Type `/` for everything you can insert, `[@` to cite, or plain Markdown:

| Type | For |
|---|---|
| `# ` to `###### ` | Headings. End with `{-}` to leave one out of the numbering |
| `**bold**` `*italic*` `` `code` `` | Emphasis |
| `- ` `1. ` `[ ] ` `> ` | Lists, tasks, quotes |
| `$x^2$` | Formula in LaTeX notation. `$$` on its own lines for a full-width one |
| `^[text]` | Footnote |
| `[@key, p. 12]` | Citation. `[@a; @b]` for several, `[-@a]` without the name |
| `![Caption](picture.png){width=60%}` | Figure |
| `: Caption` above a table | Table caption |
| `[TOC]` `[LOF]` `[LOT]` `[BIB]` | Contents, list of figures, list of tables, references |
| `\newpage` | New page |
| `\newcolumn` | New column, or a new page when the text has one column |

Shortcuts: `Ctrl+K` link (with words selected), `Ctrl+Alt+M` comment, `Alt+↑/↓` move a paragraph, `Ctrl+/` show the Markdown source, `Ctrl+P` export. On a Mac, use Cmd.

Comments are stored in the text as `{==words==}{>>Name (2026-12-24 10:00): remark<<}` ([CriticMarkup](https://github.com/CriticMarkup/CriticMarkup-toolkit)). They become real comments in ODT and stay out of the PDF.

Pasted plain text keeps its lines, so verses and addresses stay as they are; a blank line starts a new paragraph. Use `Ctrl+Shift+V` to join the lines instead, for text that was cut off at a fixed width. Text that looks like Markdown is read as Markdown.

### Columns, for song sheets

Put this in your CSS. Colofon works out the height from `@page` by itself:

    @media print {
      main.doc { column-count: 3; column-gap: 8mm; }
      .doc p { break-inside: avoid; }   /* keeps a verse in one piece */
    }

Columns show in page view, the preview and the PDF. ODT files keep one column and leave out `\newcolumn`.

## Templates

**File → New from a template…** has a thesis, a paper in two columns, a report, a song sheet, a course summary, minutes and a letter, with example text in English or Dutch. *Create document* starts a new one. *Use only the style* gives the document you have open the look of that template and keeps your text.

## A project is a folder

```
My thesis/
  colofon.json          title page, language, order of the chapters
  01-introduction.md    one file per chapter
  02-method.md
  images/
  style.css             your CSS
  sources.bib           sources you added yourself
  zotero.bib            copy of your Zotero sources, rewritten on every refresh
```

Export takes the whole project, a selection, or one file per chapter. A chapter exported alone keeps its own number.

## Logos

Under **Document → Logos** you add one or two logos for the title page, and choose whether the first one also appears at the top of the other pages. They go into the PDF, the ODT and the web page (the web page shows them on the title only).

## Styling

Under **Style**, *Load the full template* gives you a stylesheet with everything you can change, explained line by line (`src/themes/template.css`). Or pick a theme and set the font, size, spacing and margins, or write CSS. Every rule starts with `.doc`; the variables are `--font-body`, `--font-head`, `--size`, `--leading` and `--accent`.

```css
.doc h1 { font-size: 24pt; }
.doc h2 { color: #7a1f1f; }

@page {
  size: A4;
  margin: 25mm 25mm 25mm 35mm;
  @bottom-center { content: counter(page); }
}
@media print {
  .doc h1 { break-before: page; }
}
```

ODT takes over fonts, sizes, colors, spacing, margins and page numbers. It cannot take over free layout such as flexbox or backgrounds. LibreOffice shows a substitute if a font is not installed; the default is [Libertinus Serif](https://github.com/alerque/libertinus/releases).

## Zotero

Zotero 7 or later must be open. In Zotero, go to **Settings → Advanced** and tick *Allow other applications on this computer to communicate with Zotero*. Then in Colofon: **Sources → Connect Zotero**, and choose the collection for your thesis.

With the [Better BibTeX](https://retorque.re/zotero-better-bibtex/) add-on you also get *Pick in Zotero*, and citation keys that never change by themselves. Install it before you start citing.

References come out in IEEE (the default) or APA 7 style, made by Colofon itself, not by Zotero's styles. IEEE wants journal names abbreviated: fill in *Journal Abbr* in Zotero and Colofon uses it. Unusual source types (films, laws, interviews) come out plain, so check the list before you hand it in.

## Sync and versions with GitHub

1. Make a new **private** repository on GitHub.
2. Make a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for *only* that repository, with **Contents: Read and write**.
3. In Colofon: **Sync**, fill in both, **Connect**.

Each pause in the writing becomes a commit. **Versions** lists them, compares one with today's text and brings it back. You can also name a version. On another computer, use **File → Open from GitHub**.

If two computers changed different paragraphs, the changes are merged. If they changed the same paragraph, both versions are kept as separate files. Files you delete on your computer are not deleted on GitHub.

### Reading on your phone, privately

Tick **Sync → Add a page for reading on a phone**. That puts the whole thesis in `docs/index.html`. To give it an address only you can open, use Cloudflare's free plan:

1. In the Cloudflare dashboard, make a **Pages** project and connect the GitHub repository. Leave the build command empty and set the output directory to `docs`.
2. **Do this before sharing the address:** until you add a rule, anyone who has the `*.pages.dev` address can read your thesis. Protect it with Cloudflare Access by following *Enable Access on your \*.pages.dev domain* in the [Cloudflare documentation](https://developers.cloudflare.com/pages/platform/known-issues/). The simple switch in the project settings covers only the preview addresses.
3. Allow your own e-mail address, and your supervisor's if you like. Then open the address in a private window to check that it asks for a login.

### Comments from reviewers

Reviewers can highlight and comment on that same page, on a phone or a computer. They sign in through Cloudflare Access, and their comments appear beside your text under that e-mail address.

1. Do the steps above first, and allow your reviewers' e-mail addresses in the Access policy. *One-time PIN* lets them sign in with a code sent by e-mail, without an account.
2. Open your page in a private window. Copy the whole address of the login page you land on, and paste it in Colofon under **Sync → Set up reviewing**.
3. In Cloudflare, open your Pages project → **Settings → Variables and Secrets** and add a **secret** named `GITHUB_TOKEN`: a fine-grained token for only this repository, with *Contents: Read and write*.
4. Press **Build the page again** under Sync. Reviewers can comment a minute or two later.

New comments come in with every sync. Reply or press Resolve in Colofon, and the page follows. If the words a comment was about are gone, it moves to the chapter's title with those words quoted. Your own comments stay off the page, except replies to a reviewer, unless you tick *Also show my own comments on it*. Everyone you allow sees the comments of the other reviewers.

#### Drafts: reviewers only see what you put in review

Tick **Sync → Only show what I put in review**. Your work then goes to a branch called `drafts`, and the web page stays as it is. Press **Put in review…** (under Sync, or in the File menu) to show reviewers your text as it is now, with your replies to them. New comments still come in at every sync. The branch that Cloudflare builds stays your repository's main branch, so nothing changes there. People with access to the repository itself can still see your drafts.

How it works: Colofon adds `functions/_middleware.js` to your repository. It runs on Cloudflare for every request, checks the signature of the Access sign-in, and refuses everyone else, also on addresses you forgot to protect. Comments wait in `reviews/inbox.json` until Colofon has collected them.

GitHub Pages also works (*Settings → Pages → main, /docs*), but makes the text public.

`viewer.html` (in `dist/` after `npm run build`) opens Markdown files or a whole project folder on any device, without uploading them.

## For developers

`src/md.js` reads Markdown, `schema.js` is the editor's document model, `render.js` makes the numbered HTML that every export starts from, `export-odt.js` and `export-html.js` write files, `github.js` syncs, `update.js` updates the app, and `src-tauri/` is the desktop shell.

```
npm test                       text, references, merging
python3 tests/ui/ui.py         the interface, in Chromium
python3 tests/ui/pages.py      page layout of long documents
python3 tests/ui/columns.py    text in columns, and pasting
python3 tests/ui/view.py       page view against the export, word by word and as pictures
python3 tests/ui/templates.py  the ready-made templates
python3 tests/ui/review.py     the page for reviewers (needs wrangler)
python3 tests/ui/desktop.py    the desktop app on Linux
```

MIT license. Built on Tauri, Tiptap, markdown-it, Temml and Paged.js. The Ubuntu font comes under its own license, in `licenses/Ubuntu-font.txt`.
