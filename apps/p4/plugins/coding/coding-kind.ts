// The Coding workspace kind on the server (`@earendil-works/p4-coding.coding`, target §8): its `making` answers what a
// Coding comes with, made in its own commit: the tools plugin's coding tools, fixed (every session's agent below gets
// read, write, edit and bash unless a nearer coding tools thing, a Hide or a ✕ says otherwise). Its fixed subagents
// come with their kind (ERNDL-1266): a fixed thing whose kind isn't registered refuses the make.

import { CodingToolsKind, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { Coding } from "./contract.ts";

/** Serves the Coding workspace kind on `host`. */
export function serveCoding(host: FacetHost<P4Principal>): void {
	workspaceServer(host, Coding, {
		making: async () => ({
			things: [{ kind: CodingToolsKind, name: "Coding tools", input: {}, fixed: true }],
		}),
	});
}
