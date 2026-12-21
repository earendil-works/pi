// The Pi's own Radius sign-in, on Global → Radius. Auth keeps the credential off the page. Once Auth's attempt is done
// the Radius thing takes it over (`signIn`: it verifies who signed in); meanwhile the form is replaced by a line saying
// so, with nothing to press (Auth's form, its attempt adopted, would offer Sign in again).

import { Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import type { Managed } from "./account-settings.tsx";
import { messages } from "./messages.ts";
import { LOGIN_FLOW } from "./own.ts";

const OAUTH = ["oauth"] as const;

/** Sign in by browser or device code, as a Settings row. */
export function RadiusSignIn({ manage }: { readonly manage: Managed }) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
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
					press="row"
				/>
			)}
			<ErrorLine text={action.error} />
		</>
	);
}
