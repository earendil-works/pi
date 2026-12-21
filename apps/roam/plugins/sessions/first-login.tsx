// The first-login ask (`FirstLogin`, target §20, §21): shown when no model provider reaches a new session's agents. It
// reads `SessionModels`' list only, never a provider's models, which a picker's hooks follow. The one ask for every
// built-in drawing it (the coding app's start, a project's view). For one who may make a model provider there a notice
// with Sign in, which opens the add sheet over the kinds implementing `ModelProviderV5`; for anyone else a line that
// the owner signs in. It goes once a provider reaches them.

import { Button, EmptyState } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProviderV5, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, ErrorLine, useHeld, useMessages, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** What the ask reads of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;

/** What the ask reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

const NO_READ = [] as const;

/** What `FirstLogin` takes (see its contract token). */
type FirstLoginProps = { readonly workspace: WorkspaceId };

/**
 * The ask for `workspace` while no model reaches a new session there; once one does, nothing (and nothing while
 * loading). Keyed by its workspace: an ask made at one
 * place never shows at the next before that place answered.
 */
export function FirstLogin(props: FirstLoginProps) {
	return <FirstLoginAt key={props.workspace} {...props} />;
}

/** The ask at one workspace (see `FirstLogin`). */
function FirstLoginAt({ workspace }: FirstLoginProps) {
	const { t } = useMessages(messages);
	const list = useHeld(SessionModels, { workspace, agents: "new" }, MODELS);
	const models = list.kind === "ready" ? list.held.data : undefined;
	// A provider listed reaches them: the list keeps it while a provider coming makes the list incomplete again.
	const reached = models !== undefined && models.providers.length > 0;
	// Read up front: it decides what renders on every path (a holder reading a member must use it).
	const complete = models?.complete === true;
	// Whether the owner's area may show: only while no provider reaches them.
	const owns = !reached;
	// Who may make a model provider here: held only while the owner's area may show.
	const held = useWorkspace(owns ? workspace : undefined, NO_READ);
	// Present's (an inert holder has none, and gets no ask): watched, not read, so the hold stays theirs too.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, owns ? {} : undefined, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const [adding, setAdding] = useState(false);
	// Once asked here, the ask stays while the list is incomplete (a provider coming, its rows loading).
	const [asked, setAsked] = useState(false);
	if (!reached && complete && !asked) setAsked(true);
	// The provider's add sheet stays while it is open, also once a provider coming reaches them meanwhile.
	const sheet = adding ? (
		<AddThing
			kind={ModelProviderV5}
			onAdded={() => setAdding(false)}
			onClose={() => setAdding(false)}
			workspace={workspace}
		/>
	) : null;
	const failed = [list, held, view].find((hold) => hold.kind === "failed");
	if (owns && failed !== undefined) return <ErrorLine text={failed.error} />;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
	if (reached) return sheet;
	if (!complete && !asked) return null;
	if (makes === undefined || kinds === undefined) return null;
	if (!maker)
		return (
			<EmptyState.Root data-sessions-first-login="member">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Description>{t("noModelMember")}</EmptyState.Description>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	return (
		<>
			<EmptyState.Root data-sessions-first-login="owner">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("noModelYet")}</EmptyState.Title>
					</EmptyState.Copy>
					<EmptyState.Actions>
						<Button data-sessions-sign-in="" onClick={() => setAdding(true)}>
							{t("signIn")}
						</Button>
					</EmptyState.Actions>
				</EmptyState.Body>
			</EmptyState.Root>
			{sheet}
		</>
	);
}
