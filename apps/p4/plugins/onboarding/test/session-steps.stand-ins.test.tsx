// The session part of the walk (`steps/session.tsx` … `steps/plugins.tsx`, `session-frame.tsx`, `tour-chat.tsx`) on page
// stand-ins, Home's tokens, the transcript's and the things layer's drawn by stand-ins that show what they were given:
// the session made on arrival once, made anew only on a press; nothing called before a press; the coding tools
// disabled in the session; a project made at the session's folder and the session moved into it, in that order;
// instructions made in the project; Share opened on the project (coding) or the session (craft); the end's ways on,
// each finishing the track; each step's prompt (`promptOf`) filled into the embedded session's composer; the session's
// frame in Global's box with Global's copies flowing in, the agent once placed (its square taking the hero's name), the
// copy disabled there struck through, the project's frame around it; nothing read is left unused (the page fails a
// case on such a warning).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	ordered,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionDefaultsKind,
	SessionPresence,
	SessionWorkspace,
} from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	type StandInPlace,
	type StandInThing,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "@earendil-works/p4/v1/tools";
import { componentOf, ErrorLine, ManageDialog } from "@earendil-works/p4/v1/web";
import { SquareGroup, type SquareGroupProps, ThingSquare, type ThingSquareProps } from "@earendil-works/p4/v1/web/home";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	type SessionComposerProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/p4/v1/web/transcript";
import { waitFor as waitForEver } from "@testing-library/dom";
import { type ReactNode, useImperativeHandle } from "react";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { GlobalStage } from "../global-stage.tsx";
import { SessionMap } from "../session-frame.tsx";
import type { Opening, StepProps, TourMoves } from "../step-props.ts";
import { DisableStep } from "../steps/disable.tsx";
import { InstructionsStep } from "../steps/instructions.tsx";
import { PluginsStep } from "../steps/plugins.tsx";
import { ProjectStep } from "../steps/project.tsx";
import { SessionStep } from "../steps/session.tsx";
import { ShareStep } from "../steps/share.tsx";
import type { StepState, TourStep, Track } from "../steps.ts";
import { promptOf, TourChat } from "../tour-chat.tsx";
import type { ProjectFact, SessionFact, TourFacts } from "../tour-facts.ts";
import { GLOBAL_THINGS } from "./global-things-stand-in.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const project = ids.workspace("project");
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

/** The calls' answers: a project made, a session moved, a thing hidden or made. */
const ANSWERS: StandInAnswers = (call) => {
	switch (call.method) {
		case "makeWorkspace":
			return { workspace: project };
		case "moveWorkspace":
			return { roles: 0, invites: 0 };
		case "hideThing":
			return null;
		case "makeThing":
			return { thing: ids.thing("pirate", InstructionsKind) };
		default:
			return undefined;
	}
};

/** A square as given: its name, tone, ring, light, view-transition name, size and caption. */
function SquareStandIn({ thing: shown, tone, active, light, morph, size, caption }: ThingSquareProps) {
	return (
		<li
			data-active={active ? "" : undefined}
			data-caption={caption === undefined ? undefined : `${caption.title} · ${caption.line}`}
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

/** Share as given: its workspace, a press closing it. */
function ManageStandIn({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	return (
		<button data-manage={workspace} onClick={onClose} type="button">
			Close
		</button>
	);
}

/** The failure line as given. */
function ErrorStandIn({ text }: { readonly text?: string }) {
	return text === undefined ? null : <p data-error-line="">{text}</p>;
}

/** What the composer stand-in was given: each fill of its draft, in order. */
const filled: string[] = [];

/** A composer handle recording its fills. */
const HANDLE: SessionComposerHandle = {
	quote: () => undefined,
	insert: () => undefined,
	fill: (text) => {
		filled.push(text);
	},
	pickModel: () => undefined,
};

/** The session's composer: its conversation, its handle the recording one. */
function ComposerStandIn({ conversation, ref }: SessionComposerProps) {
	useImperativeHandle(ref, () => HANDLE, []);
	return <div data-composer={conversation} />;
}

/** The transcript: its conversation. */
function TranscriptStandIn({ conversation }: { readonly conversation: ConversationKey | undefined }) {
	return <div data-transcript={conversation ?? "loading"} />;
}

/** A part drawing its children (the drop zone, the dock). */
function Around({ children }: { readonly children: ReactNode }) {
	return children;
}

/** The moves a step made: Next, the choices, each `openSession` and `finish`. */
type Moved = { next: number; chosen: Track[]; opened: number; finished: number };

/** The moves of a step, each counted in `moved`. */
function movesOf(moved: Moved): TourMoves {
	return {
		next: () => moved.next++,
		choose: (track) => moved.chosen.push(track),
		openSession: () => moved.opened++,
		finish: () => moved.finished++,
	};
}

/** The session live in Pi, or in the project. */
function live(parent: WorkspaceId = pi): SessionFact {
	return { kind: "live", session, name: "My first session", parent };
}

/** The project the session sits in. */
const IN_PROJECT: ProjectFact = { kind: "in", project, name: "My first project" };

/** Facts with a provider and a model, the session and the project as given, the rest as `extra` says. */
function factsOf(
	sessionFact: SessionFact,
	projectFact: ProjectFact = { kind: "none" },
	extra: Partial<TourFacts> = {},
): TourFacts {
	return {
		provider: true,
		defaultsModel: true,
		session: sessionFact.kind === "live",
		agent: sessionFact.kind === "live",
		toolsDisabled: false,
		widget: false,
		project: projectFact.kind === "in",
		instructions: false,
		shared: false,
		sessionShared: false,
		sessionFact,
		projectFact,
		...extra,
	};
}

/** The props of `step` in `track`, Now unless `state` says, its moves counted in `moved`. */
function propsOf(
	step: TourStep,
	track: Track,
	facts: TourFacts,
	moved: Moved,
	{ state = { kind: "now" }, opening = { kind: "idle" } }: { state?: StepState; opening?: Opening } = {},
): StepProps {
	return {
		pi,
		step,
		track,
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
	return { next: 0, chosen: [], opened: 0, finished: 0 };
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
			<SessionMap facts={facts} pi={pi} placed={placed} step={step} track="coding" />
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

/** The page's calls of `method`, each with its arguments and the workspace it was made on. */
function callsOf(at: PageStandIns, method: string) {
	return at.log.calls
		.filter((call) => call.method === method)
		.map((call) => ({ workspace: call.params.workspace, args: call.args }));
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
		filled.length = 0;
	});

	/** The page at Pi holding `children` and Global's coding tools, serving `serve` beside the agent. */
	async function opened(
		children: readonly StandInPlace[] = [],
		{ location = HERE, serve = [] }: { location?: Location | null; serve?: readonly StandIn[] } = {},
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner: true },
				tree: {
					workspace: pi,
					kind: PI_KIND,
					name: "Root",
					makes: [Project.name],
					things: [
						{ thing: TOOLS, kind: CodingToolsKind.name, name: "Coding tools", ticks: ["read"] },
						thing("defaults", SessionDefaultsKind, "Session defaults"),
					],
					children,
				},
				serve: [...agentThing(location), PRESENCE, codingTools(["bash"]), ...serve],
				answers: ANSWERS,
				components: [
					componentOf(ThingSquare, SquareStandIn),
					componentOf(SquareGroup, GroupStandIn),
					componentOf(ManageDialog, ManageStandIn),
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
			at.render(<SessionStep {...propsOf("session", "coding", factsOf({ kind: "none" }), moved)} />);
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
				<SessionStep
					{...propsOf("session", "coding", factsOf({ kind: "none" }), moved, { state: { kind: "loading" } })}
				/>,
			);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(moved.opened, 0);
		});

		it("makes a gone session anew only on the press", async () => {
			const at = await opened();
			const moved = noMoves();
			at.render(<SessionStep {...propsOf("session", "coding", factsOf({ kind: "gone" }), moved)} />);
			const button = await waitFor(() => at.screen.getByRole("button", { name: "Make a new one" }));
			assert.equal(moved.opened, 0);
			await at.user.click(button);
			assert.equal(moved.opened, 1);
		});

		it("shows a refused make's words with Make a new one", async () => {
			const at = await opened();
			const moved = noMoves();
			const opening: Opening = { kind: "failed", error: "No room" };
			at.render(<SessionStep {...propsOf("session", "coding", factsOf({ kind: "none" }), moved, { opening })} />);
			await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, "No room"));
			assert.ok(at.screen.getByRole("button", { name: "Make a new one" }));
			assert.equal(moved.opened, 0);
		});
	});

	describe("disable", () => {
		it("disables Global's coding tools in the session on the press, nothing before", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<DisableStep {...propsOf("disable", "coding", factsOf(live()), noMoves())} />);
			const button = await waitFor(() => at.screen.getByRole("button", { name: "Disable the coding tools here" }));
			assert.deepEqual(callsOf(at, "hideThing"), []);
			await at.user.click(button);
			await waitFor(() =>
				assert.deepEqual(callsOf(at, "hideThing"), [{ workspace: session, args: { thing: TOOLS, shown: false } }]),
			);
		});

		it("offers nothing more once they are disabled", async () => {
			const at = await opened([sessionPlace([])]);
			const facts = factsOf(live(), undefined, { toolsDisabled: true });
			at.render(<DisableStep {...propsOf("disable", "coding", facts, noMoves())} />);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.ok(at.screen.queryByRole("button") === null, "no press");
		});
	});

	describe("project", () => {
		it("makes a project at the session's folder, then moves the session into it", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])]);
			at.render(<ProjectStep {...propsOf("project", "coding", factsOf(live()), noMoves())} />);
			const button = await waitFor(() => at.screen.getByRole("button", { name: "Make a project" }));
			assert.deepEqual(
				at.log.calls.map((call) => call.method).filter((method) => method.endsWith("Workspace")),
				[],
			);
			await at.user.click(button);
			await waitFor(() => assert.equal(callsOf(at, "moveWorkspace").length, 1));
			const writes = at.log.calls.filter(
				(call) => call.method === "makeWorkspace" || call.method === "moveWorkspace",
			);
			assert.deepEqual(
				writes.map((call) => ({ method: call.method, workspace: call.params.workspace, args: call.args })),
				[
					{
						method: "makeWorkspace",
						workspace: pi,
						args: {
							kind: Project.name,
							name: "My first project",
							input: { folder: HERE.folder, machine: HERE.machine },
						},
					},
					{ method: "moveWorkspace", workspace: pi, args: { workspace: session, to: project } },
				],
			);
		});

		it("says so when the session works in no folder, making nothing", async () => {
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])], { location: null });
			at.render(<ProjectStep {...propsOf("project", "coding", factsOf(live()), noMoves())} />);
			await waitFor(() => assert.ok(document.querySelector("[data-tour-no-folder]")));
			assert.ok(at.screen.queryByRole("button") === null, "no press");
		});
	});

	describe("instructions", () => {
		it("makes the pirate's instructions in the project on the press", async () => {
			const at = await opened([
				{
					workspace: project,
					kind: Project.name,
					name: "My first project",
					makes: [InstructionsKind.name],
					children: [sessionPlace([])],
				},
			]);
			at.render(
				<InstructionsStep {...propsOf("instructions", "coding", factsOf(live(project), IN_PROJECT), noMoves())} />,
			);
			const button = await waitFor(() => at.screen.getByRole("button", { name: "Add instructions to the project" }));
			assert.deepEqual(callsOf(at, "makeThing"), []);
			await at.user.click(button);
			await waitFor(() => assert.equal(callsOf(at, "makeThing").length, 1));
			const [made] = callsOf(at, "makeThing");
			assert.equal(made?.workspace, project);
			assert.deepEqual(made?.args, {
				kind: InstructionsKind.name,
				name: "Project instructions",
				input: { text: "Answer like a pirate." },
			});
		});

		it("offers nothing more once they are there", async () => {
			const at = await opened();
			const facts = factsOf(live(project), IN_PROJECT, { instructions: true });
			at.render(<InstructionsStep {...propsOf("instructions", "coding", facts, noMoves())} />);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.ok(at.screen.queryByRole("button") === null, "no press");
		});
	});

	describe("share", () => {
		it("opens the project's Share on the press, and closes it", async () => {
			const at = await opened();
			at.render(<ShareStep {...propsOf("share", "coding", factsOf(live(project), IN_PROJECT), noMoves())} />);
			await at.user.click(await waitFor(() => at.screen.getByRole("button", { name: "Share the project" })));
			const dialog = await waitFor(() => document.querySelector<HTMLButtonElement>("[data-manage]"));
			assert.equal(dialog?.dataset.manage, project);
			await at.user.click(dialog!);
			assert.ok(document.querySelector("[data-manage]") === null, "Share closed");
		});

		it("shares the session itself in the craft track", async () => {
			const at = await opened();
			at.render(<ShareStep {...propsOf("share", "craft", factsOf(live()), noMoves())} />);
			await at.user.click(await waitFor(() => at.screen.getByRole("button", { name: "Share the session" })));
			const dialog = await waitFor(() => document.querySelector<HTMLButtonElement>("[data-manage]"));
			assert.equal(dialog?.dataset.manage, session);
		});
	});

	describe("the embedded session", () => {
		it("puts each step's prompt in the composer, replacing the draft, sending nothing", async () => {
			const conversation = await conversationStandIn(sessionOf(session), context);
			conversations.push(conversation);
			const at = await opened([sessionPlace([thing("agent", AgentKind, "Agent")])], {
				serve: [conversation.standIn],
			});
			// A fill replaces the whole draft: React's development check may make one twice, which changes nothing.
			const fills = () => filled.filter((text, at) => text !== filled[at - 1]);
			at.render(<TourChat prompt="What tools do you have?" session={session} />);
			await waitFor(() => assert.deepEqual(fills(), ["What tools do you have?"]));
			assert.equal(document.querySelector<HTMLElement>("[data-transcript]")?.dataset.transcript, ROOT_CONVERSATION);
			at.render(<TourChat prompt="What tools do you have now?" session={session} />);
			await waitFor(() => assert.deepEqual(fills(), ["What tools do you have?", "What tools do you have now?"]));
			const before = filled.length;
			at.render(<TourChat prompt={undefined} session={session} />);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(filled.length, before);
			assert.ok(!at.log.calls.some((call) => call.method === "submit"), "nothing sent");
		});

		it("names the reference's prompt for each step and state", () => {
			const facts = factsOf(live(project), IN_PROJECT);
			const prompts = (extra: Partial<TourFacts>) =>
				(
					["session", "agent", "ask", "disable", "make", "project", "instructions", "share", "plugins"] as const
				).map((step) => promptOf(step, { ...facts, ...extra }) ?? "-");
			assert.deepEqual(prompts({}), ["-", "-", "askTools", "-", "askWidget", "-", "-", "-", "askPlugin"]);
			assert.deepEqual(prompts({ toolsDisabled: true, instructions: true }), [
				"-",
				"-",
				"askTools",
				"askAgain",
				"askWidget",
				"-",
				"askAbout",
				"-",
				"askPlugin",
			]);
		});
	});

	describe("plugins", () => {
		it("offers the session in Coding in the coding track, finishing the track on the press", async () => {
			const at = await opened([sessionPlace([])]);
			const moved = noMoves();
			at.render(<PluginsStep {...propsOf("plugins", "coding", factsOf(live()), moved)} />);
			const open = await waitFor(() => at.screen.getByRole("link", { name: "Open it in Coding" }));
			assert.match(open.getAttribute("href") ?? "", /session/);
			assert.equal(moved.finished, 0);
			await at.user.click(open);
			assert.equal(moved.finished, 1);
		});

		it("opens Craft an app in the craft track, finishing the track on the press", async () => {
			const at = await opened();
			const moved = noMoves();
			at.render(<PluginsStep {...propsOf("plugins", "craft", factsOf(live()), moved)} />);
			const craft = await waitFor(() => at.screen.getByRole("link", { name: "Craft an app" }));
			await at.user.click(craft);
			assert.equal(moved.finished, 1);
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
				["arriving 600", "arriving 820"],
			);
			assert.equal(document.querySelector("[data-tour-session-frame] h3")?.textContent, "Session");
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => square.dataset.size),
				["small", "small"],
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
				["thing-agent", "medium", "Agent · Agent"],
			);
		});

		it("strikes the coding tools' copy through once disabled, ringing it on the disable step; a widget there", async () => {
			const at = await opened([sessionPlace(THINGS)]);
			at.render(<InBox facts={factsOf(live(), undefined, { toolsDisabled: true })} step="disable" />);
			await waitFor(() => assert.equal(squares().length, 4));
			assert.deepEqual(squares(), ["Session defaults (copy)", "Coding tools* (disabled)", "Clock", "Agent"]);
			assert.ok(document.querySelector("[data-morph]") === null, "no morph name off the agent step");
			assert.equal(document.querySelector<HTMLElement>('[data-square="Clock"]')?.dataset.caption, "Widget · Clock");
		});

		it("frames the session in its project, the instructions there and come down to it", async () => {
			const at = await opened([
				{
					workspace: project,
					kind: Project.name,
					name: "My first project",
					things: [thing("pirate", InstructionsKind, "Project instructions")],
					children: [sessionPlace([thing("agent", AgentKind, "Agent")])],
				},
			]);
			at.render(<InBox facts={factsOf(live(project), IN_PROJECT, { instructions: true })} step="instructions" />);
			await waitFor(() => assert.ok(squares().includes("Project instructions*")));
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-group], [data-tour-session-frame] h3")].map(
					(label) => label.dataset.group ?? label.textContent,
				),
				["My first project", "Session"],
			);
			assert.equal(
				document.querySelector<HTMLElement>('[data-square="Project instructions"][data-active]')?.dataset.caption,
				"Project instructions · Answer like a pirate.",
			);
			assert.ok(squares().includes("Project instructions (copy)"), "the copy in the session");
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
