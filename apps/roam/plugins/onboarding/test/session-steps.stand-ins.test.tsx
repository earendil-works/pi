// The session part of the walk (`steps/session.tsx` … `steps/anywhere.tsx`, `session-frame.tsx`, `tour-chat.tsx`) on
// page stand-ins, Home's tokens, the transcript's and the things layer's drawn by stand-ins that show what they were
// given: the session made on arrival once, made anew only on a press; nothing called before a press; the tour's Share
// in the composer's footer opening the session's invite sheet, its tip going on by Not now or once the sheet closed;
// the end's way on, finishing the track; the session's frame in Global's box with Global's copies flowing in, the
// agent once placed (its square taking the hero's name); nothing read is left unused (the page fails a case on such a
// warning).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	ordered,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionDefaultsKind,
	SessionPresence,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	type StandInPlace,
	type StandInThing,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { CodingToolsKind, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "@earendil-works/pi-roam/v1/tools";
import { componentOf, ErrorLine, Invite } from "@earendil-works/pi-roam/v1/web";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import {
	SquareGroup,
	type SquareGroupProps,
	ThingSquare,
	type ThingSquareProps,
} from "@earendil-works/pi-roam/v1/web/home";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	type SessionComposerProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor as waitForEver } from "@testing-library/dom";
import { type ReactNode, useImperativeHandle } from "react";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { GlobalStage } from "../global-stage.tsx";
import { SessionMap } from "../session-frame.tsx";
import type { Opening, StepProps, TourMoves } from "../step-props.ts";
import { SessionStep } from "../steps/session.tsx";
import { TourShare } from "../steps/share.tsx";
import type { StepState, TourStep } from "../steps.ts";
import { TourChat } from "../tour-chat.tsx";
import type { SessionFact, TourFacts } from "../tour-facts.ts";
import { GLOBAL_THINGS } from "./global-things-stand-in.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const anna = ids.person("anna");
const PI_KIND = ids.kind("pi.things.pi");
const TOOLS = ids.thing("tools", CodingToolsKind);
/** Where the session works: a folder on This device (as the server stores a placed location). */
const HERE: Location = {
	machine: "device" as Location["machine"],
	folder: "/Users/anna/code" as Location["folder"],
};

/** A thing named `name`, the reader let in. */
function thing(id: string, kind: { readonly name: StandInThing["kind"] }, name: string, hidden = false): StandInThing {
	return { thing: ids.thing(id), kind: kind.name, name, ticks: ["read"], hidden };
}

/** The tour's session with `things` living in it. */
function sessionPlace(things: readonly StandInThing[]): StandInPlace {
	return { workspace: session, kind: SessionWorkspace.name, name: "My first session", things };
}

/** A's per-conversation choices and conversations, by key: none chosen, none reported. */
const Settings = ordered(ConversationSetting, { key: ["conversation"] });
const Conversations = ordered(ConversationInfo, { key: ["conversation"] });

/** The session's agent thing: its main conversation the root one, working at `location`. */
function agentThing(location: Location | null): readonly StandIn[] {
	const settings = standInRows("settings", Settings, []);
	const conversations = standInRows("conversations", Conversations, []);
	return [
		settings,
		conversations,
		standIn(AgentKind, ({ self, answer }) => ({
			conversations: conversations.list(self, "conversations").value,
			subagents: constant({ rows: [], moreAfter: false }),
			archivedSubagents: constant({ rows: [], moreAfter: false }),
			settings: settings.list(self, "settings").value,
			model: constant(null),
			location: constant(location),
			main: constant(ROOT_CONVERSATION),
			setModel: (args, ctx) => answer("setModel", args, ctx),
			moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
			setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
			setMain: (args, ctx) => answer("setMain", args, ctx),
			addAgent: (args, ctx) => answer("addAgent", args, ctx),
			setTools: (args, ctx) => answer("setTools", args, ctx),
			archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
		})),
	];
}

/** The session's presence, served to anyone. */
const PRESENCE: StandIn = {
	serve: (host) =>
		host.serve(SessionPresence, () => ({ count: constant(1), first: constant([]) }), {
			admit: () => constant(allow({})),
		}),
};

/** Global's coding tools, `disabled` switched off. */
function codingTools(disabled: readonly ("read" | "write" | "edit" | "bash")[]): StandIn {
	return standIn(CodingToolsKind, () => ({
		disabled: () => constant([...disabled]),
		maxLines: () => constant(DEFAULT_MAX_LINES),
		maxBytes: () => constant(DEFAULT_MAX_BYTES),
		switchTool: async () => [...disabled],
		configure: async () => ({ maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES }),
	}));
}

/** Pi's Radius thing, signed in: the tour's Share shares only then. */
const RADIUS: StandInThing = {
	thing: ids.thing("radius", RadiusAccount),
	kind: RadiusAccount.name,
	name: "Radius",
	ticks: ["manage"],
};
const SIGNED_IN = standIn(RadiusAccount, ({ answer }) => ({
	account: () =>
		constant({
			status: "signedIn",
			user: "anna@example.com",
			organization: "Example",
			gateway: "https://radius.example",
		}),
	sync: () => constant(true),
	listing: () => constant({ kind: "none" }),
	machines: () => constant({ rows: [], moreAfter: false }),
	models: () => constant(true),
	tools: () => constant(false),
	remote: () => constant(false),
	remoteStatus: () => constant({ status: "off" }),
	remoteName: () => constant({ chosen: null, device: "studio" }),
	device: () => constant({ kind: "off" }),
	signIn: (args, ctx) => answer("signIn", args, ctx),
	signOut: (args, ctx) => answer("signOut", args, ctx),
	setSync: (args, ctx) => answer("setSync", args, ctx),
	addMachine: (args, ctx) => answer("addMachine", args, ctx),
	enroll: (args, ctx) => answer("enroll", args, ctx),
	setModels: (args, ctx) => answer("setModels", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	setRemote: (args, ctx) => answer("setRemote", args, ctx),
	setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
	setDevice: (args, ctx) => answer("setDevice", args, ctx),
	replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
	manageDevice: (args, ctx) => answer("manageDevice", args, ctx),
}));

/** The calls' answers: a thing hidden. */
const ANSWERS: StandInAnswers = (call) => (call.method === "hideThing" ? null : undefined);

/** A square as given: its name, tone, ring, light, view-transition name, size and caption. */
function SquareStandIn({ thing: shown, tone, active, light, morph, size, caption }: ThingSquareProps) {
	return (
		<li
			data-active={active ? "" : undefined}
			data-caption={caption === undefined ? undefined : [caption.title, caption.line].filter(Boolean).join(" · ")}
			data-morph={morph}
			data-size={size ?? "medium"}
			data-light={light.kind === "arriving" ? `arriving ${light.delay}` : light.kind}
			data-square={shown.name}
			data-tone={tone ?? "own"}
		>
			{shown.name}
		</li>
	);
}

/** A group as given: its label and squares. */
function GroupStandIn({ label, children }: SquareGroupProps) {
	return (
		<section data-group={label}>
			<ol>{children}</ol>
		</section>
	);
}

/** The invite sheet as given: its workspace, a press closing it. */
function InviteStandIn({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	return (
		<button data-invite={workspace} onClick={onClose} type="button">
			Close
		</button>
	);
}

/** The failure line as given. */
function ErrorStandIn({ text }: { readonly text?: string }) {
	return text === undefined ? null : <p data-error-line="">{text}</p>;
}

/** A composer handle doing nothing. */
const HANDLE: SessionComposerHandle = {
	quote: () => undefined,
	insert: () => undefined,
	fill: () => undefined,
	pickModel: () => undefined,
};

/** The session's composer: its conversation. */
function ComposerStandIn({ conversation, ref }: SessionComposerProps) {
	useImperativeHandle(ref, () => HANDLE, []);
	return <div data-composer={conversation} />;
}

/** The coding app's who-is-here chip: a Share press of its own, which marks the page when it opens its sheet. */
function HereStandIn({ session }: { readonly session: SessionId }) {
	return (
		<button
			data-coding-here={session}
			onClick={(event) => event.currentTarget.setAttribute("data-chip-sheet", "")}
			type="button"
		>
			Share
		</button>
	);
}

/** The transcript: its conversation. */
function TranscriptStandIn({ conversation }: { readonly conversation: ConversationKey | undefined }) {
	return <div data-transcript={conversation ?? "loading"} />;
}

/** A part drawing its children (the drop zone, the dock). */
function Around({ children }: { readonly children: ReactNode }) {
	return children;
}

/** The moves a step made: Next, each `openSession` and `finish`. */
type Moved = { next: number; opened: number; finished: number };

/** The moves of a step, each counted in `moved`. */
function movesOf(moved: Moved): TourMoves {
	return {
		next: () => moved.next++,
		openSession: () => moved.opened++,
		finish: () => moved.finished++,
	};
}

/** The session live in Pi. */
function live(): SessionFact {
	return { kind: "live", session, name: "My first session", parent: pi };
}

/** Facts with a provider and a model, the session as given. */
function factsOf(sessionFact: SessionFact): TourFacts {
	return {
		provider: true,
		defaultsModel: true,
		session: sessionFact.kind === "live",
		agent: sessionFact.kind === "live",
		asked: false,
		sessionFact,
	};
}

/** The props of `step`, Now unless `state` says, its moves counted in `moved`. */
function propsOf(
	step: TourStep,
	facts: TourFacts,
	moved: Moved,
	{ state = { kind: "now" }, opening = { kind: "idle" } }: { state?: StepState; opening?: Opening } = {},
): StepProps {
	return {
		pi,
		step,
		state,
		facts,
		session: facts.sessionFact.kind === "live" ? session : null,
		progress: undefined,
		opening,
		moves: movesOf(moved),
		placed: true,
	};
}

/** Fresh counts of the moves. */
function noMoves(): Moved {
	return { next: 0, opened: 0, finished: 0 };
}

/** The session's frame on `step`, its thing placed or not, in the stage the shell draws it in. */
function InBox({
	facts,
	step,
	placed = true,
}: {
	readonly facts: TourFacts;
	readonly step: TourStep;
	readonly placed?: boolean;
}) {
	return (
		<GlobalStage furthest={step} pi={pi}>
			<SessionMap facts={facts} pi={pi} placed={placed} step={step} />
		</GlobalStage>
	);
}

/** The squares drawn, in order, each `name*` when ringed, with its tone where it is not its own. */
function squares(): string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => {
		const tone = square.dataset.tone === "own" ? "" : ` (${square.dataset.tone})`;
		return `${square.dataset.square}${square.hasAttribute("data-active") ? "*" : ""}${tone}`;
	});
}

/** `waitFor` with a bound: a case that never comes true fails in 3 s with its last error, not at the test's timeout. */
function waitFor<T>(callback: () => T): Promise<T> {
	return waitForEver(callback, { timeout: 3000 });
}

/** The button whose data attribute `name` is set. */
function pressable(name: string): HTMLButtonElement | HTMLAnchorElement | null {
	return document.querySelector<HTMLButtonElement | HTMLAnchorElement>(`[${name}]`);
}

describe("the session steps", () => {
	let page: PageStandIns | undefined;
	const conversations: ConversationStandIn[] = [];
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
		for (const each of conversations.splice(0)) await each.close(context);
	});

	/** The page at Pi holding `children` and Global's coding tools, serving `serve` beside the agent. */
	async function opened(
		children: readonly StandInPlace[] = [],
		{
			location = HERE,
			serve = [],
			radius = false,
		}: { location?: Location | null; serve?: readonly StandIn[]; radius?: boolean } = {},
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner: true },
				tree: {
					workspace: pi,
					kind: PI_KIND,
					name: "Root",
					things: [
						{ thing: TOOLS, kind: CodingToolsKind.name, name: "Coding tools", ticks: ["read"] },
						thing("defaults", SessionDefaultsKind, "Session defaults"),
						...(radius ? [RADIUS] : []),
					],
					children,
				},
				serve: [...agentThing(location), PRESENCE, codingTools(["bash"]), ...(radius ? [SIGNED_IN] : []), ...serve],
				answers: ANSWERS,
				components: [
					componentOf(ThingSquare, SquareStandIn),
					componentOf(SquareGroup, GroupStandIn),
					componentOf(Invite, InviteStandIn),
					componentOf(SessionHere, HereStandIn),
					componentOf(ErrorLine, ErrorStandIn),
					componentOf(Transcript, TranscriptStandIn),
					componentOf(SessionComposer, ComposerStandIn),
					componentOf(AttachDrop, Around),
					componentOf(TranscriptDock, Around),
					GLOBAL_THINGS,
				],
			},
			context,
		);
		return page;
	}

	describe("session", () => {
		it("makes the session on arrival once, saying so while it is made", async () => {
			const at = await opened();
			const moved = noMoves();
			at.render(<SessionStep {...propsOf("session", factsOf({ kind: "none" }), moved)} />);
			await waitFor(() => assert.equal(moved.opened, 1));
			// Once, also where React runs the effect twice (its development check).
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(moved.opened, 1);
			assert.equal(pressable("data-tour-making")?.textContent, "Making your session…");
		});

		it("makes nothing while its facts are read", async () => {
			const at = await opened();
			const moved = noMoves();
			at.render(
				<SessionStep {...propsOf("session", factsOf({ kind: "none" }), moved, { state: { kind: "loading" } })} />,
			);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(moved.opened, 0);
		});

		it("makes a gone session anew only on the press", async () => {
			const at = await opened();
			const moved = noMoves();
			at.render(<SessionStep {...propsOf("session", factsOf({ kind: "gone" }), moved)} />);
			const button = await waitFor(() => at.screen.getByRole("button", { name: "Make a new one" }));
			assert.equal(moved.opened, 0);
			await at.user.click(button);
			assert.equal(moved.opened, 1);
		});

		it("shows a refused make's words with Make a new one", async () => {
			const at = await opened();
			const moved = noMoves();
			const opening: Opening = { kind: "failed", error: "No room" };
			at.render(<SessionStep {...propsOf("session", factsOf({ kind: "none" }), moved, { opening })} />);
			await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, "No room"));
			assert.ok(at.screen.getByRole("button", { name: "Make a new one" }));
			assert.equal(moved.opened, 0);
		});
	});

	describe("share", () => {
		it("is the who-is-here chip, its press its own without a tip", async () => {
			const at = await opened();
			at.render(<TourShare pi={pi} session={session} tip={undefined} />);
			const chip = await waitFor(() => at.screen.getByRole("button", { name: "Share" }));
			assert.equal(chip.dataset.codingHere, sessionOf(session));
			await at.user.click(chip);
			assert.ok(chip.hasAttribute("data-chip-sheet"), "the chip's own sheet");
			assert.ok(document.querySelector("[data-invite]") === null, "not the tour's sheet");
			assert.ok(document.querySelector("[data-tour-tip]") === null, "no tip");
		});

		it("opens the tour's invite sheet on a press on the chip while its tip waits, and goes on once it closed", async () => {
			const at = await opened([], { radius: true });
			let done = 0;
			at.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			await waitFor(() => assert.ok(pressable("data-tour-share-now"), "Radius signed in: Share"));
			const chip = document.querySelector<HTMLButtonElement>("[data-coding-here]")!;
			await at.user.click(chip);
			assert.ok(!chip.hasAttribute("data-chip-sheet"), "not the chip's sheet");
			const sheet = await waitFor(() => document.querySelector<HTMLButtonElement>("[data-invite]"));
			assert.equal(sheet?.dataset.invite, session);
			await at.user.click(sheet!);
			assert.equal(done, 1);
		});

		it("has only Next in its tip, going on at once, while Radius isn't signed in", async () => {
			const at = await opened();
			let done = 0;
			at.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			await waitFor(() => assert.ok(pressable("data-tour-tip-next")));
			assert.ok(pressable("data-tour-share-now") === null, "no Share");
			await at.user.click(pressable("data-tour-tip-next")!);
			assert.equal(done, 1);
		});

		it("goes on from its tip by Not now, or once the sheet its Share opened closed", async () => {
			const at = await opened([], { radius: true });
			let done = 0;
			at.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			await waitFor(() =>
				assert.match(
					document.querySelector("[data-tour-tip]")?.textContent ?? "",
					/^Any session in Pi Roam can be shared with anyone\./,
				),
			);
			await waitFor(() => assert.ok(pressable("data-tour-not-now")));
			await at.user.click(pressable("data-tour-not-now")!);
			assert.equal(done, 1);
			await at.user.click(pressable("data-tour-share-now")!);
			// The tip fades out (the popup's closing), then is gone while the sheet shows.
			await waitFor(() =>
				assert.ok(document.querySelector("[data-tour-tip]") === null, "the tip gone while the sheet shows"),
			);
			await at.user.click(await waitFor(() => document.querySelector<HTMLButtonElement>("[data-invite]")!));
			assert.equal(done, 2);
		});
	});

	describe("the embedded session", () => {
		it("shows the main conversation, the tour's Share on its own line above the composer", async () => {
			const conversation = await conversationStandIn(sessionOf(session), context);
			conversations.push(conversation);
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])], {
				serve: [conversation.standIn],
			});
			at.render(
				<TourChat
					asked={false}
					intro={null}
					onOpen={() => {}}
					session={session}
					share={<span data-share-here="" />}
				>
					{null}
				</TourChat>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-composer]")));
			const composer = document.querySelector("[data-composer]")!;
			const share = document.querySelector("[data-share-here]");
			assert.ok(share !== null && !composer.contains(share), "outside the composer");
			assert.ok(share.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING, "above it");
			assert.equal(document.querySelector<HTMLElement>("[data-transcript]")?.dataset.transcript, ROOT_CONVERSATION);
			assert.ok(!at.log.calls.some((call) => call.method === "submit"), "nothing sent");
		});
	});

	describe("the session's frame", () => {
		/** The session holding its agent and a widget, Global's coding tools disabled there. */
		const THINGS = [thing("agent", AgentKind, "Agent"), thing("clock", WidgetKind, "Clock")];

		it("lets Global's copies flow in one after another on the session step, no agent yet", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<InBox facts={factsOf(live())} step="session" />);
			await waitFor(() => assert.equal(squares().length, 2));
			assert.deepEqual(squares(), ["Session defaults (copy)", "Coding tools (copy)"]);
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => square.dataset.light),
				["arriving 350", "arriving 470"],
			);
			assert.equal(document.querySelector("[data-tour-session-frame] h3")?.textContent, "Session");
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => square.dataset.size),
				["medium", "medium"],
			);
		});

		it("comes in once: shown again (Back, then Next) it stands in place, its copies lit", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<InBox facts={factsOf(live())} step="session" />);
			await waitFor(() => assert.equal(squares().length, 2));
			assert.ok(!document.querySelector("[data-tour-session-frame]")?.hasAttribute("data-settled"), "rises in");
			at.render(<InBox facts={factsOf(live())} step="places" />);
			await waitFor(() => assert.equal(squares().length, 0));
			at.render(<InBox facts={factsOf(live())} step="session" />);
			await waitFor(() => assert.equal(squares().length, 2));
			assert.ok(document.querySelector("[data-tour-session-frame]")?.hasAttribute("data-settled"), "in place");
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => square.dataset.light),
				["lit", "lit"],
			);
		});

		it("shows the agent on the agent step once placed, its square taking the hero's name", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<InBox facts={factsOf(live())} placed={false} step="agent" />);
			await waitFor(() => assert.equal(squares().length, 2));
			at.render(<InBox facts={factsOf(live())} step="agent" />);
			await waitFor(() => assert.equal(squares().length, 3));
			assert.deepEqual(squares(), ["Session defaults (copy)", "Coding tools (copy)", "Agent*"]);
			const agent = document.querySelector<HTMLElement>('[data-square="Agent"]');
			assert.deepEqual(
				[agent?.dataset.morph, agent?.dataset.size, agent?.dataset.caption],
				// Named "Agent", its caption says it once.
				["thing-agent", "medium", "Agent"],
			);
		});

		it("shows Global's copies and a widget living there", async () => {
			const at = await opened([sessionPlace(THINGS)]);
			at.render(<InBox facts={factsOf(live())} step="anywhere" />);
			await waitFor(() => assert.equal(squares().length, 4));
			assert.deepEqual(squares(), ["Session defaults (copy)", "Coding tools (copy)", "Clock", "Agent"]);
			assert.ok(document.querySelector("[data-morph]") === null, "no morph name off the agent step");
			assert.equal(document.querySelector<HTMLElement>('[data-square="Clock"]')?.dataset.caption, "Clock · App");
		});

		it("draws nothing before the session step, a session made already", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<InBox facts={factsOf(live())} step="places" />);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.ok(document.querySelector("[data-tour-session-frame]") === null, "no frame");
		});

		it("draws nothing while the session is not live", async () => {
			const at = await opened();
			at.render(<InBox facts={factsOf({ kind: "gone" })} step="make" />);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.ok(document.querySelector("[data-tour-session-frame]") === null, "no frame");
		});
	});
});
