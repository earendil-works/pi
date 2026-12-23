// The base probe on the server: serves `Counter`, counting the objects it makes per id.
// roam-test: keeps state (how often it was made; `src/api/v1/testing/kept-servers.ts`)

import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { Counter } from "./contract.ts";

export default defineFacet((host) => {
	const made = new Map<string, number>();
	host.serve(Counter, ({ id }) => {
		const count = (made.get(id) ?? 0) + 1;
		made.set(id, count);
		return { made: constant(count) };
	});
});
