// The anywhere step's control ("Craft anywhere."): the Pi opened from a phone through Radius's remote access. Online, its
// address at Radius as a QR code to scan, and as a link; off, Open my Pi from anywhere turns it on (an owner's
// `setRemote`, as Home's Radius rows); connecting, a line; offline, the problem's words. A Pi not signed in to Radius
// is told to sign in on Home. Optional: Next never waits.

import { Button, Link } from "@earendil-works/elanor-react";
import { idOf } from "@earendil-works/p4/v1";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	ErrorLine,
	QrCode,
	useAction,
	useMessages,
	useMessageText,
	useThing,
	useThings,
} from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import styles from "./session-steps.module.css";

/** What the step reads of the Radius thing. */
const RADIUS = ["account", "remoteStatus"] as const;

/** The anywhere step's control (see the file's head). */
export function AnywhereStep({ pi }: StepProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const listed = useThings(pi, { from: "here" });
	const radiusId =
		listed.kind === "ready" ? listed.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const radius = useThing(RadiusAccount, pi, radiusId, RADIUS);
	const held = radius.kind === "ready" ? radius.held : undefined;
	const action = useAction(held);
	if (listed.kind === "loading" || (radiusId !== undefined && radius.kind === "loading")) return null;
	if (held === undefined || held.data.account.status !== "signedIn")
		return <p className={styles.status}>{t("anywhereSignIn")}</p>;
	const status = held.data.remoteStatus;
	const setRemote = held.can.manage?.setRemote;
	switch (status.status) {
		case "off":
			return setRemote === undefined ? null : (
				<div className={styles.controls}>
					<Button
						data-tour-remote=""
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => setRemote({ on: true }, ctx))}
						pending={action.pending}
					>
						{t("anywhereTurnOn")}
					</Button>
					<ErrorLine text={action.error} />
				</div>
			);
		case "connecting":
			return <output className={styles.status}>{t("anywhereConnecting")}</output>;
		case "online":
			// No address yet: the gateway's Radius page is still unknown.
			return status.url === null ? (
				<output className={styles.status}>{t("anywhereConnecting")}</output>
			) : (
				<div className={styles.controls} data-tour-anywhere="">
					<QrCode label={t("anywhereQr")} text={status.url} />
					<p className={styles.status}>{t("anywhereScan")}</p>
					<Link href={status.url} rel="noopener noreferrer" target="_blank">
						{status.url}
					</Link>
				</div>
			);
		case "offline":
			return <ErrorLine text={text(status.problem.message)} />;
	}
}
