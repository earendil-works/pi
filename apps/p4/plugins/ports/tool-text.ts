// What the agents' port forward tools tell the model (`agent-tools.ts`): a forward in one line (its port, name,
// addresses, how it was opened), a machine's forwards a line each with whether it can forward now. English, for the
// model.

import type { Forward, MachineForwards, Opened } from "./contract.ts";

/** `forward` in one line. */
export function forwardText(forward: Forward): string {
	const name = forward.name === "" ? "" : ` (${forward.name})`;
	const url = forward.url ?? "address not known yet";
	const open = forward.public ? `; public: ${forward.publicUrl ?? "address not known yet"}` : "; private to the owner";
	return `Port ${forward.port}${name}: ${url}${open}; ${openedText(forward.opened)}.`;
}

/** A machine's forwards, a line each, after whether it can forward now. */
export function forwardsText(machine: MachineForwards): string {
	const lines = machine.forwards.map(forwardText);
	const status =
		machine.status.kind === "ready"
			? "The machine can forward ports."
			: machine.status.kind === "none"
				? "The machine can't forward ports."
				: `The machine can't forward ports now: ${machine.status.problem.details}.`;
	return [status, ...(lines.length === 0 ? ["No ports forwarded."] : lines)].join("\n");
}

/** How a forward was opened, for the model. */
function openedText(opened: Opened | null): string {
	if (opened === null) return "not opened by this Pi";
	return opened.kind === "person" ? "opened by a person" : `opened by the agents of session ${opened.session}`;
}
