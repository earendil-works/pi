// The worker sleep probe's server facet: the mailbox, one request per gated call's key, kept in memory on the server
// (it outlives the workers, not the server; a real inbox stores its requests).

import { allow, constant, defineFacet, deny } from "@earendil-works/p4/v1";
import { Mailbox } from "./contract.ts";

type Request = { request: string; closed: boolean; raises: number };

export default defineFacet((host) => {
	const requests = new Map<string, Request>();
	host.serve(
		Mailbox,
		() => ({
			raise: async (key) => {
				let row = requests.get(key);
				if (row === undefined) {
					row = { request: `r${requests.size + 1}`, closed: false, raises: 0 };
					requests.set(key, row);
				}
				row.raises++;
				return row.request;
			},
			close: async (key) => {
				const row = requests.get(key);
				if (row !== undefined) row.closed = true;
				return null;
			},
			requests: async () => JSON.stringify([...requests]),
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
