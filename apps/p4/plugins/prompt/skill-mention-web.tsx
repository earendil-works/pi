// The skill mention type on the page (target §18, "Mentions on the page"): the `@` source of skills, in the composer's
// own place only (a chip's place adds none; cmd+K opens none). It lists the skills an agent there gets: in a session
// those where the composer's conversation works (its main one's for cmd+K), before a session (the start screen) where
// the session will work, as the scope says it: `null`, This device at its home; left out, where a session made there
// would work (the nearest Session defaults' location, else This device at its home). The list comes from the server
// (`SkillsList`, held as the person: the machine rule decides; none for a reader the machine isn't given to), kept by
// the switches of the skills thing in effect at the place (none in effect: no skills). Skills whose file keeps them out
// of the agent's prompt are offered too: a person may name one. Ranked as `skill-search.ts` says. Its chip is the generic
// one, opening nothing.

import { type FacetSelf, idOf, withTicks } from "@earendil-works/p4/v1";
import type { MentionScope } from "@earendil-works/p4/v1/mentions";
import { BuildIcon, useHeld, useHeldOutcome, useLive, useRefState, useWatch } from "@earendil-works/p4/v1/web";
import { mentionType, type SourceProps } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import { SkillsKind, type SkillsSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type PlaceLocation,
	useConversationHere,
	useHomeHere,
	useInEffect,
	useNewSessionHere,
} from "./place-location.tsx";
import { SkillMention, type SkillSubject } from "./skill-mention.ts";
import { matchingSkills } from "./skill-search.ts";
import { useSkillsSwitches } from "./skills-form.tsx";
import { SkillsList } from "./skills-list.ts";

/** Registers the skill mention type's page side: its source. */
export function skillMentionPage(self: FacetSelf): void {
	mentionType(self, SkillMention, {
		title: messages.message("skillsTitle"),
		Icon: BuildIcon,
		Source: SkillSource,
		describe: () => messages.message("skillMention"),
	});
}

/** What the source's parts are rendered with. */
type Props = SourceProps<SkillSubject>;

/** The skills matching the query in the composer's own place (see the file's head); elsewhere nothing. */
function SkillSource(props: Props) {
	const { base, purpose, where, scope } = props;
	if (!base || purpose === "open") return <Located {...props} location={NOWHERE} />;
	if (where.session !== undefined) return <SessionScope {...props} />;
	if (scope.location === null) return <HomeScope {...props} />;
	if (scope.location === undefined) return <NewSessionScope {...props} />;
	return <Located {...props} location={{ kind: "at", ...scope.location }} />;
}

/** Nowhere to look: nothing found. */
const NOWHERE: PlaceLocation = { kind: "nowhere" };

/** In a session: where the composer's conversation works. */
function SessionScope(props: Props) {
	// `SkillSource` renders it only inside a session.
	return <Located {...props} location={useConversationHere(props.where.session!, props.where.conversation)} />;
}

/** Before a session, at This device's home. */
function HomeScope(props: Props) {
	return <Located {...props} location={useHomeHere(props.scope.workspace)} />;
}

/** Before a session, where a session made at the scope's workspace would work. */
function NewSessionScope(props: Props) {
	return <Located {...props} location={useNewSessionHere(props.scope.workspace)} />;
}

/** The skills at `location`, once it is known: nothing found where there is none. */
function Located(props: Props & { readonly location: PlaceLocation }) {
	const { location, query, report } = props;
	useEffect(() => {
		// Not known yet: still looking (`done: false`); nowhere to look: nothing found.
		if (location.kind !== "at") report({ query, items: [], done: location.kind !== "reading" });
	}, [location.kind, query, report]);
	if (location.kind !== "at") return null;
	return <Listed {...props} at={location} />;
}

/** The skills the server finds at `at`, kept by the switches in effect at the scope's workspace. */
function Listed({ scope, query, report, at }: Props & { readonly at: Extract<PlaceLocation, { kind: "at" }> }) {
	const held = useHeldOutcome(SkillsList, { workspace: scope.workspace, machine: at.machine, folder: at.folder });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const found = useWatch(useLive(ref)?.skills);
	const switches = useSwitchesInEffect(scope);
	// No Use on the machine (refused, denied, withdrawn): the person can't list it, so nothing is found.
	const refused =
		held.kind === "refused" || state?.kind === "ended" || (state?.kind === "failed" && state.cause.kind === "denied");
	useEffect(() => {
		if (refused || switches === null || found?.kind === "failed") report({ query, items: [], done: true });
		else if (found?.kind !== "found" || switches === undefined) report({ query, items: [], done: false });
		else report({ query, items: matchingSkills(found, switches, query), done: true });
	}, [refused, found, switches, query, report]);
	return null;
}

/**
 * The switches of the skills thing in effect at `scope`'s workspace as the reader sees it: `undefined` while not known,
 * `null` with none in effect (no skills apply there).
 */
function useSwitchesInEffect(scope: MentionScope): SkillsSwitches | null | undefined {
	const row = useInEffect(scope.workspace, SkillsKind);
	const thing = row === undefined || row === null ? undefined : idOf(SkillsKind, row);
	const ref = useLive(
		useHeld(SkillsKind.contract, thing === undefined ? undefined : { workspace: scope.workspace, thing }),
	);
	const switches = useSkillsSwitches(ref === undefined ? undefined : withTicks(ref, "read"));
	return row === null ? null : switches;
}
