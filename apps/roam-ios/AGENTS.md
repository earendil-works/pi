# Pi Roam for iOS

Read [README.md](README.md) first.

- Run `scripts/mac-changes.sh` before you start and before a commit. It fails while a change of the Mac app is open.
- Review each open change. Bring over only what applies to a phone, then record the copy. See
  [Keep up with the Mac app](README.md#keep-up-with-the-mac-app).
- Give a new copy a line in `SOURCES.tsv`.
- Never change `apps/roam-mac` for this app, and never link to its files.
- Never copy, paste, or take a screenshot in a UI test. The simulator shares the Mac's clipboard.
