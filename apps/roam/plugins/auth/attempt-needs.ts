// What a sign-in attempt needs of the person on the page (`attemptNeeds`): one rule for the sign-in form and the sign-in
// press. A question is asked in place, except a pasted code that is only the fallback of a wait in the browser that
// comes back by itself: that one waits under "Doesn't work?" with the choice's other ways. Off the default way (one the
// person or "Doesn't work?" picked) the pasted code is the step itself; so is the return address where this browser
// can't reach it.

import { reachesReturn } from "./browser-return.ts";
import type { Attempt, Chose, Prompt } from "./contract.ts";

/** What the attempt needs of the person (see the file's head). */
export type AttemptNeeds = {
	/** The question asked in place among the steps, if any. */
	readonly asking: Prompt | null;
	/** The host of the return address this browser can't reach, asked to be pasted in place. */
	readonly unreachable: string | undefined;
	/** The pasted-code fallback offered under "Doesn't work?", while the flow asks one. */
	readonly paste: Extract<Prompt, { readonly type: "manual_code" }> | undefined;
	/** The choice's other ways, offered under "Doesn't work?". */
	readonly others: Chose["others"];
	/** Whether "Doesn't work?" is offered: a wait in the browser on the default way with a paste or another way. */
	readonly offersHelp: boolean;
};

/** What `attempt` needs of the person on a page at origin `page` (see the file's head). */
export function attemptNeeds(attempt: Attempt | undefined, page: string): AttemptNeeds {
	if (attempt?.status !== "working") return NOTHING;
	const asked = attempt.prompt;
	const waiting = attempt.notices.some((notice) => notice.type === "auth_url");
	const ours = attempt.chose ?? undefined;
	const offDefault = ours !== undefined && ours.option !== ours.default;
	const pasted = asked?.type === "manual_code" ? asked : undefined;
	const address = waiting ? pasted?.returnTo : undefined;
	const stranded = address !== undefined && !reachesReturn(address, page) ? address : undefined;
	const paste = pasted !== undefined && !offDefault && stranded === undefined ? pasted : undefined;
	const others = ours?.others ?? [];
	return {
		asking: paste !== undefined ? null : asked,
		unreachable: stranded === undefined ? undefined : new URL(stranded).host,
		paste,
		others,
		offersHelp: waiting && !offDefault && (paste !== undefined || others.length > 0),
	};
}

const NOTHING: AttemptNeeds = { asking: null, unreachable: undefined, paste: undefined, others: [], offersHelp: false };
