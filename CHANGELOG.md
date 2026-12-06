## v1.6.0 - 2026-12-06

### Added
- **Margin `[[` Wiki-Link Picker 2.0**: Cursor-aware query extraction, live multi-token fuzzy filtering, keyboard navigation (`↑`/`↓`/`Tab` relation cycle/`Enter`/`Esc`), and mid-comment safe replacement.
- **Unified Quote + In-Text Citation Copy (`❝`)**: Copies formatted quote/comment with auto-merged CSL in-text citation and page label (normal rich/plain text or `Shift+Click` Markdown blockquote) across margin cards, Notes Hub, and Annotation Matrix.
- **Minimap Viewport Indicator & Click-to-Scrub**: Live scroll-synced viewport thumb, click-anywhere page jump, color-semantic rank (`i/N`), and right-click same-color annotation cycling.
- **Hub & Matrix × Word Synergy**: Matrix cell hover jump-to-PDF (`↗`) & quote-with-citation (`❝`), live Word `[N]` badges & cited/uncited row filtering, Hub `Word Cited` & `Active Group` scopes, inline annotation comment editing, relation-type filtering (`Supports`/`Contradicts`/`Explains`), and one-click Cite in Word.
- **Word Panel Uncited Group Insert & Group Matrix**: Dedicated "Insert Uncited Only" action and one-click group Annotation Matrix button in the Word Cite inspector card.
- **Spotlight 2.0**: `@` cross-tab annotation/brief-note search with direct PDF page jump, `#` tag/status/color filtering, MRU default ordering for rapid two-paper switching, `Ctrl+Enter` (Word insert) & `Alt+Enter` (CSL copy) secondary actions, and `<mark>` match highlighting.
- **PDF Side Preview Lock & Open-Tab Picker**: Lock current preview PDF across main tab switches (`🔒`) and compare against any open reader tab from a compact selector.
- **Figure Pin Zoom & Cross-Tab Floating Mode**: `−`/`+` and `Ctrl+Wheel` zoom controls plus one-click cross-tab floating mount (`⇪`) to keep figures/tables visible while reading other papers.
- **CSL Preview Inline Style Switcher**: Compact style dropdown (Follow QuickCopy, recent 5 styles, installed styles) and `A−`/`A+` font stepper directly inside the CSL Preview pane.
- **Reverse Lookup 2.0**: Multi-line batch reference lookup (with one-click Select Matched & Batch Insert to Word) and external DOI/arXiv launch/copy fallback when a reference is not yet in the library.
- **Gallery/Kanban × Word & Multi-Select Bar**: `Word Cited` Kanban grouping, card `W[N]` citation badges, and floating multi-select batch bar (Open as Group, Comparison Matrix, Insert to Word).

### Changed
- Completed full `zh-CN` ↔ `en-US` runtime localization across Workspace Hub, Tab Context Menu, Vertical Sidebar, Annotation Matrix, and PDF Compare controls, and expanded Architecture Guard #20 to prevent future regressions.
- Added workspace reading insights summary strip in Workspace Hub.

### Verification
`npm test` passed with 245 Node tests, 21 architecture guards (all files ≤ 360 lines, zero new `as any`), and 6/6 Zotero 10.0.10 host contract checks.

## v1.5.1 - 2026-12-05

- Paginate citation lookup results and restore the focused candidate when returning to the list.
- Attach main windows once after a domain completes startup and clean up partially started domains.
- Keep registered reading statuses available across collections and invalidate status cache entries by item ID.

## v1.5.0 - 2026-12-04

### Added
- Add DOI reverse lookup to Word citation insertion with a completion receipt.
- Adopt custom reading-status tags per library and track native color ownership.

### Changed
- Bound and cancel batched reverse-lookup work for large libraries.
- Route PDF, notes, and annotation-matrix item opening through shared workspace behavior.
- Show stable, accessible Spotlight results and handle rapid Enter input.

### Fixed
- Preserve user-owned Zotero tag colors when disabling native status colors.
- Wait for rating, reminder, and citation-history storage results and report failures.
- Keep gallery callbacks and Word-dependent preferences within their active lifecycle and platform.

### Compatibility
Backward compatible; existing citation history and reading-status tags remain readable.

### Verification
`npm test` passed with 219 Node tests, 21 architecture guards, and 6 Zotero 10.0.8 host contract checks. A Zotero 10.0.8 and Word 16.0 round-trip verified a saved and reopened native CSL citation field.
