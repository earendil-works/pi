// models-metadata extension for Pi: the grammar-aware oracle for a /models response.
//
// A listing item may carry `describedby` (OCI content descriptors). The descriptor's mediaType says
// what it points at: an Arazzo profile or a facts document. This extension validates a facts
// document or a listing item against the models-metadata grammar and reports warnings only: a key
// outside the spec is warned about, the document is unchanged, nothing throws.
//
// Install: copy this file and grammar.v0.paths.tsv into ~/.pi/agent/extensions/models-metadata/.
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Grammar } from "./oracle.ts";

const grammar = new Grammar(readFileSync(new URL("./grammar.v0.paths.tsv", import.meta.url), "utf8"));

function loadDocument(params: { document?: string; path?: string }): unknown {
  try {
    if (params.document?.trim()) return JSON.parse(params.document);
    if (params.path?.trim()) return JSON.parse(readFileSync(params.path, "utf8"));
  } catch (error) {
    return (error as Error).message;
  }
  return "pass document (JSON text) or path (a file)";
}

export default function modelsMetadata(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "models_metadata",
    label: "Models metadata",
    description:
      "Validate a facts document or a /models listing item against the models-metadata grammar. Returns warnings for keys outside the spec; never throws on the document.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("validate_facts"), Type.Literal("validate_listing"), Type.Literal("grammar")], {
        description: "validate_facts: one facts document. validate_listing: one listing item (only describedby). grammar: the known paths.",
      }),
      document: Type.Optional(Type.String({ description: "The JSON document to check." })),
      path: Type.Optional(Type.String({ description: "A file holding the document, used when document is absent." })),
      section: Type.Optional(Type.String({ description: "For action=grammar: list only this section's paths." })),
    }),
    async execute(_toolCallId, params) {
      if (params.action === "grammar") {
        const paths = [...grammar.paths.keys()].filter((p) => p.startsWith(params.section ?? "")).sort();
        return { content: [{ type: "text" as const, text: JSON.stringify({ count: paths.length, paths }, null, 1) }], details: {} };
      }
      const document = loadDocument(params);
      const warnings =
        params.action === "validate_listing"
          ? listingItems(document).flatMap((item) => grammar.checkListingItem(item))
          : grammar.check(document);
      return { content: [{ type: "text" as const, text: JSON.stringify({ warnings, warning_count: warnings.length }, null, 1) }], details: {} };
    },
  });

  pi.registerCommand("models-metadata", {
    description: "Check a facts document or listing item against the models-metadata grammar",
    handler: async (args, ctx) => {
      const path = args.trim();
      if (!path) {
        ctx.ui.notify("usage: /models-metadata <file.json>", "info");
        return;
      }
      const document = loadDocument({ path });
      const warnings = Array.isArray((document as { data?: unknown }).data)
        ? listingItems(document).flatMap((item) => grammar.checkListingItem(item))
        : grammar.check(document);
      ctx.ui.notify(warnings.length === 0 ? "inside the grammar" : warnings.map((w) => `${w.path}: ${w.message}`).join("\n"), warnings.length === 0 ? "info" : "warning");
    },
  });
}

function listingItems(document: unknown): unknown[] {
  const data = (document as { data?: unknown }).data;
  return Array.isArray(data) ? data : [document];
}
