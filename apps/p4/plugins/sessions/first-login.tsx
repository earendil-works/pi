// The first-login ask (target §20, §21 "Home"; `FirstLogin`'s component): where a session is about to be made and no
// model provider reaches its agents there (`SessionModels` of a new session's agents complete and listing none: the
// list only, never a provider's models, which a picker's hooks follow), for one who may make a model provider there
// (`makes` offers a kind implementing `ModelProviderV1`) a notice with Sign in, which opens the add sheet over the kinds
// implementing `ModelProviderV1` (the sign-in is the kind's own make form); for anyone else a line that the owner signs
// in. It goes once a provider reaches them. The one ask for every built-in drawing it (the coding app's start, a
// project's view, Home). For the owner it is one area, "Log in to a provider", with a card per way in: a subscription
// (OAuth), an API key, and, where the drawer passes one (Home: the login import's card), importing the keys of the
// server's environment. Once a provider reaches them, only that import card stays, to add more.

import { Button, Card, EmptyState, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV1, SessionModels } from "@earendil-works/p4/v1/providers";
import { AddThing, useHeld, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import styles from "./first-login.module.css";
import { messages } from "./messages.ts";

/**
 * The ask for `workspace` while no model reaches a new session there, with `importCard` as its third way in (none: two);
 * once one does, `importCard` alone (and nothing while loading).
 */
export function FirstLogin({
	workspace,
	importCard,
}: {
	readonly workspace: WorkspaceId;
	readonly importCard?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const list = useHeld(SessionModels, { workspace, agents: "new" });
	const complete = useWatch(list?.complete);
	const providers = useWatch(list?.providers);
	const held = useWorkspace(workspace);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const [adding, setAdding] = useState(false);
	if (complete === true && providers !== undefined && providers.length > 0) return importCard ?? null;
	if (complete !== true || providers === undefined) return null;
	if (makes === undefined || kinds === undefined) return null;
	if (!makes.some((kind) => kinds[kind]?.implements === ModelProviderV1.name))
		return (
			<EmptyState.Root data-sessions-first-login="member">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Description>{t("noModelMember")}</EmptyState.Description>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	const way = (id: string, title: string, body: string, action: string) => (
		<Card data-sessions-first-login-way={id}>
			<Stack gap="medium">
				<Heading level={3} size={5}>
					{title}
				</Heading>
				<Text>{body}</Text>
				<Stack align="start" direction="row">
					<Button data-sessions-sign-in={id === "oauth" ? "" : undefined} onClick={() => setAdding(true)}>
						{action}
					</Button>
				</Stack>
			</Stack>
		</Card>
	);
	return (
		<>
			<section className={styles.area} data-sessions-first-login="owner">
				<Stack gap="small">
					<Heading level={2} size={4}>
						{t("loginTitle")}
					</Heading>
					<Text>{t("noModelYet")}</Text>
				</Stack>
				<div className={styles.ways}>
					{way("oauth", t("wayOAuth"), t("wayOAuthWhy"), t("signIn"))}
					{way("api-key", t("wayApiKey"), t("wayApiKeyWhy"), t("addKey"))}
					{importCard}
				</div>
			</section>
			{adding ? (
				<AddThing
					kind={ModelProviderV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}
