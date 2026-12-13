// The first-login ask (target §20, §21 "Home"; `FirstLogin`'s component): where a session is about to be made and no
// model provider reaches its agents there (`SessionModels` of a new session's agents complete and listing none: the
// list only, never a provider's models, which a picker's hooks follow), for one who may make a model provider there
// (`makes` offers a kind implementing `ModelProviderV1`) a notice with Sign in, which opens the add sheet over the kinds
// implementing `ModelProviderV1` (the sign-in is the kind's own make form); for anyone else a line that the owner signs
// in. It goes once a provider reaches them. The one ask for every built-in drawing it (the coding app's start, a
// project's view, Home). For the owner it is one area, "Log in to a provider", with a card per way in: signing in (a
// subscription or an API key, chosen in the provider's form), and, where the drawer passes one (Home: the login
// import's card), importing existing logins. Once a provider reaches them, only that import card stays, to add more.

import { Button, Card, EmptyState, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV1, SessionModels } from "@earendil-works/p4/v1/providers";
import { AddThing, useHeld, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import styles from "./first-login.module.css";
import { messages } from "./messages.ts";

/** What the ask reads of the models a new session's agents are offered: whether the list is whole, and its providers. */
const MODELS = ["complete", "providers"] as const;

/** What the ask reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

const NO_READ = [] as const;

/**
 * The ask for `workspace` while no model reaches a new session there, with `importCard` as its second way in;
 * once one does, `importCard` alone, in the same place (and nothing while loading).
 */
export function FirstLogin({
	workspace,
	importCard,
}: {
	readonly workspace: WorkspaceId;
	readonly importCard?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const list = useHeld(SessionModels, { workspace, agents: "new" }, MODELS);
	const models = list.kind === "ready" ? list.held.data : undefined;
	const held = useWorkspace(workspace, NO_READ);
	// Present's (an inert holder has none, and gets no ask): watched, not read, so the hold stays theirs too.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const [adding, setAdding] = useState(false);
	// A provider listed reaches them: the list keeps it while a provider coming makes the list incomplete again.
	const reached = models !== undefined && models.providers.length > 0;
	// Read up front: it decides what renders on every path (a holder reading a member must use it).
	const complete = models?.complete === true;
	// Once asked, the ask stays while the list is incomplete (a provider coming, its rows loading): it goes only once
	// one is listed. Hiding it meanwhile would mount the import card anew mid-import.
	const [asked, setAsked] = useState(false);
	if (!reached && complete && !asked) setAsked(true);
	if (reached) {
		if (importCard === undefined) return null;
	} else {
		if (!complete && !asked) return null;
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
	}
	// One shape whether or not a provider reaches them: the import card keeps its place, so it is not mounted anew (and
	// its outcome lost) when its own import makes the first login. Once one does, the wrappers draw no box.
	return (
		<>
			<section
				className={reached ? styles.kept : styles.area}
				data-sessions-first-login={reached ? undefined : "owner"}
			>
				{reached ? null : (
					<Stack gap="small">
						<Heading level={2} size={4}>
							{t("loginTitle")}
						</Heading>
						<Text>{t("noModelYet")}</Text>
					</Stack>
				)}
				<div className={reached ? styles.kept : styles.ways}>
					{reached ? null : (
						<Card data-sessions-first-login-way="sign-in">
							<Stack gap="medium">
								<Heading level={3} size={5}>
									{t("waySignIn")}
								</Heading>
								<Text>{t("waySignInWhy")}</Text>
								<Stack align="start" direction="row">
									<Button data-sessions-sign-in="" onClick={() => setAdding(true)}>
										{t("signIn")}
									</Button>
								</Stack>
							</Stack>
						</Card>
					)}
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
