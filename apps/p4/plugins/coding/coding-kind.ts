// The Coding workspace kind on the server (`p4.coding.coding`, target §8): its `making` answers what a
// Coding comes with, made in its own commit: the tools plugin's coding tools, fixed (every session's agent below gets
// read, write, edit and bash unless a nearer coding tools thing, a Hide or a ✕ says otherwise), and the prompt
// plugin's "Base instructions", empty, a starter thing people write in or delete (every session's agent below gets its
// text). Its fixed subagents come with their kind (ERNDL-1266): a thing whose kind isn't registered refuses the make.

import { CodingToolsKind, type FacetHost, InstructionsKind, type P4Principal } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { Coding } from "./contract.ts";

/** Serves the Coding workspace kind on `host`. */
export function serveCoding(host: FacetHost<P4Principal>): void {
	workspaceServer(host, Coding, {
		making: async () => ({
			things: [
				{ kind: CodingToolsKind, name: "Coding tools", input: {}, fixed: true },
				{ kind: InstructionsKind, name: "Base instructions", input: {}, fixed: false },
			],
		}),
	});
}
