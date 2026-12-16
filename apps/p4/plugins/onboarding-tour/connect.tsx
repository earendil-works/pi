// The tour's model sign-in, for an owner with no model yet: how to connect (a subscription, an API key, Radius), then
// which provider, then its sign-in right here, in Auth's form. A provider is made in Pi with the finished attempt, as
// its make form in the add sheet does; Radius signs in on its own thing, as Settings → Radius does.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { ErrorLine, useAction, useMakeIn, useMessages, useThing, useThings } from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";

/** A way to connect. */
type Way = "subscription" | "api_key" | "radius";

/** The providers offered for each way, in this order. */
const OFFERED: Readonly<Record<"subscription" | "api_key", readonly string[]>> = {
	subscription: ["anthropic", "openai-codex", "github-copilot"],
	api_key: ["anthropic", "openai", "google", "openrouter"],
};

/** The three ways in, then the chosen way's providers, then the sign-in. */
export function ConnectModels({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const [choice, setChoice] = useState<{ readonly way?: Way; readonly provider?: string }>({});
	if (choice.way === undefined) {
		return (
			<Stack align="stretch" className={styles.choices} gap="xSmall">
				<div className={styles.featured}>
					<h3 className={styles.featuredTitle}>Radius</h3>
					<p className={styles.featuredText}>{t("radiusPitch")}</p>
					<Button hierarchy="primary" onClick={() => setChoice({ way: "radius" })}>
						{t("viaRadius")}
					</Button>
				</div>
				<Button hierarchy="secondary" onClick={() => setChoice({ way: "subscription" })}>
					{t("viaSubscription")}
				</Button>
				<Button hierarchy="secondary" onClick={() => setChoice({ way: "api_key" })}>
					{t("viaApiKey")}
				</Button>
			</Stack>
		);
	}
	const back = (
		<Button hierarchy="tertiary" onClick={() => setChoice({})}>
			{t("back")}
		</Button>
	);
	if (choice.way === "radius") {
		return (
			<Stack align="stretch" className={styles.choices} gap="xSmall">
				<RadiusSignIn pi={pi} />
				{back}
			</Stack>
		);
	}
	const way = choice.way;
	return (
		<Stack align="stretch" className={styles.choices} gap="xSmall">
			{choice.provider === undefined ? (
				OFFERED[way].map((type) => (
					<Button hierarchy="secondary" key={type} onClick={() => setChoice({ way, provider: type })}>
						{BUILT_IN_PROVIDERS.find((each) => each.providerType === type)?.name ?? type}
					</Button>
				))
			) : (
				<ProviderSignIn
					key={choice.provider}
					method={way === "subscription" ? "oauth" : "api_key"}
					pi={pi}
					providerType={choice.provider}
				/>
			)}
			{back}
		</Stack>
	);
}

/** Provider `providerType`'s sign-in by `method`, then the provider made in Pi with the finished attempt. */
function ProviderSignIn({
	pi,
	providerType,
	method,
}: {
	readonly pi: WorkspaceId;
	readonly providerType: string;
	readonly method: "oauth" | "api_key";
}) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	const at = BUILT_IN_PROVIDERS.findIndex((each) => each.providerType === providerType);
	const provider = BUILT_IN_PROVIDERS[at];
	const Kind = BUILT_IN_MODEL_PROVIDERS[at];
	if (provider === undefined || Kind === undefined) {
		return null;
	}
	return (
		<Stack align="stretch" gap="xSmall">
			{action.pending ? (
				<Text>{t("connecting", provider.name)}</Text>
			) : (
				<SignInForm
					flow={flowOf(Kind)}
					label={t("connectProvider", provider.name)}
					methods={[method]}
					name={provider.name}
					onDone={(attempt) =>
						void action.run((ctx) => makeIn(pi, Kind, { name: provider.name, input: { attempt } }, ctx))
					}
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** What the Radius sign-in reads of the Radius thing: the sign-in, and whether its models are on. */
const RADIUS_READ = ["account", "models"] as const;

/** Radius's sign-in on its thing; signed in with its models off, the switch that adds them. */
function RadiusSignIn({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const listed = useThings(pi, { kind: RadiusAccount });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(RadiusAccount, row)).find((id) => id !== undefined)
			: undefined;
	const hold = useThing(RadiusAccount, pi, thing, RADIUS_READ);
	const manage = hold.kind === "ready" ? hold.held.can.manage : undefined;
	const action = useAction();
	if (hold.kind !== "ready" || manage === undefined) {
		return null;
	}
	const { account, models } = hold.held.data;
	return (
		<Stack align="stretch" gap="xSmall">
			{account.status === "signedIn" ? (
				models ? null : (
					<Button
						onClick={() => action.run((ctx) => manage.setModels({ on: true }, ctx))}
						pending={action.pending}
					>
						{t("radiusModels")}
					</Button>
				)
			) : (
				<SignInForm
					flow={flowOf(RadiusAccount)}
					label={t("radiusSignIn")}
					methods={["oauth"]}
					name="Radius"
					onDone={(attempt) => action.run((ctx) => manage.signIn({ attempt }, ctx))}
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
