// The anywhere step's control, the tour's end: the sheet in the phone the session shrank into, under its sentence ("Any
// session in Pi Roam can be accessed on any device with an internet browser."). The Pi opens on a phone through
// Radius's remote access. Signed in to Radius: Remote sessions, a switch (an owner's `setRemote`, as Settings → Radius);
// on and online, its address at Radius in a field to copy and take to a phone, and Show QR code to scan it; connecting,
// a line; offline, the problem's words. Not signed in (another provider, or none): why Radius, free to try in alpha, and
// Sign in with Radius (Auth's sign-in press, then the Radius thing's `signIn`: the sign-in only, the model providers
// stay as they are), the switch coming once signed in. No Radius thing (its plugin off): neither. End the tour, under
// the phone, finishes the track (onboarding-app.tsx).

import { Button, CopyButton, Input } from "@earendil-works/elanor-react";
import { idOf } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { RadiusAccount, type RemoteStatus } from "@earendil-works/p4/v1/radius";
import {
	ErrorLine,
	type Held,
	QrCode,
	RowList,
	SwitchRow,
	useAction,
	useComponent,
	useMessages,
	useMessageText,
	useThing,
	useThings,
} from "@earendil-works/p4/v1/web";
import { SignInPress, type SignInPressState } from "@earendil-works/p4/v1/web/auth";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** What the step reads of the Radius thing: its sign-in, whether remote access is on, and how it stands. */
const RADIUS = ["account", "remote", "remoteStatus"] as const;

/** The Radius thing as the step holds it. */
type RadiusHeld = Held<typeof RadiusAccount.contract, typeof RADIUS>;

/** The anywhere step's control (see the file's head). */
export function AnywhereStep({ pi }: StepProps) {
	const listed = useThings(pi, { from: "here" });
	const radiusId =
		listed.kind === "ready" ? listed.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const radius = useThing(RadiusAccount, pi, radiusId, RADIUS);
	const held = radius.kind === "ready" ? radius.held : undefined;
	if (listed.kind === "loading" || (radiusId !== undefined && radius.kind === "loading")) return null;
	return (
		<div className={styles.anywhere} data-tour-anywhere="">
			{held === undefined ? null : held.data.account.status === "signedIn" ? (
				<Remote held={held} />
			) : (
				<SignIn held={held} />
			)}
		</div>
	);
}

/** OAuth only for the Pi's Radius sign-in (as Home's Radius card). */
const OAUTH = ["oauth"] as const;

/** Not signed in to Radius: why it, then its sign-in (see the file's head). */
function SignIn({ held }: { readonly held: RadiusHeld }) {
	const { t } = useMessages(messages);
	const Press = useComponent(SignInPress);
	const action = useAction(held);
	const manage = held.can.manage;
	return (
		<div className={styles.controls}>
			<p className={styles.status}>{t("radiusWhy")}</p>
			{Press === undefined || manage === undefined ? null : (
				<Press
					flow={flowOf(RadiusAccount)}
					methods={OAUTH}
					name={t("radius")}
					onDone={(attempt) => void action.run((ctx) => manage.signIn({ attempt }, ctx))}
				>
					{(press) => <SignInButton pending={action.pending} press={press} />}
				</Press>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Sign in with Radius as its press stands: the button at rest, a line and Cancel while it waits for the person. */
function SignInButton({ press, pending }: { readonly press: SignInPressState; readonly pending: boolean }) {
	const { t } = useMessages(messages);
	switch (press.kind) {
		case "loading":
		case "done":
			return null;
		case "none":
			return <p className={styles.status}>{press.why}</p>;
		case "rest":
			return (
				<Button
					data-tour-radius-sign-in=""
					hierarchy="secondary"
					onClick={press.start}
					pending={press.pending || pending}
				>
					{t("signInRadius")}
				</Button>
			);
		// One way (OAuth) starts on the press: nothing to choose, but Auth's rows should it offer more.
		case "choosing":
			return press.options;
		case "waiting":
			return (
				<>
					<output className={styles.status}>{t("waitingSignIn")}</output>
					<Button hierarchy="tertiary" onClick={press.cancel}>
						{t("cancel")}
					</Button>
				</>
			);
	}
}

/** Signed in: Remote sessions, then how to reach the Pi while it is on (see the file's head). */
function Remote({ held }: { readonly held: RadiusHeld }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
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
