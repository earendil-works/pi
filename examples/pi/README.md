# Pi extension: models-metadata

- Upstream: `earendil-works/pi`, tip `23b223a` (main).
- Deliverable: `models-metadata.ts` plus `oracle.ts` and `grammar.v0.paths.tsv`, copied into
  `~/.pi/agent/extensions/models-metadata/`.
- Integration point: `pi.registerTool` and `pi.registerCommand` from the extension API
  (`packages/coding-agent/docs/extensions.md`).
- Behavior: tool `models_metadata` with `action=validate_facts|validate_listing|grammar`; command
  `/models-metadata <file>` prints the same warnings. Only `describedby` is checked on a listing
  item; warnings never stop the session.
- Verification: `bun build --no-bundle` transpiles the extension. No type-check was run because the
  pi checkout has no `node_modules`; the imports (`@earendil-works/pi-coding-agent`, `typebox`) are
  the ones the extension docs use.

- Draft PR: https://github.com/earendil-works/pi/pull/12808
