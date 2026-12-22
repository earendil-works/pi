// The Radius plugin's parts where a link would work only on this device (`PublicAddressParts`), for an owner (remote
// access opens the Pi to its owner's Radius account): under an invite link, the offer of remote access (also the
// `RemoteAccessOffer` token's, wherever another plugin says something needs remote access); in "Sign in
// another device", while remote access is online, the Pi's page in Radius (`remoteStatus`' `url`, "Open in Radius") to
// open on the other device and sign in with Radius there (a one-time link can't go through the relay, and the Pi's own
// origin at the relay signs no one in outside Radius's page), else the same offer. The offer turns remote access on in
// place while the Pi is signed in and no lock from the config files fixes the switch (what it does, then Turn on remote
// access: the Radius thing's `setRemote`), says it connects once on, and otherwise links to Global → Radius, where the
// sign-in, the lock's words or the problem are. Nothing for anyone else, or while what they read loads.

import { Button, CopyButton, Input, Link, Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ErrorLine,
	RowNote,
	useAction,
	useLinks,
	useLockedFields,
	useMe,
	useMessages,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import type { ReactNode } from "react";
import styles from "./address-parts.module.css";
import { type AccountState, RadiusAccount, type RadiusAccountId, type RemoteStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";

/** Under an invite link that works only on this device, or where something needs remote access: an owner's offer. */
export function RemoteOffer() {
	return <InPi>{(at) => <Offer at={at} />}</InPi>;
}

/**
 * In "Sign in another device" while the Pi has no host name: for an owner, the Pi's page in Radius while remote access
 * is online, else the offer of remote access.
 */
export function RemoteDevicePart() {
	return <InPi>{(at) => <InRadius at={at} />}</InPi>;
}

/** Pi's Radius thing: where its Settings are, and the thing itself. */
type At = { readonly pi: WorkspaceId; readonly thing: RadiusAccountId };

/** `children` given Pi's Radius thing, for an owner once Pi lists it; nothing before or for anyone else. */
export function InPi({ children }: { readonly children: (at: At) => ReactNode }) {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing.
	const hold = useWorkspace(owner ? PI_WORKSPACE : undefined, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <Listed pi={pi}>{children}</Listed>;
}

/** What the parts read of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** `children` given Pi `pi`'s Radius thing, once Pi lists it. */
function Listed({ pi, children }: { readonly pi: WorkspaceId; readonly children: (at: At) => ReactNode }) {
	const listed = useThings(pi, { kind: RadiusAccount });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(RadiusAccount, row)).find((id) => id !== undefined)
			: undefined;
	return thing === undefined ? null : children({ pi, thing });
}

/** The Pi's page in Radius while remote access is online with one, else the offer of remote access. */
function InRadius({ at }: { readonly at: At }) {
	const remote = useRemote(at);
	if (remote === undefined) return null;
	const { status } = remote;
	return status.status === "online" && status.url !== null ? (
		<RadiusPage url={status.url} />
	) : (
		<Offered at={at} remote={remote} />
	);
}

/** The offer of remote access, once what it reads is there. */
function Offer({ at }: { readonly at: At }) {
	const remote = useRemote(at);
	return remote === undefined ? null : <Offered at={at} remote={remote} />;
}

/** What the parts read of remote access: the Radius thing's Manage, its sign-in and how remote access stands. */
type Remote = {
	readonly manage: Access<typeof RadiusAccount.contract, "manage">;
	readonly account: AccountState;
	readonly status: RemoteStatus;
	/** Whether the switch is the owner's to turn: no lock from the config files fixes it (and that is known). */
	readonly free: boolean;
};

/** Remote access on Pi's Radius thing as the parts read it (see `Remote`); `undefined` while it loads. */
function useRemote(at: At): Remote | undefined {
	const hold = useThing(RadiusAccount, at.pi, at.thing, NO_READ);
	const manage = hold.kind === "ready" ? hold.held.can.manage : undefined;
	const account = useWatch(manage?.account);
	const status = useWatch(manage?.remoteStatus);
	const locks = useLockedFields(RadiusAccount.name, at.thing);
	if (manage === undefined || account === undefined || status === undefined || locks === "loading") return undefined;
	return { manage, account, status, free: locks?.fields.has("remote") !== true };
}

/** The part reads the thing's members through Manage alone. */
const NO_READ = [] as const;

/** The Pi's page in Radius, `url`, to open on the other device: what to do there, the address, Copy, its QR code. */
function RadiusPage({ url }: { readonly url: string }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="start" data-radius-device-address="" gap="small">
			<RowNote>{t("remoteDeviceOpen")}</RowNote>
			<Input aria-label={t("remoteAddressLabel")} className={styles.url} readOnly value={url} />
			<CopyButton data-radius-device-copy="" value={url}>
				{t("copy")}
			</CopyButton>
			<QrCode label={t("remoteAddressQr")} text={url} />
		</Stack>
	);
}

/**
 * The offer of remote access (see the file's head): off and the owner's to turn, what it does and Turn on remote
 * access; connecting, a line saying so; else the link to Global → Radius.
 */
function Offered({ at, remote }: { readonly at: At; readonly remote: Remote }) {
	const { t } = useMessages(messages);
	const action = useAction(remote.manage);
	const { manage, account, status } = remote;
	if (status.status === "connecting")
		return <RowNote data={{ "data-radius-remote-connecting": "" }}>{t("remoteConnecting")}</RowNote>;
	if (status.status !== "off" || account.status !== "signedIn" || !remote.free) return <ToSettings at={at} />;
	return (
		<Stack align="start" data-radius-remote-turn-on="" gap="small">
			<RowNote>{t("remoteHint")}</RowNote>
			<Button
				data-radius-remote-on=""
				hierarchy="secondary"
				onClick={() => void action.run((ctx) => manage.setRemote({ on: true }, ctx))}
				pending={action.pending}
			>
				{t("turnOnRemote")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** The link opening Pi's Radius thing's Settings: the sign-in, a lock's words, or what keeps remote access offline. */
function ToSettings({ at }: { readonly at: At }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<Link
			data-radius-remote-offer=""
			href={links.href({ kind: "thing", workspace: at.pi, thing: at.thing }, SETTINGS)}
		>
			{t("turnOnRemote")}
		</Link>
	);
}
