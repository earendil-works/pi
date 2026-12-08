// Where pages load mermaid from: the diagram renderer of Markdown's ```mermaid blocks (src/web/Mermaid.tsx), too large
// for the base bundle, a file of its own that the server serves from @mermaid-js/tiny (src/hosts/web.ts). Named by the
// package's version, so a page keeps it cached until the dependency changes.
import tiny from "@mermaid-js/tiny/package.json" with { type: "json" };

/** The path of the mermaid script (a classic script defining `globalThis.mermaid`), under the web surface's prefix. */
export const MERMAID_SCRIPT = `/_chord/web/mermaid-${tiny.version}.js`;
