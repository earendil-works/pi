// The bash approvals plugin's contract. Data only: every facet imports it.
//
// - `RulesKind` (`acme.approvals.rules`): a rules text (`rules.ts` says its form). A thing at a place applies to every
//   session below it; with several, each must allow a command (the strictest verdict wins). Admins of a place make and
//   edit, disable, move and delete one; people and agents read it (the gate decides by those the agents hold). A closed
//   place gets none from above: make one there.
// - `BashApproval` (`acme.approvals.bash`): the request a person answers on its card or in the Inbox: run this
//   command, yes or no. Raised by the gate from the call it parks, so its card shows under that call; `notice: false`:
//   its settlement wakes the parked call (`RequestSettled`) instead of starting a turn.

import { admin, bool, method, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { approvalsPlugin } from "./plugin.ts";

/** A rules text: at most 20,000 characters. */
export const RulesText = str({ max: 20_000 });

/** The bash rules: a text, read by people and agents, set by people with Edit (Admin). */
export const RulesKind = approvalsPlugin.thing("rules", {
	version: 1,
	make: { atLeast: admin },
	// Whoever may not write the rules may not take them away: without it an agent (Editor of its own session) deletes a
	// session's rules, and with them the gate on its bash calls.
	placeAtLeast: admin,
	state: { rules: str() },
	methods: {
		/** Replaces the rules text. */
		setRules: method(obj({ rules: RulesText })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["rules"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setRules"], atLeast: admin },
	},
	input: obj({ rules: opt(RulesText) }),
});

/** Run `command`? A person in the session (Participant or above) answers; the first answer settles it. */
export const BashApproval = approvalsPlugin.request("bash", {
	version: 1,
	input: obj({ command: str({ max: 20_000 }), because: str({ max: 400 }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	// Raised by the session's agents, from the call the gate parks: its card shows under that call.
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself (`RequestSettled`): no status entry, so no turn of its own.
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ command }) => `Run: ${command}`,
	waiting: "Waiting for a person to approve the command",
});
