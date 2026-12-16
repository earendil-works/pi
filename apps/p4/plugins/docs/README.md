# Docs

Tells every agent what Pi and Pi Roam are, and lets it read Pi Roam's docs and every plugin's on demand.

Each request carries one short `identity` section: what the agent is, where it runs, and that the docs answer
questions about Pi Roam. The rest costs nothing until it is read. Code mode lists the `docs` namespace in one line;
`api("docs")` explains it; `docs__list` lists the docs with their titles, summaries and sizes; `docs__read` reads one
whole, a section of it, a part of either, or its outline.

## The docs

- `pi:<topic>`: Pi Roam's own, shipped with it (`SHIPPED_DOCS` in the base): the overview `pi:pi-roam`, the plugin
  guides and the references. `pi:target-api`, `pi:things` and `pi:sessions` are read by section.
- A plugin's `README.md` is its name (`pi.markdown-documents`), each of its `docs/<topic>.md` is `<name>:<topic>`.

Each doc starts with a `# Title` line and one short paragraph: the listing shows that paragraph as the doc's summary,
so it says what the doc answers. A section is read by its key from the outline (`h1`, `h2`, ...) or its heading's
text; a long text comes in parts of at most 30,000 characters, which joined are the text exactly.
