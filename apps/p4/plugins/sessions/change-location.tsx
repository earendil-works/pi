// The command menu's Change location… (target §21, "Commands and keys"), handled by the holder of a location it can
// change, which renders `LocationCommand` (`LocationCommandView`) in its command scope: a session's composer for its
// conversation, with Configure on the session's agent thing (a pick moves the conversation through `moveLocation`, the
// main one's taking the session's default with it, as the header's folder picker), and the start screen for the session
// about to start (a pick sets its location choice there, a new scratch folder among them, as its pill does). It answers the location page
// (`location-page.tsx`), as the pill opens it; Change default location… (`defaults-commands.tsx`) answers it over the
// session defaults' location. A page draws inside the menu, from the node its handler answered: it gets the holder as
// it was then.

import type { FacetSelf, SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type Command, command, FolderIcon, useAction, useCommand } from "@earendil-works/p4/v1/web";
import type { LocationCommandProps } from "./contract.web.ts";
import { useConversationLocation } from "./conversation-location.ts";
import { type Holder, locationPage } from "./location-page.tsx";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { useSessionAgent } from "./session-agent.ts";

/** Change location…: the location page. */
export const ChangeLocation: Command = {
	id: sessionsPlugin.id("change-location"),
	title: messages.message("changeLocation"),
	icon: FolderIcon,
};

/** Declares Change location… from the sessions plugin's web facet. */
export function locationCommand(self: FacetSelf): void {
	command(self, ChangeLocation);
}

/** `LocationCommand`'s implementation: the handler of a conversation's location or the start screen's. */
export function LocationCommandView(props: LocationCommandProps) {
	return props.kind === "start" ? (
		<StartLocation
			holder={{ takes: "choice", workspace: props.workspace, value: props.value, onChange: props.onChange }}
		/>
	) : (
		<ConversationLocation conversation={props.conversation} session={props.session} />
	);
}

/** The start screen's location: its handler, always. */
function StartLocation({ holder }: { readonly holder: Holder }) {
	useCommand(ChangeLocation, () => locationPage(holder));
	return null;
}

/** What Configure gives on the session's agent thing: no member read (the location is `useConversationLocation`'s). */
const NO_READ = [] as const;

/** A conversation's location, moved with Configure: the handler while it is known and the reader has Configure. */
function ConversationLocation({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const where = useConversationLocation(session, conversation);
	const agent = useSessionAgent(session, NO_READ);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const action = useAction(configure);
	const value = where.kind === "ready" ? where.chosen : undefined;
	useCommand(
		ChangeLocation,
		configure === undefined || value === undefined
			? undefined
			: () =>
					locationPage({
						takes: "folder",
						workspace: session,
						value,
						nullIsHome: true,
						onChange: (location) => action.run((ctx) => configure.moveLocation({ conversation, location }, ctx)),
					}),
	);
	return null;
}
