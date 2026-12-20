// The public address plugin's part where a link would work only on this device (`PublicAddressParts`, at `invite` and
// `device`), for whoever may change the host names (Edit on the public address: an Admin of Pi): that a name a proxy or
// tunnel forwards to this Pi gives it an address other devices reach, with a link opening the public address's
// Settings, where it is added. Nothing for anyone else, or while what they read loads.

import { Link, Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { RowNote, useLinks, useMessages, useThing, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { PublicAddressKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The offer of a host name (see the file's head). */
export function HostNameOffer() {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <InPi pi={pi} />;
}

/** What the offer reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** The offer once Pi `pi` lists its public address, for a holder with Edit on it. */
function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useThings(pi, { kind: PublicAddressKind });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(PublicAddressKind, row)).find((id) => id !== undefined)
			: undefined;
	const held = useThing(PublicAddressKind, pi, thing, NO_READ);
	if (thing === undefined || held.kind !== "ready" || held.held.can.edit === undefined) return null;
	return (
		<Stack align="start" data-public-address-offer="" gap="xSmall">
			<RowNote>{t("offerHost")}</RowNote>
			<Link href={links.href({ kind: "thing", workspace: pi, thing }, SETTINGS)}>{t("offerOpen")}</Link>
		</Stack>
	);
}

/** The offer reads nothing of the public address: its ticks say whether the holder may add a name. */
const NO_READ = [] as const;

/** The Settings face, as a view host takes it. */
const SETTINGS = { kind: "settings" } as const;
