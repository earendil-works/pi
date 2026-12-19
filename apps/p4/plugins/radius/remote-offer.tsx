// The Radius plugin's offer of a public address (`PublicAddressSetup`): under an invite link that works only on this
// device, an owner's link opening Global → Radius, where remote access is turned on (after a sign-in, when the Pi has
// none): a link, not a row, as the sheet centres the made link's block. Nothing for anyone else, or while Pi or its
// Radius thing loads.

import { Link } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { useLinks, useMe, useMessages, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";

/** The offer: see the file's head. */
export function RemoteOffer() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing.
	const hold = useWorkspace(owner ? PI_WORKSPACE : undefined, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <InPi pi={pi} />;
}

/** The offer's link once Pi `pi` lists its Radius thing. */
function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useThings(pi, { kind: RadiusAccount });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(RadiusAccount, row)).find((id) => id !== undefined)
			: undefined;
	if (thing === undefined) return null;
	return (
		<Link data-radius-remote-offer="" href={links.href({ kind: "thing", workspace: pi, thing }, SETTINGS)}>
			{t("turnOnRemote")}
		</Link>
	);
}

/** What the offer reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;
