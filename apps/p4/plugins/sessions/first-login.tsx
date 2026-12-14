// The first-login ask (target §20, §21 "Home"; `FirstLogin`'s component): where a session is about to be made and no
// model provider reaches its agents there (`SessionModels` of a new session's agents complete and listing none: the
// list only, never a provider's models, which a picker's hooks follow), for one who may make a model provider there
// (`makes` offers a kind implementing `ModelProviderV1`) Sign in, which opens the add sheet over the kinds implementing
// `ModelProviderV1` (the sign-in is the kind's own make form); for anyone else a line that the owner signs in. It goes
// once a provider reaches them. The one ask for every built-in drawing it (the coding app's start, a project's view,
// Home). For the owner it is one area, "Models" with one line, and a card per way in, each a line and its button:
// signing in (a subscription or an API key, chosen in the provider's form), and, where the drawer passes one (Home: the
// login import's card), importing existing logins. Once a provider reaches them, only that import card stays, to add
// more, and a provider's add sheet still open stays open. A hold that failed says so instead of an ask.

import { Button, Card, EmptyState, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV1, SessionModels } from "@earendil-works/p4/v1/providers";
import { AddThing, ErrorLine, useHeld, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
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
 * once one does, `importCard` alone, in the same place (and nothing while loading). Keyed by its workspace: an ask
 * made at one place never shows at the next before that place answered.
 */
export function FirstLogin(props: { readonly workspace: WorkspaceId; readonly importCard?: ReactNode }) {
	return <FirstLoginAt key={props.workspace} {...props} />;
}

/** The ask at one workspace (see `FirstLogin`). */
function FirstLoginAt({ workspace, importCard }: { readonly workspace: WorkspaceId; readonly importCard?: ReactNode }) {
	const { t } = useMessages(messages);
	const list = useHeld(SessionModels, { workspace, agents: "new" }, MODELS);
	const models = list.kind === "ready" ? list.held.data : undefined;
	// A provider listed reaches them: the list keeps it while a provider coming makes the list incomplete again.
	const reached = models !== undefined && models.providers.length > 0;
	// Read up front: it decides what renders on every path (a holder reading a member must use it).
	const complete = models?.complete === true;
	// Who may make a model provider here: held only while none reaches them.
	const held = useWorkspace(reached ? undefined : workspace, NO_READ);
	// Present's (an inert holder has none, and gets no ask): watched, not read, so the hold stays theirs too.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, reached ? undefined : {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const [adding, setAdding] = useState(false);
	// Once asked, the ask stays while the list is incomplete (a provider coming, its rows loading): it goes once one is
	// listed. Hiding it meanwhile would mount the import card anew mid-import.
	const [asked, setAsked] = useState(false);
	if (!reached && complete && !asked) setAsked(true);
	if (reached && asked) setAsked(false);
	// The provider's add sheet stays while it is open, also once a provider coming reaches them meanwhile.
	const sheet = adding ? (
		<AddThing
			kind={ModelProviderV1}
			onAdded={() => setAdding(false)}
			onClose={() => setAdding(false)}
			workspace={workspace}
		/>
	) : null;
	const failed = [list, held, view].find((hold) => hold.kind === "failed");
	if (!reached && failed !== undefined) return <ErrorLine text={failed.error} />;
	if (reached) {
		if (importCard === undefined) return sheet;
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
			{sheet}
		</>
	);
}
