// The first-login ask (`FirstLogin`, target §20, §21): shown when no model provider reaches a new session's agents. It
// reads `SessionModels`' list only, never a provider's models, which a picker's hooks follow. The one ask for every
// built-in drawing it (the coding app's start, a project's view, Home). For one who may make a model provider there a
// notice with Sign in, which opens the add sheet over the kinds implementing `ModelProviderV5`; for anyone else a line
// that the owner signs in. It goes once a provider reaches them, except where the drawer keeps it (`keep`: Home): there
// it is one compact area, "Models", then once a provider reaches them each provider a row with Disconnect (deleting
// it, as Settings' Delete does, behind the same question), and Sign in to add more.

import { Button, EmptyState, Heading, Separator, Stack, Text } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV5, type ProviderId, SessionModels } from "@earendil-works/p4/v1/providers";
import {
	AddThing,
	ConfirmSheet,
	ErrorLine,
	RowList,
	useHeld,
	useMessages,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** What the ask reads of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;

/** What a kept ask (Home's) reads besides: each provider with its name, for its rows. */
const LISTED = ["listed"] as const;

/** What the ask reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

const NO_READ = [] as const;

/** What `FirstLogin` takes (see its contract token). */
type FirstLoginProps = { readonly workspace: WorkspaceId; readonly keep?: boolean };

/**
 * The ask for `workspace` while no model reaches a new session there; once one does, nothing, or with `keep` the
 * providers listed with Disconnect and Sign in (and nothing while loading). Keyed by its workspace: an ask made at one
 * place never shows at the next before that place answered.
 */
export function FirstLogin(props: FirstLoginProps) {
	return <FirstLoginAt key={props.workspace} {...props} />;
}

/** The ask at one workspace (see `FirstLogin`). */
function FirstLoginAt({ workspace, keep }: FirstLoginProps) {
	const { t } = useMessages(messages);
	const list = useHeld(SessionModels, { workspace, agents: "new" }, MODELS);
	const models = list.kind === "ready" ? list.held.data : undefined;
	// The providers' names, read only where the ask is kept: elsewhere no row shows them.
	const named = useHeld(SessionModels, keep === true ? { workspace, agents: "new" } : undefined, LISTED);
	const listed = named.kind === "ready" ? named.held.data.listed.rows : undefined;
	// A provider listed reaches them: the list keeps it while a provider coming makes the list incomplete again.
	const reached = models !== undefined && models.providers.length > 0;
	// Read up front: it decides what renders on every path (a holder reading a member must use it).
	const complete = models?.complete === true;
	// Whether the owner's area shows once a provider reaches them: where the drawer keeps it.
	const owns = !reached || keep === true;
	// Who may make a model provider here, and remove one: held only while the owner's area may show.
	const held = useWorkspace(owns ? workspace : undefined, NO_READ);
	// Present's (an inert holder has none, and gets no ask): watched, not read, so the hold stays theirs too.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, owns ? {} : undefined, KINDS);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	// The provider Disconnect asks about.
	const [leaving, setLeaving] = useState<{ readonly provider: ProviderId; readonly name: string }>();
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
	const failed = [list, named, held, view].find((hold) => hold.kind === "failed");
	if (owns && failed !== undefined) return <ErrorLine text={failed.error} />;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
	if (reached) {
		if (keep !== true || !maker) return sheet;
	} else {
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
	}
	const signIn = (
		<Button data-sessions-sign-in="" onClick={() => setAdding(true)}>
			{t("signIn")}
		</Button>
	);
	// Where the drawer doesn't keep the ask: the plain notice, gone once a provider reaches them.
	if (keep !== true)
		return (
			<>
				<EmptyState.Root data-sessions-first-login="owner">
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={3}>{t("noModelYet")}</EmptyState.Title>
						</EmptyState.Copy>
						<EmptyState.Actions>{signIn}</EmptyState.Actions>
					</EmptyState.Body>
				</EmptyState.Root>
				{sheet}
			</>
		);
	// Home's box keeps one shape whether or not a provider reaches them.
	return (
		<>
			<Stack align="stretch" data-sessions-first-login={reached ? undefined : "owner"} gap="small">
				<Heading level={3} size={4}>
					{t("loginTitle")}
				</Heading>
				{reached ? null : <Text>{t("noModelYet")}</Text>}
				{reached && listed !== undefined ? (
					<RowList>
						{listed.map(({ provider, name }) => (
							<ValueRow
								control={
									move === undefined ? undefined : (
										<Button
											data-sessions-disconnect={provider}
											density="compact"
											hierarchy="tertiary"
											onClick={() => setLeaving({ provider, name })}
										>
											{t("disconnect")}
										</Button>
									)
								}
								data={{ "data-sessions-provider": provider }}
								key={provider}
								label={name}
							/>
						))}
					</RowList>
				) : null}
				{/* A line over Sign in, a card's footer; none under the providers' list, whose last row's line already
				 splits it off. */}
				{reached && listed !== undefined ? null : <Separator />}
				<Stack align="end">{signIn}</Stack>
			</Stack>
			{sheet}
			{leaving === undefined || move === undefined ? null : (
				<ConfirmSheet
					act={t("disconnect")}
					data={{ "data-sessions-confirm-disconnect": leaving.provider }}
					onClose={() => setLeaving(undefined)}
					onConfirm={(ctx) => move.removeThing({ thing: leaving.provider }, ctx)}
					text={t("disconnectNote")}
					title={t("disconnectTitle", leaving.name)}
				/>
			)}
		</>
	);
}
