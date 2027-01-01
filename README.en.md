# <img src="assets/bridgeflow.svg" width="36" alt="BridgeFlow icon"> Zotero BridgeFlow

Compare a paper with its supplements, save highlights as evidence you can trace back to the page, and follow citations in a Word draft back to your papers and annotations. The reading, evidence and figure tools also work without Word.

**[Download the release XPI](https://github.com/groele/Zotero-BridgeFlow/releases/download/v6.1.3/Zotero-BridgeFlow-6.1.3.xpi)** · [Install and verify](#installation) · [简体中文](README.md) · [中文速查](README.zh-CN.md) · [Report an issue](https://github.com/groele/Zotero-BridgeFlow/issues)

<a id="quick-start"></a>

## Start with a task

| What do you need? | Where to start |
| --- | --- |
| Reopen yesterday’s reading | [Tabs and sessions](#workspace) · [Gallery and notes](#gallery) · [Daily Folder](#daily) |
| Compare a paper with its supplement and find Fig. S2 | [Switch or compare PDFs](#pdf) · [Find a figure](#figures) |
| Find the PDF behind a reference | [Copy and look up a citation](#lookup) · [Follow citations to annotations](#overview) |
| Compare measurements from different papers | [Save a highlight](#evidence) · [Search equivalent units](#units) |
| Check missing or replaced references before resubmission | [Manuscript, supplement and response](#compare) · [Two revisions of one draft](#versions) |
| Collect a figure panel and test its colors | [Figure Library](#figures) · [Palette Studio](#palette) |

**Try one paper.** Select an item with a local PDF. In the right pane, open **BridgeFlow Citation Preview**, click **Copy bibliography** and paste the reference into **BridgeFlow Citation Lookup**. Check the matched title and authors, then open the paper. This works without Word.

<a id="installation"></a>

## Install and verify

1. Download `Zotero-BridgeFlow-6.1.3.xpi` and keep the `.xpi` extension.
2. In Zotero, open **Tools → Plugins**, click the gear and select **Install Plugin From File**. Choose the downloaded file.
3. Open **Settings → Zotero BridgeFlow → Overview → Modules**. If you use the standalone TabFlow, ViewFlow or CiteFlow add-ons, consider disabling overlapping features to avoid duplicate controls.

**Release [6.1.3](https://github.com/groele/Zotero-BridgeFlow/releases/tag/v6.1.3)** · [Latest release](https://github.com/groele/Zotero-BridgeFlow/releases/latest) · [Upgrade notes and test coverage](docs/releases/v6.1.3.md) · [Changelog](CHANGELOG.md)

The manifest targets Zotero `10.0` through `12.*`. See the [test coverage](docs/releases/v6.1.3.md#verification) for the versions and workflows checked on Windows. Word features target Windows and macOS and require Microsoft Word with Zotero’s Word integration. They are disabled on Linux. **Drag-to-cite is Windows-only.**

<details>
<summary>Verify the release installer · v6.1.3</summary>

`Zotero-BridgeFlow-6.1.3.xpi` · 764,781 bytes · 19 runtime files

```text
SHA-256  CAA59066EBCFF4A38F5255C46E0A9D1D7A6FDD546BDB3F6B22FCB01644321B96
SHA-512  0E8FBD7824ED728A10976230A2384843943D2FCA5B021060418AC635DC39EFFFAB44E5B719D5EC2FDE3F2F4D633C3CBB75682FE40FAB390AE618DDDC250B125D
```

PowerShell · `Get-FileHash ./Zotero-BridgeFlow-6.1.3.xpi -Algorithm SHA256`

macOS · `shasum -a 256 Zotero-BridgeFlow-6.1.3.xpi`

Linux · `sha256sum Zotero-BridgeFlow-6.1.3.xpi`

</details>

> **Before trying the plugin on your library**, check the [data settings](#storage). Brief notes can sync to editable items’ `Extra` fields by default. Citation tagging is enabled by default and can write `/Citations` to items.

<a id="workspace"></a>

## Tabs, sessions and quick search

Use horizontal tabs for the current task or the vertical sidebar for groups. Pin frequently used papers and put inactive readers to sleep. Save a workspace snapshot before switching projects to restore your tab layout later. Keep a separate copy of the PDFs.

Open quick search with **Ctrl+P** or **Cmd+P** on macOS. Type a prefix, choose a result and press Enter.

| Input or gesture | What it does |
| --- | --- |
| `>` or `>recent` | Look up enabled commands or recently closed tabs |
| `@` followed by text | Search annotations and brief notes on open reader tabs in this window |
| `? 1.55 eV` or `??` | Search project evidence or switch projects. Find the project evidence command to resume the last search in this window |
| `> Word` | Find actions for cited papers, groups and the annotation matrix |
| `/` or `//` | In Zotero 11, find a library tab or compare the overlap and differences between two loaded library tabs |
| Alt + right-click a tab | Open the BridgeFlow menu with horizontal grouping and enhanced menus enabled. A regular right-click keeps the native menu |

<a id="gallery"></a>

### Gallery, board and brief notes

Select a collection. Open quick search, type `> Gallery` and choose **Toggle Literature Gallery / Kanban Board**. Browse by cover and sort by **Rating** or **Read Time**. Switch to the board to group by status or rating. **Dragging between status columns changes Zotero item tags.**

![Literature Gallery with sample covers, reading status and ratings](docs/screenshots/gallery-en-US.png)

The second card shows page 6 and a note to check two peak assignments. Use the edit button in the brief note column to record the next step.

**To search the whole collection**, enter `> Notes` and choose **Open Collection Notes & Annotations Hub**. Search PDF annotations, child notes and brief notes together. Use `@` to limit your search to open reader tabs in this window.

**Wrong cover?** Hover over the cover to choose another figure. Use the reset arrow on the card to restore the default. A manual choice is stored locally per library and attachment and survives clearing the thumbnail cache.

<details>
<summary>Local covers, graphical abstracts and online retrieval</summary>

In **Visual & Notes**, choose a gallery cover source. Automatic selection checks the first two and last two PDF pages for graphical abstracts, then the first six for numbered illustrations, then uses page one. TOC-only mode goes straight to page one if no graphical abstract is available. Explicitly marked images in local HTML snapshots can also be used. Figure extraction requires a local PDF up to 80 MiB. The manual picker uses the first 200 pages of the figure index.

**Online retrieval is off by default.** Once enabled, Europe PMC lookup normally checks visible cards missing a local graphical abstract by DOI. You can also prefer online images or opt into public publisher pages. If verification fails, the local cover remains. Manual selections take priority.

Turn off automatic retrieval for visible cards to query one item with its **TOC** button, or start and stop retrieval for the filtered set. This feature may send a DOI, article URL or image URL to a provider. It does not send PDFs, notes or login credentials.

</details>

<a id="pdf"></a>

### Switch or compare PDF attachments

| Goal | Action |
| --- | --- |
| Switch files | Under **PDF Files** in the right pane, select an attachment by filename. Check whether you opened the main paper or supporting information (SI) |
| Compare sources | In **BridgeFlow PDF Preview**, choose an attachment from the same item or a neighboring reader tab. Check the figure, page and sample conditions in each |
| Use a file elsewhere | Copy the file and paste it into a folder. Open **…** for actions such as opening the PDF or copying its filename or path. Press Esc to close |
| Put notes in the margin | Enable margin cards in **PDF Reader** and choose left, right or both sides. Each annotation appears once in two-sided mode |

**Keep your place in a paper.** In the same preview, switch from page 25 of the main PDF to a supplement you have not opened yet. The supplement starts on page 1. Switch back to the main PDF to resume on page 25.

<a id="lookup"></a>

## Find the paper behind a citation

**For slides and response letters**, use **Copy bibliography** or **Copy in-text citation** in **BridgeFlow Citation Preview**. It follows Zotero’s Quick Copy style by default. The result is formatted text. Use [Word insertion](#word) for editable citation fields.

**For an existing reference list**, paste a reference into **BridgeFlow Citation Lookup**. It searches the current library and local history by default. A unique exact match can take you straight to an item. Check the DOI, title and authors on historical or approximate matches. You can return to the existing tab if the paper is already open.

For batch lookup, paste one complete reference per line, at least two lines with eight or more characters each. **Select Matched** deduplicates unique exact matches verified against the current library. **Insert to Word** requires confirmation. You can open an unmatched DOI or arXiv link manually. Lookup does not automatically import records.

<a id="evidence"></a>

## Save a PDF annotation as evidence

1. Right-click a saved highlight or underline and choose **Save as evidence**. Enter a new or existing project name in this library.
2. The current window remembers the project for this library. Reuse it with **Save to** or choose a different project. On a margin card, click **+** to save or Shift-click to change projects.
3. Type `> Research workspace` in quick search and open **Research workspace and evidence matrix**. Check **Source snapshot** and write your own reasoning in **My interpretation**. If the annotation changes, compare the two texts, accept the update if appropriate, then click **Save evidence**.

Saving the same annotation to the same project opens the existing record. If saving fails, retry or discard the draft in this window. **Resolve unsaved drafts before closing the window or disabling capture**, as either action clears them.

<a id="units"></a>

### Search measurements across units

One paper reports `1550 meV` and another `1.55 eV`. In **Capture and search → Add record**, enter the project, value, unit and source. Select the PDF and count pages from the first page of the file, including the cover.

Search for `ReS2 1.55 eV` in **Evidence**, or enter `? 1.55 eV` in quick search and select a project. Equivalent-unit search is on by default and checks recorded values and excerpts. In quick search results, press Enter to locate the source or **Alt+Enter** to copy a verified quotation with its citation.

![Evidence search for ReS2 1.55 eV with two results retaining original units, filenames, figure numbers and pages](docs/screenshots/evidence-en-US.png)

Two of three sample records match. The room-temperature result is `1550 meV` (PL.pdf, page 4) and the low-temperature result is `1.55 eV` (Layers.pdf, page 6). The search excludes `1.56 eV`. Equal values alone cannot establish a shared physical mechanism. Check the sample, temperature, figure and experimental conditions on the original pages.

<details>
<summary>What is included when I share results?</summary>

- CSV and Markdown exports from **Evidence** use the current filtered results. Personal interpretations, research notes and older mixed excerpts are excluded by default. Review the inclusion option before sharing.
- Markdown summaries for claims and reviewer comments draw from all records with the relevant field in the current project, regardless of the matrix filter.

</details>

<a id="word"></a>

## Insert and check Word citations

Open the intended manuscript in Word and make sure Zotero can update its citations. Select a paper in Zotero and verify the document name in **Word Citation Collaboration Panel**. Check the active window carefully if several drafts have the same name.

| Action | Effect |
| --- | --- |
| **Overview → Reread** | Reads the associated Word citation fields without editing the document. Keeps the current filters and scroll position |
| **Resync Word Sessions** | Requests a session update. Check the active session after switching drafts |
| **Refresh** in the sidebar | Asks Word to refresh citations and numbering, which can change the displayed document |
| Insert in Word or drag a parent item | Inserts a citation. On Windows, put the cursor in Word first. Start dragging with Alt to keep native text drag-and-drop |
| Recover an unlinked citation | May restore an item and its children from Trash, associate an existing item or create a new one. Recovery can refresh the active Word document. Save a copy first |

<a id="overview"></a>

### Count papers and citation mentions

Open **Word Citation Collaboration Panel → Overview**. Select a journal and a year. Both filters apply to the details below. Switch between **References** and **Mentions**, then choose **Copy statistics**.

<details>
<summary>View the filtered citation overview (Chinese interface)</summary>

![Chinese interface showing four distinct papers and five mentions after filtering by Physical Review B and 2024](docs/screenshots/overview.png)

</details>

The sample manuscript cites 40 distinct papers in 41 mentions. Filtering to Physical Review B and 2024 leaves four papers and five mentions. One paper appears twice.

<a id="cited"></a>

### Return to annotations on cited papers

Type `> Word` in quick search. Choose the annotation matrix for the current manuscript’s cited papers and follow a source back to its PDF page. Grouping cited papers in the workspace acts only on open reader tabs. It leaves unopened papers closed.

<a id="compare"></a>

## Compare the manuscript and response letter

You promised to add a citation in the response letter. Did it reach the manuscript?

1. Open the manuscript, response letter and any relevant supplement in Word. Confirm that the documents have synchronized.
2. In **Research workspace and evidence matrix → Compare documents**, confirm the project and choose **Manuscript**. Add **Supplement** and **Response** as needed.
3. Mark papers that must appear in the main text as **Required** and choose **Issues only**. The flags are saved per project. This check reads recognizable Zotero citations in the selected documents without editing Word.

<details>
<summary>View the document comparison (Chinese interface)</summary>

![Chinese demonstration of two papers cited only in the response, with the first marked as required in the manuscript](docs/screenshots/manuscripts.png)

</details>

Both the first and last papers appear only in the response. Only the first is marked as required, so only that paper triggers a missing citation reminder. Check the source documents when links are broken, updates are delayed or several records share a DOI.

<a id="versions"></a>

### Compare revisions of the same manuscript

**Both drafts show five papers and eight mentions. Did the references change?** Replacements and changes in frequency can leave both totals unchanged. In **Settings → Zotero BridgeFlow → Word Cite → Word sidebar and citation overview**, enable **Compare citations across revisions**. It starts off. Disabling it retains saved versions.

1. Open **Citation versions** in the Word panel. Check the manuscript name. **Save synced** records the last synchronized list. **Verify & save** first reads Word citation fields and saves only if the items and counts agree. Both leave the document unchanged.
2. Name and save a version at each revision. Choose the earlier one under **From** and the later one under **To**, then click **Compare**. Changes to numbering, order or style alone do not count as additions or removals.
3. To check required papers, enable **Flag removed references marked as required** and choose the project after comparing. This option starts off and requires Workspace, the research workspace and document comparison.

<p align="center"><img src="docs/screenshots/word-versions-en-US.png" width="508" alt="Two simulated revisions with five papers and eight mentions each. One reference was removed, one added and one cited more often."></p>

One paper fell from two mentions to zero, another rose from zero to one, and a third from one to two. Use **Required** to review removed papers and possible replacements that need manual verification.

<details>
<summary>When is a missing citation uncertain?</summary>

- Both records must share a Word session and manuscript name. Check same-named copies yourself. When a path is available, it is compared in memory. Saved records omit full paths.
- Resolve pending sync, delayed updates or broken citations first. Check an empty comparison version before concluding that references were removed.
- Empty or reversed comparisons and comparisons without a project do not flag required removals. Check identifiers when a DOI maps to different items or one record changes DOI.
- Compare again after changing flags. Two snapshots cannot tell you when a requirement was added. Use [document comparison](#compare) to check a paper absent from both versions.

</details>

<a id="figures"></a>

## Find figures and save individual panels

In quick search, select **Find figure in main text or SI** and enter `Fig. S2`. If the open PDFs for that item have no match, confirm whether to inspect unopened local attachments of the same parent. Choose among candidates by filename and page. Use **Return to source page** in the destination tab to go back.

The additional search checks up to eight local PDFs, at most 80 MiB each and the first 200 pages per file. It neither downloads attachments nor runs OCR on scanned pages. Check the original if a file has changed, is missing or can only be located to the page.

1. Open **Figures & Tables** on the left of the PDF reader and bookmark the full figure. Browse the paper and its SI together, or use albums to compare figures across papers.
2. Open the full image in **Figure Library** and press **X**. Drag a corner or edge to resize, drag inside to move and Shift-drag to start a new selection.
3. Press **Enter** to save a separate PNG or **Esc** to exit. The original PDF and full figure remain intact. Removing an image from an album leaves it in the library.

<details>
<summary>View the panel selection (Chinese interface)</summary>

<p align="center"><img src="docs/screenshots/crop.png" width="662" alt="Chinese crop interface with the upper-left spectrum selected as Fig. 2a"></p>

</details>

<a id="palette"></a>

### Check a palette on spectra and scatter plots

Enable **Figures** and **Color Studio**. Extract representative colors from the full image and open the palette studio. Adjust them on the OKLab hue wheel. Check neighboring curves using offset spectra, scatter plots, grayscale and color vision simulations.

<details>
<summary>View the spectrum and scatter plot previews (Chinese interface)</summary>

![Palette preview in the Chinese interface with simulated spectra and scatter plots](docs/screenshots/palette.png)

</details>

The spectra preview uses up to six colors. The scatter plot and exports keep the full palette. Copy HEX codes, save a separate palette or export JSON and PNG swatches. The plots use simulated data for testing colors.

<a id="daily"></a>

## Daily Folder

Open the toolbar calendar to review a day’s papers. Automatic filing of new items and creation of empty collections on date clicks are off by default. Try one paper before enabling automatic filing or running a historical backfill. The **Go to Today’s Folder** command in quick search creates any missing collections.

Filing creates real Zotero collections in writable libraries and adds items, for example `Daily Folder / 2026 / 2026-12 / 2026-12-27`. It does not duplicate the PDF for each day. Read-only libraries and feeds cannot be written to.

<a id="modules"></a>

## Eight modules and their origins

BridgeFlow integrates tab management from [TabFlow](https://github.com/groele/Zotero-TabFlow), citation preview and lookup from [ViewFlow](https://github.com/groele/Zotero-ViewFlow), and Word citation tracking from [CiteFlow](https://github.com/groele/Zotero-CiteFlow). Enable each module separately. Connected actions appear when their dependencies are available.

| Module | Common tasks |
| --- | --- |
| [Workspace](src/domains/workspace/) | [Tabs, sessions and quick search](#workspace), [project evidence](#evidence) |
| [Visual & Notes](src/domains/visual-notes/) | [Gallery and board](#gallery), reading heatmaps, ratings, notes and annotation matrices |
| [Citations](src/domains/inspector/) | [CSL preview, copying and lookup](#lookup) |
| [Word Cite](src/domains/word-cite/) | [Insertion and statistics](#word), [revision comparison](#versions) |
| [Daily Folder](src/domains/daily-folder/) | [Calendar and date-based collections](#daily) |
| [PDF Reader](src/domains/pdf-reader/) | [Switch and compare PDFs](#pdf), margin notes, linked annotations and copies with wider margins |
| [Color Studio](src/domains/color-studio/) | [Extract, test and export colors](#palette) |
| [Figures](src/domains/images/) | [Figure index, library, albums and crops](#figures), project figures |

<a id="storage"></a>

## Data, privacy and recovery

Back up plugin data, your Zotero library and Word documents separately. Check the active directories under **Settings → Zotero BridgeFlow → Storage**. The default working folder is `bridgeflow-cache/` inside Zotero’s data directory.

| Data | Storage and effects |
| --- | --- |
| Brief notes and ratings | Sync to the `Extra` field is enabled by default for editable items. If the workspace data source is unavailable, notes can also fall back to `Extra`. Clearing local notes leaves already synced text in place. If clearing fails, check the notes and revision history before trying again. Ratings are local by default and can optionally write to `Extra` or star tags |
| Reading status | Changing status or dragging a card across status columns replaces the item’s status tag even with tag color sync disabled |
| Citation tags and keywords | The citation column displays status. By default, cited items receive the `/Citations` tag. You can turn this off in **Word Cite**. Adding keywords manually also edits items |
| Copied citation history | Defaults to 2,000 entries and 90 days. Optional in backups and excluded by default |
| Saved citation versions | Stored separately in `citations/word-versions.json`. Up to 128 versions, 10,000 items per version and 50,000 combined, subject to a file size limit. **Excluded from regular snapshots** |
| Figures and images | Regular snapshots include figure bookmarks. Use the separate Figure Library backup for originals, crops and albums. An album list alone cannot restore images |

**Before moving computers**, back up the library and attachments, Word files, BridgeFlow snapshots and Figure Library. To retain version records, close Zotero and copy the version archive separately. It contains manuscript and version names, session identifiers, timestamps, item identifiers, titles, DOIs and counts. Removing a version leaves Word and Zotero items unchanged. Older copies can remain in backups.

<details>
<summary>Automatic backups, restoration and older files</summary>

- By default, BridgeFlow checks every 24 hours and writes a snapshot if content changed. It retains 11 automatic snapshots. Manual and pre-restore copies are kept. On Windows the default is `D:\Zotero Flow\BridgeFlow`, with a local user folder fallback when drive D is unavailable. Check the actual location in settings. Backups are stored in plaintext.
- Snapshots cover saved workspaces, progress, notes, research records, ratings, figure bookmarks, linked annotations, ignored reminders and palettes. PDFs, covers and data from other plugins are excluded. Workspace backups over 32 MiB are verified in segments and require version 4.5.6 or later to restore. The file limit is 128 MiB.
- Choose a snapshot for the current profile, verify its SHA-256 and structure, then confirm. On the next startup, BridgeFlow protects existing files and restores listed data. It attempts rollback on failure. Separate module restores do not roll back as a group. Changing the folder does not move old snapshots.
- Writes to one file are queued. If a file has changed externally, a write fails or read-only protection is active, keep the files and check permissions and paths. Separate processes do not have an exclusive lock.

</details>

<a id="recovery"></a>

### Restore older research records

Before the first write in the new format, the plugin saves `research-data.before-capture.json` in `reading`. Later migrations keep a timestamped copy if snapshots differ. Unverified formats open read-only. Conflicting snapshots of the same annotation in the same project preserve the local record and report a conflict.

Before downgrading, close Zotero, copy the entire `reading` folder and restore the selected pre-migration snapshot as `research-data.json`. Keep the newer files as older snapshots omit later work.

<a id="faq"></a>

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The Word annotation matrix is missing | Confirm recognizable citations and enable Workspace, Word Cite, Visual & Notes, the annotation matrix and Word actions in quick search. Search for `> Word` again |
| A reminder persists after switching papers | The top card follows the selected item. Reminders may cover the whole draft. Select a title to locate it. Check strict mode for online-first articles. Ignore and restore individual fields as needed |
| Two drafts show the same counts | Check the [revision example](#versions). A new paper can replace a removed one without changing the total |
| A value I saw in a PDF is missing | Search covers project records. [Save evidence](#evidence) and verify the project, unit and equivalent-unit setting |
| The cover always shows page one | Check the PDF, abstract labels and cover source, then [choose a cover](#gallery). Online retrieval starts off |
| Missing images or versions after restoring | Check the [backup scope](#storage), the separate Figure Library backup and the version archive |

<a id="development"></a>

## Development and verification

Plugin version **6.1.3** · [Changelog](CHANGELOG.md) · [Release tests](docs/releases/v6.1.3.md) · [Report an issue](https://github.com/groele/Zotero-BridgeFlow/issues)

The [kernel](src/kernel/), [shared services](src/services/), [domains](src/domains/) and [bridges](src/bridges/) communicate through commands, ports and events. Dependent features disconnect before module shutdown. Queued writes are awaited on exit.

This release reduces work during reading ticks and PDF teardown, corrects reading time attribution and limits Word focus handling to document preferences. See the [upgrade notes](docs/releases/v6.1.3.md).

<details>
<summary>Build, test and verify the installer</summary>

Use Node.js 22.14 or later, PowerShell 7 and a local Zotero installation. The host contract check reads Zotero’s `omni.ja`. Word interactions and each platform’s UI require separate testing.

```powershell
npm ci
npm test
npm run build
pwsh -NoProfile -File scripts/build.ps1 -VerifyOnly
```

### Local build verification (`v6.1.3`)

Compare the SHA-256 of `dist/Zotero-BridgeFlow-6.1.3.xpi` with the [local checksum](#installation). The `-VerifyOnly` option checks the installer against the SHA-512 in `update.json`.

</details>

<a id="license"></a>

## License and credits

Zotero BridgeFlow is independently maintained under [AGPL-3.0-or-later](LICENSE). It has no official affiliation with Zotero, Microsoft or the upstream projects. TabFlow uses AGPL-3.0-or-later, ViewFlow uses Apache-2.0 and CiteFlow uses AGPL-3.0-only. Their original notices and license terms remain in effect.

See the [full list of upstream projects, authors, features and licenses](README.md#license). Thanks to the Zotero and CSL communities and the maintainers of TypeScript, esbuild, Valibot and zotero-types.
