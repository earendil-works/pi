// The Radius plugin's parts where a link would work only on this device (`PublicAddressParts`), for an owner (remote
// access opens the Pi to its owner's Radius account): under an invite link, a link opening Global → Radius, where remote
// access is turned on (after a sign-in, when the Pi has none); in "Sign in another device", while remote access is
// online, the Pi's page in Radius (`remoteStatus`' `url`, "Open in Radius") to open on the other device and sign in
// with Radius there (a one-time link can't go through the relay, and the Pi's own origin at the relay signs no one in
// outside Radius's page), else the same link. Nothing for anyone else, or while what they read loads.

import { ButtonLink, CopyButton, Input, Link, Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	LinkBase,
	RowNote,
	useLinks,
	useMe,
	useMessages,
	useNarrowViewport,
	useRegistry,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { HostKeepsSignIn, TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { QrCode } from "@earendil-works/p4/v1/web/things";
import type { ReactNode } from "react";
import styles from "./address-parts.module.css";
import { RadiusAccount, type RadiusAccountId } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";

/** The owner's Pi name beside the app's controls. Native switchers supply their own name. */
export function PiName() {
	const narrow = useNarrowViewport();
	const native = useRegistry(HostKeepsSignIn);
	const framed = useRegistry(LinkBase) != null;
	if (narrow || (native && !framed)) return null;
	return <InPi>{(at) => <NameLink at={at} framed={framed} />}</InPi>;
}

/** As in Settings, only the owner can read the device name. In an ordinary browser show only an explicit name. */
function NameLink({ at, framed }: { readonly at: At; readonly framed: boolean }) {
	const links = useLinks();
	const hold = useThing(RadiusAccount, at.pi, at.thing, NO_READ);
	const name = useWatch(hold.kind === "ready" ? hold.held.can.manage?.remoteName : undefined);
	const label = name?.chosen ?? (framed ? name?.device : undefined);
	if (!label) return null;
	return (
		<TitleBarItem>
			<ButtonLink
				data-pi-name=""
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "thing", workspace: at.pi, thing: at.thing }, SETTINGS)}
			>
				<span className={styles.name} title={label}>
					{label}
				</span>
			</ButtonLink>
		</TitleBarItem>
	);
}

/** Under an invite link that works only on this device: an owner's link to turning remote access on. */
export function RemoteOffer() {
	return <InPi>{(at) => <ToSettings at={at} />}</InPi>;
}

/**
 * In "Sign in another device" while the Pi has no host name: for an owner, the Pi's page in Radius while remote access
 * is online, else the link to turning it on.
 */
export function RemoteDevicePart() {
	return <InPi>{(at) => <InRadius at={at} />}</InPi>;
}

/** Pi's Radius thing: where its Settings are, and the thing itself. */
type At = { readonly pi: WorkspaceId; readonly thing: RadiusAccountId };

/** `children` given Pi's Radius thing, for an owner once Pi lists it; nothing before or for anyone else. */
function InPi({ children }: { readonly children: (at: At) => ReactNode }) {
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

/** The Pi's page in Radius while remote access is online with one, else the link to turning it on. */
function InRadius({ at }: { readonly at: At }) {
	const hold = useThing(RadiusAccount, at.pi, at.thing, NO_READ);
	const status = useWatch(hold.kind === "ready" ? hold.held.can.manage?.remoteStatus : undefined);
	if (status === undefined) return null;
	return status.status === "online" && status.url !== null ? <RadiusPage url={status.url} /> : <ToSettings at={at} />;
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

/** The link opening Pi's Radius thing's Settings, where remote access is turned on. */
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
