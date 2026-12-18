// The tour's Share (`TourShare`): the coding app's who-is-here chip (`SessionHere`) above the session's composer, which
// alone is Share's person-add glyph and opens Share. On the make step a tip flies in below it, the chip ringed (`tip`):
// any session can be shared with anyone, then Share and Not now. While the tip waits a press on the chip opens the tour's
// own invite sheet (`Invite`) instead of the chip's, the chip's being out of the tour's reach: so either Share goes on
// (`onDone`) once its sheet closes, Not now at once. A press outside leaves the tip open: it waits for one of the two.
// Once the sheet opened the tip fades out (Elanor's popup closing) and stays closed.
//
// A link opens only where the Pi can be reached, and Pi Roam serves on this computer alone (127.0.0.1). So on a
// loopback page with Radius not signed in, Share first turns the tip into why (`reach`): others can't open this Pi yet,
// make it reachable your own way or by Radius, free in alpha. Sign in with Radius signs in and turns remote access on,
// then the sheet opens; Continue without Radius opens it at once (the sheet says its link works on this device only).
// No Radius thing (its plugin off), or a Pi reached from elsewhere: the sheet at once, as before.

import { Button } from "@earendil-works/elanor-react";
import { isLoopback, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { Invite, Popover, useMessages } from "@earendil-works/p4/v1/web";
import { SessionHere } from "@earendil-works/p4/v1/web/coding";
import { useRef, useState } from "react";
import { messages } from "../messages.ts";
import { RadiusSignIn, useRadius } from "./radius.tsx";
import styles from "./session-steps.module.css";

/** What Share takes: Pi, the session, and its tip (`undefined`: the chip alone) with what follows it. */
export type TourShareProps = {
	readonly pi: WorkspaceId;
	readonly session: WorkspaceId;
	readonly tip: { readonly onDone: () => void } | undefined;
};

/** The tour's Share (see the file's head). */
export function TourShare({ pi, session, tip }: TourShareProps) {
	const { t } = useMessages(messages);
	const radius = useRadius({ pi });
	// The invite sheet: not opened yet (the tip shows), its tip saying why reach first, open, or closed again.
	const [invite, setInvite] = useState<"never" | "reach" | "open" | "closed">("never");
	const anchor = useRef<HTMLDivElement>(null);
	const tipped = tip !== undefined && (invite === "never" || invite === "reach");
	const unreached =
		radius.kind === "ready" && radius.held.data.account.status !== "signedIn" && isLoopback(new URL(location.href));
	const share = () => setInvite(unreached ? "reach" : "open");
	return (
		<>
			<div
				className={styles.share}
				data-tour-share={session}
				data-tour-tipped={tipped ? "" : undefined}
				onClickCapture={
					tipped
						? (event) => {
								event.stopPropagation();
								share();
							}
						: undefined
				}
				ref={anchor}
			>
				<SessionHere session={sessionOf(session)} />
			</div>
			{tip === undefined ? null : (
				<Popover.Root popup={{ open: tipped, onOpenChange: stay }}>
					<Popover.Portal>
						<Popover.Positioner align="end" anchor={anchor} side="bottom" sideOffset={12}>
							<Popover.Popup className={styles.tip} data-tour-tip="" finalFocus={false} initialFocus={false}>
								{invite === "reach" && radius.kind === "ready" ? (
									<>
										<Popover.Title className={styles.tipTitle}>{t("reachTitle")}</Popover.Title>
										<p className={styles.tipText}>{t("reachText")}</p>
										<div className={styles.presses} data-tour-reach="">
											<Button data-tour-without="" hierarchy="tertiary" onClick={() => setInvite("open")}>
												{t("continueWithout")}
											</Button>
											<RadiusSignIn
												held={radius.held}
												hierarchy="primary"
												onSignedIn={async (ctx) => {
													await radius.held.can.manage?.setRemote({ on: true }, ctx);
													setInvite("open");
												}}
											/>
										</div>
									</>
								) : (
									<>
										<Popover.Title className={styles.tipTitle}>{t("shareTipTitle")}</Popover.Title>
										<p className={styles.tipText}>{t("shareTipText")}</p>
										<div className={styles.presses}>
											<Button data-tour-not-now="" hierarchy="tertiary" onClick={tip.onDone}>
												{t("notNow")}
											</Button>
											<Button data-tour-share-now="" hierarchy="primary" onClick={share}>
												{t("share")}
											</Button>
										</div>
									</>
								)}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
			{invite === "open" ? (
				<Invite
					onClose={() => {
						setInvite("closed");
						tip?.onDone();
					}}
					workspace={session}
				/>
			) : null}
		</>
	);
}

/** The tip's open state stays as it is: only Share and Not now end it. */
function stay() {}
