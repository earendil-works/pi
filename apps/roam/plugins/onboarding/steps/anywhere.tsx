// The anywhere step's control, the tour's end: on the phone the session shrank into, under its sentence ("Any
// session in Pi Roam can be accessed on any device with an internet browser."). The Pi opens on a phone through
// Radius's remote access. Signed in to Radius: Remote sessions, a switch (an owner's `setRemote`, as Settings → Radius);
// on and online, its address at Radius in a field to copy and take to a phone, and Show QR code to scan it; connecting,
// a line; offline, the problem's words. Not signed in (another provider, or none): why Radius, free to try in alpha, and
// Sign in with Radius (Radius's own sign-in, `RadiusSignIn`: the sign-in only, the model providers stay as they are), the
// switch coming once signed in. No Radius thing (its plugin off): neither. End the tour, under the phone, finishes the
// track (onboarding-app.tsx).

import { Button, CopyButton, Input } from "@earendil-works/elanor-react";
import type { RemoteStatus } from "@earendil-works/pi-roam/v1/radius";
import {
	ErrorLine,
	RowList,
	SwitchRow,
	useAction,
	useComponent,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import type { SignInPressState } from "@earendil-works/pi-roam/v1/web/auth";
import { RadiusSignIn } from "@earendil-works/pi-roam/v1/web/radius";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import { useRadius } from "./radius.tsx";
import styles from "./session-steps.module.css";

/** What the step reads of the Radius thing: its sign-in. */
const ACCOUNT = ["account"] as const;

/** What the step reads of it once signed in: whether remote access is on, and how it stands. */
const REMOTE = ["remote", "remoteStatus"] as const;

/** The anywhere step's control (see the file's head). */
export function AnywhereStep({ pi }: StepProps) {
	const radius = useRadius({ pi, read: ACCOUNT });
	if (radius.kind === "loading") return null;
	const held = radius.kind === "ready" ? radius.held : undefined;
	return (
		<div className={styles.anywhere} data-tour-anywhere="">
			{held === undefined ? null : held.data.account.status === "signedIn" ? <Remote pi={pi} /> : <SignIn pi={pi} />}
		</div>
	);
}

/** Not signed in to Radius: why it, then Radius's sign-in (see the file's head). */
function SignIn({ pi }: { readonly pi: StepProps["pi"] }) {
	const { t } = useMessages(messages);
	const Radius = useComponent(RadiusSignIn);
	return (
		<div className={`${styles.controls} ${styles.signIn}`}>
			<p className={styles.status}>{t("radiusWhy")}</p>
			{Radius === undefined ? null : <Radius pi={pi}>{(press) => <SignInButton press={press} />}</Radius>}
		</div>
	);
}

/**
 * Sign in with Radius as its press stands: the button at rest; while it waits for the person, Cancel, and a line until
 * the steps under it say it (Radius's address as a link).
 */
function SignInButton({ press }: { readonly press: SignInPressState }) {
	const { t } = useMessages(messages);
	switch (press.kind) {
		case "loading":
		case "done":
			return null;
		case "none":
			return <p className={styles.status}>{press.why}</p>;
		case "rest":
			return (
				<Button data-tour-radius-sign-in="" hierarchy="secondary" onClick={press.start} pending={press.pending}>
					{t("signInRadius")}
				</Button>
			);
		// One way (OAuth) starts on the press: nothing to choose, but Auth's rows should it offer more.
		case "choosing":
			return press.options;
		case "waiting":
			return (
				<>
					{press.asksHere ? null : <output className={styles.status}>{t("waitingSignIn")}</output>}
					<Button hierarchy="tertiary" onClick={press.cancel}>
						{t("cancel")}
					</Button>
				</>
			);
	}
}

/** Signed in: Remote sessions, then how to reach the Pi while it is on (see the file's head). */
function Remote({ pi }: { readonly pi: StepProps["pi"] }) {
	const { t } = useMessages(messages);
	const radius = useRadius({ pi, read: REMOTE });
	const held = radius.kind === "ready" ? radius.held : undefined;
	const action = useAction(held);
	// The step holds the same thing: ready with it.
	if (held === undefined) return null;
	const setRemote = held.can.manage?.setRemote;
	const { remote, remoteStatus } = held.data;
	return (
		<div className={styles.controls}>
			<RowList>
				<SwitchRow
					checked={remote}
					data={{ "data-tour-remote": "" }}
					description={t("remoteHint")}
					disabled={action.pending}
					label={t("remoteSwitch")}
					onChange={setRemote === undefined ? undefined : (on) => void action.run((ctx) => setRemote({ on }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			{remote ? <Reach status={remoteStatus} /> : null}
		</div>
	);
}

/** How to reach the Pi while remote access is on: connecting, its address to take to a phone, or the problem. */
function Reach({ status }: { readonly status: RemoteStatus }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	switch (status.status) {
		case "off":
			return null;
		case "connecting":
			return <output className={styles.status}>{t("anywhereConnecting")}</output>;
		case "online":
			// No address yet: the gateway's Radius page is still unknown.
			if (status.url === null) return <output className={styles.status}>{t("anywhereConnecting")}</output>;
			return <Address url={status.url} />;
		case "offline":
			return <ErrorLine text={text(status.problem.message)} />;
	}
}

/**
 * The Pi's address at Radius, to take to a phone (opening it here, on the computer, would make no sense): the link in a
 * field, Copy under it, and Show QR code beside Copy to scan it.
 */
function Address({ url }: { readonly url: string }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(false);
	return (
		<div className={styles.address} data-tour-address="">
			<Input aria-label={t("anywhereLink")} data-tour-link="" readOnly value={url} />
			<div className={styles.reach}>
				<CopyButton data-tour-copy-link="" value={url}>
					{t("copy")}
				</CopyButton>
				<Button data-tour-show-qr="" hierarchy="tertiary" onClick={() => setShown(!shown)}>
					{t("showQr")}
				</Button>
			</div>
			{shown ? (
				<div className={styles.controls}>
					<QrCode label={t("anywhereQr")} text={url} />
					<p className={styles.status}>{t("anywhereScan")}</p>
				</div>
			) : null}
		</div>
	);
}
