// Radius's sign-in (`RadiusSignIn` from `/v1/web/radius`): the Pi's Radius sign-in for a card another plugin draws (Home's
// Radius card, the tour's anywhere step), so no other plugin drives the Radius thing. Auth's sign-in press runs the
// sign-in, then the Radius thing takes it over (`signIn`: the sign-in only; Radius makes its models provider as it
// always does). A failure says why under the card. While the Radius thing loads (or for someone who can't manage it)
// the card is drawn with a press that can't start; with no Radius thing (its plugin off), nothing.

import { idOf } from "@earendil-works/p4/v1";
import { ErrorLine, useAction, useComponent, useMessages, useThing, useThings } from "@earendil-works/p4/v1/web";
import { SignInPress } from "@earendil-works/p4/v1/web/auth";
import { RadiusAccount } from "./contract.ts";
import type { RadiusSignInProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { LOGIN_FLOW } from "./own.ts";

/** Radius's sign-in (see the file's head). */
export function RadiusSignInView({ pi, onDone, children }: RadiusSignInProps) {
	const { t } = useMessages(messages);
	const Press = useComponent(SignInPress);
	const listed = useThings(pi, { kind: RadiusAccount });
	const id =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(RadiusAccount, row)).find((it) => it !== undefined)
			: undefined;
	const hold = useThing(RadiusAccount, pi, id, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const action = useAction(held);
	if (Press === undefined || (listed.kind === "ready" && id === undefined)) {
		return null;
	}
	// Loading, or not the person's to manage: the card drawn as it will stand, pressing nothing yet.
	if (manage === undefined) {
		return children(LOADING);
	}
	return (
		<>
			<Press
				flow={LOGIN_FLOW}
				methods={OAUTH}
				name={t("plugin")}
				onDone={(attempt) =>
					void action
						.run((ctx) => manage.signIn({ attempt }, ctx))
						.then((done) => {
							if (done.kind === "done") {
								onDone?.();
							}
						})
				}
			>
				{(press) =>
					children(press.kind === "rest" ? { ...press, pending: press.pending || action.pending } : press)
				}
			</Press>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The sign-in reads nothing of the Radius thing: it only needs to hold it, to sign it in. */
const NOTHING = [] as const;

/** OAuth only for the Pi's Radius sign-in (as Settings offers it). */
const OAUTH = ["oauth"] as const;

/** A press that can't start yet. */
const LOADING = { kind: "loading" } as const;
