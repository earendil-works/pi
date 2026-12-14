// The Pi's own Radius sign-in, shared by Global → Radius and Home. Auth keeps the credential off the page. Once Auth's
// attempt is done the Radius thing takes it over (`signIn`: it verifies who signed in); meanwhile the form is replaced
// by a line saying so, with nothing to press (Auth's form, its attempt adopted, would offer Sign in again, and Home's
// Not now beside it).

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import type { ReactNode } from "react";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import { messages } from "./messages.ts";
import { LOGIN_FLOW } from "./own.ts";

const OAUTH = ["oauth"] as const;

/** Sign in by browser or device code, as a Settings row or a button on Home beside Not now. */
export function RadiusSignIn({
	held,
	manage,
	press,
	secondary,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly press: "row" | "button";
	readonly secondary?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	return (
		<>
			{action.pending ? (
				<Text data-radius-signing-in="">{t("signingIn")}</Text>
			) : (
				<SignInForm
					flow={LOGIN_FLOW}
					label={t("signIn")}
					methods={OAUTH}
					name={t("plugin")}
					onDone={(attempt) => action.run((ctx) => manage.signIn({ attempt }, ctx))}
					press={press}
					secondary={secondary}
				/>
			)}
			<ErrorLine text={action.error} />
		</>
	);
}
