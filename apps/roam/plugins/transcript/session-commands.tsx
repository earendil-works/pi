// `SessionCommands`' implementation (target §21, "Commands and keys"): in a session view with a side area, every side
// entry's command menu handlers (`sidePart`'s `commands`: the files' Browse files, the terminals' Open terminal and New
// terminal), mounted with the area's opener in the host's command scope, so they act on the view around the focus.
// Nothing outside an area (`useSessionSide()` none: the session's own view, a hosted view).

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SessionCommandsProps, SessionParts, useSessionSide } from "./contract.web.ts";

/** The side entries' commands of one view (see the file's head). */
export function SessionCommandsView({ session, conversation }: SessionCommandsProps) {
	const side = useSessionSide();
	const parts = useRegistry(SessionParts);
	if (side === undefined || parts === undefined) return null;
	return parts.map((part) => {
		if (part.slot !== "side" || part.commands === undefined) return null;
		const Commands = part.commands;
		return <Commands conversation={conversation} key={part.part} session={session} side={side} />;
	});
}
