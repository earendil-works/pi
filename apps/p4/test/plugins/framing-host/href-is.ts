// A link site's test waits for a link's `href` under the framing host stand-in's base (test code, not part of the
// plugin's facet): only the expected `href` ends the wait. A component's first render draws without the base, and a
// change of base lands a render later, so an earlier `href` is never final; the case's timeout is the guard.

import { eventually } from "../../until.ts";

/**
 * Waits until `read` answers `expected`. A case that timed out prints `what` with the last `href` read among the waits
 * it began.
 */
export async function hrefIs(read: () => Promise<string | null>, expected: string, what: string): Promise<void> {
	let seen = "nothing read";
	await eventually(async () => {
		let found: string | null;
		try {
			found = await read();
		} catch (error) {
			// The case's end cuts off a read under way: the message still names the rule and the last href.
			throw new Error(`${what}: last ${seen}, not ${JSON.stringify(expected)} (${String(error)})`);
		}
		seen = JSON.stringify(found);
		if (found !== expected) throw new Error(`${what}: ${seen}, not ${JSON.stringify(expected)}`);
	});
}
