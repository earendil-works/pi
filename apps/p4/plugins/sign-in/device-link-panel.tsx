// "Sign in another device" (`SignInAnotherDevice`, the plugin's page contract): what a one-time link does and the
// button that makes one for the person on this page (`MySignIns.linkDevice`, at this page's origin as the server
// decides it), or, opened to show one (`start: "link"`), a link made at once, once per mount. Made, the link shows in a field with Copy, its QR code to scan with the other device, until when it
// works, and on a loopback address that it works only on this device; the button then makes a new one, which replaces
// it. Once it expired, it goes and a line says so. A refusal (no address a link could open) shows under the button.

import { Button, CopyButton, Input, Stack } from "@earendil-works/elanor-react";
import { type EpochMs, isLoopback } from "@earendil-works/p4/v1";
import { MySignIns } from "@earendil-works/p4/v1/sign-in";
import {
	ErrorLine,
	type Held,
	NotAvailable,
	RowNote,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { QrCode } from "@earendil-works/p4/v1/web/things";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DeviceLinkStart } from "./contract.web.ts";
import styles from "./device-link-panel.module.css";
import { messages } from "./messages.ts";

/** The panel holds the person's sign-ins for its method alone: it shows none of their state. */
const NO_READ = [] as const;

/** A link made: where it leads and when it stops working. */
type Made = { readonly url: string; readonly expiresAt: EpochMs };

/** `SignInAnotherDevice`'s implementation (see the file's head). */
export function DeviceLinkPanel({ start = "hint" }: { readonly start?: DeviceLinkStart }) {
	const hold = useHeld(MySignIns, {}, NO_READ);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Maker held={hold.held} start={start} />;
	}
}

/** The hint or the link made, then the button making one (see the file's head). */
function Maker({
	held,
	start,
}: {
	readonly held: Held<typeof MySignIns, typeof NO_READ>;
	readonly start: DeviceLinkStart;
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
		<Stack align="stretch" className={styles.panel} data-device-link="" gap="small">
			{made === undefined ? <RowNote>{t("deviceLinkHint")}</RowNote> : <Link key={made.url} made={made} />}
			<Button
				className={styles.make}
				data-device-link-make=""
				hierarchy={made === undefined ? "secondary" : "tertiary"}
				onClick={() => void make()}
				pending={action.pending}
			>
				{made === undefined ? t("signInAnotherDevice") : t("newDeviceLink")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Link `made`: its field, Copy, when it stops working, its QR code; once expired, a line saying so. */
function Link({ made }: { readonly made: Made }) {
	const { t } = useMessages(messages);
	const expired = useExpired(made.expiresAt);
	if (expired) {
		return <RowNote data={{ "data-device-link-expired": "" }}>{t("deviceLinkExpired")}</RowNote>;
	}
	const local = isLoopback(new URL(made.url));
	return (
		<Stack align="start" data-device-link-made="" gap="small">
			<RowNote>{t("deviceLinkOpen", made.expiresAt)}</RowNote>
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
			{local ? <RowNote data={{ "data-device-link-local": "" }}>{t("deviceLinkLocal")}</RowNote> : null}
			<QrCode label={t("deviceLinkQr")} text={made.url} />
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
