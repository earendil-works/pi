// A session's inputs from server code (`SessionInputs`), served on its worker for the server alone: each placed
// through the harness's one way to start work (`OpenHarness.submit`), so a page's send or a webhook's news waits for
// the harness as a person's message does, carries its author's sender block, and is refused once the session's work
// ended. The server's caller decided its author: this object admits no one else.

import {
	type Admission,
	type Admit,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import { type DrawnEntry, type InputAuthor, SessionInputs } from "./contract.ts";
import { SessionHarness } from "./contract.worker.ts";

/** Serves `SessionInputs` on a session's worker `host`. */
export function serveInputs(host: FacetHost<P4Principal>): void {
	host.serve(
		SessionInputs,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				submit: async ({ conversation, text, author, entry, requestId, whenBusy }, ctx) => {
					// The harness may still be opening (a worker this call just started): the call waits for it.
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const input = {
						text,
						// By its author: two plugins' own ids never take each other's place.
						requestId: `inputs:${authorKey(author)}:${requestId}`,
						author,
						...(whenBusy === undefined ? {} : { whenBusy }),
					};
					// Cast: the entry's data came through the schema's `unknown`, which is JSON on the wire.
					await open.submit(
						conversation,
						entry === undefined ? input : { ...input, entry: entry as DrawnEntry },
						ctx,
					);
					return null;
				},
			};
		},
		{ admit: serverOnly },
	);
}

const SERVER: Admission<Record<string, never>> = allow({});

const NOT_SERVER: Admission<never> = deny("harness: a session's inputs from server code take the server only");

/** `SessionInputs`' admission: the server, which decided each input's author; never a person or a worker. */
const serverOnly: Admit<typeof SessionInputs, P4Principal> = (_params, principal) =>
	constant(principal.kind === "server" ? SERVER : NOT_SERVER);

/** Who sent an input, as its request ids are scoped: the person, the session, the conversation or the plugin. */
function authorKey(author: InputAuthor): string {
	switch (author.kind) {
		case "person":
			return `person:${author.person}`;
		case "agent":
			return `agent:${author.session}`;
		case "subagent":
		case "conversation":
			return `conversation:${author.conversation}`;
		case "plugin":
			return `plugin:${author.plugin}`;
	}
}
