// The Radius plugin's parts where a link would work only on this device (`PublicAddressParts`), for an owner (remote
// access opens the Pi to its owner's Radius account): under an invite link, a link opening Global → Radius, where remote
// access is turned on (after a sign-in, when the Pi has none); in "Sign in another device", while remote access gives
// the Pi its Radius address, that address to open on the other device and sign in with Radius there (a one-time link
// can't go through the relay), else the same link. Nothing for anyone else, or while what they read loads.

import { CopyButton, Input, Link, Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, PublicOrigin, type WorkspaceId } from "@earendil-works/p4/v1";
import { RowNote, useHeld, useLinks, useMe, useMessages, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { QrCode } from "@earendil-works/p4/v1/web/things";
import styles from "./address-parts.module.css";
import { RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { SETTINGS } from "./own.ts";

/** Under an invite link that works only on this device: an owner's link to turning on remote access. */
export function RemoteOffer() {
	const owner = useOwner();
	return owner ? <ToSettings /> : null;
}

/**
 * In "Sign in another device" while the Pi has no host name: for an owner, the Pi's Radius address while remote access
 * gives it one, else the link to turning it on.
 */
export function RemoteDevicePart() {
	const owner = useOwner();
	// Held for an owner only: anyone else holds nothing.
	const hold = useHeld(PublicOrigin, owner ? {} : undefined, RELAY);
	if (!owner || hold.kind !== "ready") return null;
	const { relay } = hold.held.data;
	return relay === null ? <ToSettings /> : <RadiusAddress origin={relay} />;
}

/** What the device part reads of the Pi's public origins: the relay's. */
const RELAY = ["relay"] as const;

/** Whether the person on the page is an owner of this Pi. */
function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** The Pi's address at Radius, `origin`, to open on the other device: what to do there, the address, Copy, QR code. */
function RadiusAddress({ origin }: { readonly origin: string }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="start" data-radius-device-address="" gap="small">
			<RowNote>{t("remoteDeviceOpen")}</RowNote>
			<Input aria-label={t("remoteAddressLabel")} className={styles.url} readOnly value={origin} />
			<CopyButton data-radius-device-copy="" value={origin}>
				{t("copy")}
			</CopyButton>
			<QrCode label={t("remoteAddressQr")} text={origin} />
		</Stack>
	);
}

/** The link opening Global → Radius, once Pi lists its Radius thing. */
function ToSettings() {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <InPi pi={pi} />;
}

/** What the link reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** The link once Pi `pi` lists its Radius thing. */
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
