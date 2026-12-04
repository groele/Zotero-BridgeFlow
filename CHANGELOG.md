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
