// The worker sleep probe's server facet: the mailbox, one request per gated call's key, kept in memory on the server
// (it outlives the workers, not the server; a real inbox stores its requests).
// roam-test: keeps state (each session's mailbox; `src/api/v1/testing/kept-servers.ts`)

import { allow, constant, defineFacet, deny, type SessionId } from "@earendil-works/pi-roam/v1";
import { Mailbox } from "./contract.ts";

type Request = { request: string; closed: boolean; raises: number };

export default defineFacet((host) => {
	// Task ids belong to a session, and start again at the same number in another.
	const mailboxes = new Map<SessionId, Map<string, Request>>();
	const mailbox = (session: SessionId) => {
		let requests = mailboxes.get(session);
		if (requests === undefined) {
			requests = new Map();
			mailboxes.set(session, requests);
		}
		return requests;
	};
	host.serve(
		Mailbox,
		(_params, principal) => ({
			raise: async (key) => {
				if (principal.kind !== "worker") throw new Error("only workers raise requests");
				const requests = mailbox(principal.session);
				let row = requests.get(key);
				if (row === undefined) {
					row = { request: `r${requests.size + 1}`, closed: false, raises: 0 };
					requests.set(key, row);
				}
				row.raises++;
				return row.request;
			},
			close: async (key) => {
				if (principal.kind !== "worker") throw new Error("only workers withdraw requests");
				const row = mailbox(principal.session).get(key);
				if (row !== undefined) row.closed = true;
				return null;
			},
			requests: async (session) => JSON.stringify([...mailbox(session)]),
		}),
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "server" || principal.kind === "worker"
						? allow({})
						: deny("mailbox: the server and workers only"),
				),
		},
	);
});
