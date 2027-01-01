// Which message a subagent's tab reveals, as a plugin built with 1.12.0's contract says it: a page slot the contract no
// longer has (`SubagentAddress` is how a host says it now), read by the tab alone.

import type { EntryId } from "@earendil-works/pi-durable";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The message a tab reveals on `screen`; one slot per tab, keyed `<session>:<conversation>`. */
export const SubagentReveal = plugin("pi.subagents").pageSlot<
	{ readonly entry: EntryId; readonly screen: string } | undefined
>("reveal", { initial: undefined });
