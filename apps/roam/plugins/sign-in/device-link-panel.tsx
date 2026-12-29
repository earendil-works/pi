// "Sign in another device" (`SignInAnotherDevice`, the plugin's page contract): what a one-time link does and the
// button that makes one for the person on this page (`MySignIns.linkDevice`, at the address the server decides), or,
// opened to show one (`start: "link"`), a link made at once, once per mount. Made, the link shows in a field with Copy,
// its QR code to scan with the other device, and until when it works; one on a loopback address says to open it in
// another browser on this device, with no QR code. The button then makes a new one, which replaces it. Once it
// expired, it goes and a line says so. A refusal (a page a relay serves, the Pi with no host name; a sign-in whose
// provider makes no links) shows under the button. Without a host name (`PublicBase`'s `host`) no link reaches another
// device: the ways other plugins offer to reach the Pi come first (`PublicAddressParts` at `device`: the relay's address
// to sign in at, an offer of a host name), then the button making a link for another browser on this device, made only
// on a press.

import { Button, CopyButton, Input, Stack } from "@earendil-works/elanor-react";
import { type EpochMs, isLoopback, PublicBase } from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import {
	ErrorLine,
	type Held,
	NotAvailable,
	RowNote,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { PublicAddressPartsAt, QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DeviceLinkStart } from "./contract.web.ts";
import styles from "./device-link-panel.module.css";
import { messages } from "./messages.ts";

/** The panel holds the person's sign-ins for its method alone: it shows none of their state. */
const NO_READ = [] as const;

/** A link made: where it leads and when it stops working. */
type Made = { readonly url: string; readonly expiresAt: EpochMs };

/** What the panel reads of the Pi's public addresses: its host name's. */
const HOST = ["host"] as const;

/** `SignInAnotherDevice`'s implementation (see the file's head). */
export function DeviceLinkPanel({ start = "hint" }: { readonly start?: DeviceLinkStart }) {
	const hold = useHeld(MySignIns, {}, NO_READ);
	const origins = useHeld(PublicBase, {}, HOST);
	// Waited for: without a host name no link is made at once.
	if (origins.kind === "loading") return null;
	// Not known (failed, unavailable): as with one, the server decides where the link opens.
	const hosted = origins.kind !== "ready" || origins.held.data.host !== null;
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return (
				<Stack align="stretch" className={styles.panel} data-device-link="" gap="small">
					{hosted ? (
						<Maker held={hold.held} hint="deviceLinkHint" label="signInAnotherDevice" start={start} />
					) : (
						<>
							<PublicAddressPartsAt slot="device" />
							<Maker
								held={hold.held}
								hint={isLoopback(new URL(location.href)) ? "deviceLinkHere" : "deviceLinkHint"}
								label="signInAnotherBrowser"
								start="hint"
							/>
						</>
					)}
				</Stack>
			);
	}
}

/** The hint or the link made, then the button making one (see the file's head). */
function Maker({
	held,
	start,
	hint,
	label,
}: {
	readonly held: Held<typeof MySignIns, typeof NO_READ>;
	readonly start: DeviceLinkStart;
	/** What a link does, shown before one is made: only on this device with no host name on a loopback address. */
	readonly hint: "deviceLinkHint" | "deviceLinkHere";
	/** The button making the first link: for another browser on this device when no link reaches another one. */
	readonly label: "signInAnotherDevice" | "signInAnotherBrowser";
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [made, setMade] = useState<Made>();
	const { linkDevice } = held.plain;
	const make = async () => {
		const result = await action.run((ctx) => linkDevice({ origin: location.origin }, ctx));
		if (result.kind === "done") setMade(result.value);
	};
	// Asked once per mount: StrictMode's replayed mount keeps the ref, so it makes no second link (nor a busy run).
	const asked = useRef(false);
	useLayoutEffect(() => {
		if (start !== "link" || asked.current) return;
		asked.current = true;
		void make();
	});
	return (
		<>
			{made === undefined ? <RowNote>{t(hint)}</RowNote> : <Link key={made.url} made={made} />}
			<Button
				className={styles.make}
				data-device-link-make=""
				hierarchy={made === undefined ? "secondary" : "tertiary"}
				onClick={() => void make()}
				pending={action.pending}
			>
				{made === undefined ? t(label) : t("newDeviceLink")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Link `made`: its field, Copy, when it stops working, its QR code; once expired, a line saying so. */
function Link({ made }: { readonly made: Made }) {
	const { t } = useMessages(messages);
	const expired = useExpired(made.expiresAt);
	if (expired) {
		return <RowNote data={{ "data-device-link-expired": "" }}>{t("deviceLinkExpired")}</RowNote>;
	}
	// A link on a loopback address opens in another browser here, never on another device: no QR code for one.
	const local = isLoopback(new URL(made.url));
	return (
		<Stack align="start" data-device-link-made="" gap="small">
			{local ? (
				<RowNote data={{ "data-device-link-local": "" }}>{t("deviceLinkOpenHere", made.expiresAt)}</RowNote>
			) : (
				<RowNote>{t("deviceLinkOpen", made.expiresAt)}</RowNote>
			)}
			<Input
				aria-label={t("deviceLinkLabel")}
				className={styles.url}
				data-device-link-url=""
				readOnly
				value={made.url}
			/>
			<CopyButton data-device-link-copy="" value={made.url}>
				{t("copy")}
			</CopyButton>
			{local ? null : <QrCode label={t("deviceLinkQr")} text={made.url} />}
		</Stack>
	);
}

/** Whether `expiresAt` has passed, by this page's clock: true from then on (a timer started while it is mounted). */
function useExpired(expiresAt: EpochMs): boolean {
	const [expired, setExpired] = useState(() => Date.now() >= expiresAt);
	useEffect(() => {
		const timer = setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));
		return () => clearTimeout(timer);
	}, [expiresAt]);
	return expired;
}
