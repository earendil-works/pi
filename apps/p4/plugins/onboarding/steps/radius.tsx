// The tour's Radius: the Pi's Radius thing as the tour reads it (`useRadius`: its sign-in, remote access and how that
// stands), and Sign in with Radius (`RadiusSignIn`: Auth's sign-in press, then the Radius thing's `signIn`, the sign-in
// only, the model providers staying as they are; then what the caller adds, in the same call). The anywhere step and
// Share's tip use both.

import { Button } from "@earendil-works/elanor-react";
import { type Context, idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	ErrorLine,
	type Held,
	useAction,
	useComponent,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/p4/v1/web";
import { SignInPress, type SignInPressState } from "@earendil-works/p4/v1/web/auth";
import { messages } from "../messages.ts";
import styles from "./session-steps.module.css";

/** The Radius thing as the tour holds it. */
export type RadiusHeld = Held<typeof RadiusAccount.contract, typeof RADIUS>;

/** The Pi's Radius thing: loading, none (its plugin off), or held. */
export type RadiusHold =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| { readonly kind: "ready"; readonly held: RadiusHeld };

/** What the tour reads of the Radius thing: its sign-in, whether remote access is on, and how it stands. */
const RADIUS = ["account", "remote", "remoteStatus"] as const;

/** Pi `pi`'s Radius thing (see the file's head). */
export function useRadius({ pi }: { readonly pi: WorkspaceId }): RadiusHold {
	const listed = useThings(pi, { from: "here" });
	const id = listed.kind === "ready" ? listed.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const radius = useThing(RadiusAccount, pi, id, RADIUS);
	if (listed.kind === "loading" || (id !== undefined && radius.kind === "loading")) return { kind: "loading" };
	return radius.kind === "ready" ? { kind: "ready", held: radius.held } : { kind: "none" };
}

/** What Sign in with Radius takes: the Radius thing, its button's look, and what runs once signed in, in the same call. */
export type RadiusSignInProps = {
	readonly held: RadiusHeld;
	readonly hierarchy: "primary" | "secondary";
	readonly onSignedIn?: (ctx: Context) => Promise<void>;
};

/** OAuth only for the Pi's Radius sign-in (as Home's Radius card). */
const OAUTH = ["oauth"] as const;

/** Sign in with Radius, and its refusal's words under it (see the file's head). */
export function RadiusSignIn({ held, hierarchy, onSignedIn }: RadiusSignInProps) {
	const { t } = useMessages(messages);
	const Press = useComponent(SignInPress);
	const action = useAction(held);
	const manage = held.can.manage;
	if (Press === undefined || manage === undefined) return null;
	return (
		<>
			<Press
				flow={flowOf(RadiusAccount)}
				methods={OAUTH}
				name={t("radius")}
				onDone={(attempt) =>
					void action.run(async (ctx) => {
						await manage.signIn({ attempt }, ctx);
						await onSignedIn?.(ctx);
					})
				}
			>
				{(press) => <SignInButton hierarchy={hierarchy} pending={action.pending} press={press} />}
			</Press>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Sign in with Radius as its press stands: the button at rest, a line and Cancel while it waits for the person. */
function SignInButton({
	press,
	pending,
	hierarchy,
}: {
	readonly press: SignInPressState;
	readonly pending: boolean;
	readonly hierarchy: "primary" | "secondary";
}) {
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
					hierarchy={hierarchy}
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
