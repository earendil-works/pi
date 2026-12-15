// The first-login ask (`FirstLogin`, target §20, §21): shown when no model provider reaches a new session's agents. It
// reads `SessionModels`' list only, never a provider's models, which a picker's hooks follow. The one ask for every
// built-in drawing it (the coding app's start, a project's view, Home). For the owner it is one compact area: "Models",
// one line, then its ways in as a right-aligned row: the quieter one the drawer passes (the login import's button),
// "or", then Sign in, the primary, last. Where the drawer keeps the area (`keep`: Home), it stays once a provider
// reaches them: each provider a row with Disconnect (deleting it, as Settings' Delete does, behind the same question),
// then the same row of ways in, to add more.

import { Button, EmptyState, Heading, Separator, Stack, Text } from "@earendil-works/elanor-react";
import { ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV4, type ProviderId, SessionModels } from "@earendil-works/p4/v1/providers";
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
import { type ReactNode, useState } from "react";
import styles from "./first-login.module.css";
import { messages } from "./messages.ts";

/** What the ask reads of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;

/** What a kept ask (Home's) reads besides: each provider with its name, for its rows. */
const LISTED = ["listed"] as const;

/** What the ask reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

const NO_READ = [] as const;

/** What `FirstLogin` takes (see its contract token). */
type FirstLoginProps = {
	readonly workspace: WorkspaceId;
	readonly importButton?: ReactNode;
	readonly keep?: boolean;
};

/**
 * The ask for `workspace` while no model reaches a new session there, with `importButton` as its second way in before
 * Sign in; once one does, "Models" with `importButton` alone, in the same place, or with `keep` the providers listed
 * with Disconnect and every way in (and nothing while loading). Keyed by its workspace: an ask made at one place never
 * shows at the next before that place answered.
 */
export function FirstLogin(props: FirstLoginProps) {
	return <FirstLoginAt key={props.workspace} {...props} />;
}

/** The ask at one workspace (see `FirstLogin`). */
function FirstLoginAt({ workspace, importButton, keep }: FirstLoginProps) {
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
	// Once asked here, the ask stays while the list is incomplete (a provider coming, its rows loading), and once one
	// is listed the import stays, so an import under way (its sheet, its outcome) is never mounted anew. Where no ask
	// showed (a provider reached them before), the import doesn't either: no ask lingers above a start screen.
	const [asked, setAsked] = useState(false);
	if (!reached && complete && !asked) setAsked(true);
	// The provider's add sheet stays while it is open, also once a provider coming reaches them meanwhile.
	const sheet = adding ? (
		<AddThing
			kind={ModelProviderV4}
			onAdded={() => setAdding(false)}
			onClose={() => setAdding(false)}
			workspace={workspace}
		/>
	) : null;
	const failed = [list, named, held, view].find((hold) => hold.kind === "failed");
	if (owns && failed !== undefined) return <ErrorLine text={failed.error} />;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV4.name) === true;
	if (reached) {
		if (keep === true ? !maker : importButton === undefined || !asked) return sheet;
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
	// One shape whether or not a provider reaches them: the import keeps its place, so it is not mounted anew (and its
	// outcome lost) when its own import makes the first login.
	return (
		<>
			<Stack align="stretch" data-sessions-first-login={reached ? undefined : "owner"} gap="small">
				<Heading level={3} size={4}>
					{t("loginTitle")}
				</Heading>
				{reached ? null : <Text>{t(importButton === undefined ? "noModelYet" : "noModelYetImport")}</Text>}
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
				{/* A line over the buttons only in Home's box (`keep`), a card's footer; none under the providers' list, whose
				 last row's line already splits it off, and none bare above a composer. */}
				{keep !== true || (reached && listed !== undefined) ? null : <Separator />}
				<Stack align="end">
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						{importButton}
						{owns && importButton !== undefined ? <span className={styles.or}>{t("orSeparator")}</span> : null}
						{owns ? (
							<Button data-sessions-sign-in="" onClick={() => setAdding(true)}>
								{t("signIn")}
							</Button>
						) : null}
					</Stack>
				</Stack>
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
