// The session part of the walk (`steps/session.tsx` … `steps/anywhere.tsx`, `session-frame.tsx`, `tour-chat.tsx`) on
// the owner's real Pi (`tour-world.tsx`), Home's squares, the transcript's parts, the who-is-here chip and the invite sheet
// drawn by parts of the case's own that show what they were given: the session made on arrival once, made anew only on a press; nothing called before a press; the tour's Share
// in the composer's footer opening the session's invite sheet, its tip going on by Not now or once the sheet closed;
// the end's way on, finishing the track; the session's frame in Global's box with Global's copies flowing in, the
// agent once placed (its square taking the hero's name); nothing read is left unused (the page fails a case on such a
// warning).

// roam-test: plugins src/api/v1/testing/faux-model-provider
// roam-test: server test/radius-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { componentOf, Invite, useThings } from "@earendil-works/pi-roam/v1/web";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import { ThingSquare, type ThingSquareProps } from "@earendil-works/pi-roam/v1/web/home";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	type SessionComposerProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useImperativeHandle } from "react";
import { radiusSignedIn } from "../../../test/radius-case.node.ts";
import { BY, gone, present } from "../../../test/world-page.tsx";
import { GlobalStage } from "../global-stage.tsx";
import { SessionMap } from "../session-frame.tsx";
import type { Opening, StepProps, TourMoves } from "../step-props.ts";
import { AnywhereStep } from "../steps/anywhere.tsx";
import { SessionStep } from "../steps/session.tsx";
import { TourShare } from "../steps/share.tsx";
import type { StepState, TourStep } from "../steps.ts";
import { TourChat } from "../tour-chat.tsx";
import type { SessionFact, TourFacts } from "../tour-facts.ts";
import { tourPage } from "./tour-world.tsx";

/** A square as given: its name, tone, ring, light, view-transition name, size and caption. */
function SquareProbe({ thing: shown, tone, active, light, morph, size, caption }: ThingSquareProps) {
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

/** The invite sheet as given: its workspace, a press closing it. */
function InviteProbe({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	return (
		<button data-invite={workspace} onClick={onClose} type="button">
			Close
		</button>
	);
}

/** A composer handle doing nothing. */
const HANDLE: SessionComposerHandle = {
	quote: () => undefined,
	insert: () => undefined,
	fill: () => undefined,
	pickModel: () => undefined,
};

/** The session's composer: its conversation. */
function ComposerProbe({ conversation, ref }: SessionComposerProps) {
	useImperativeHandle(ref, () => HANDLE, []);
	return <div data-composer={conversation} />;
}

/** The coding app's who-is-here chip: a Share press of its own, which marks the page when it opens its sheet. */
function HereProbe({ session }: { readonly session: SessionId }) {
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
function TranscriptProbe({ conversation }: { readonly conversation: ConversationKey | undefined }) {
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

/** The tour's session live in Pi. */
const live = ({ pi, session }: Made): SessionFact => ({ kind: "live", session, name: "My first session", parent: pi });

/** Pi and the tour's session in it. */
type Made = { readonly pi: WorkspaceId; readonly session: WorkspaceId };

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

/** The props of `step` at `pi`, Now unless `state` says, its moves counted in `moved`. */
function propsOf(
	pi: WorkspaceId,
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
		session: facts.sessionFact.kind === "live" ? facts.sessionFact.session : null,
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
	pi,
	facts,
	step,
	placed = true,
}: {
	readonly pi: WorkspaceId;
	readonly facts: TourFacts;
	readonly step: TourStep;
	readonly placed?: boolean;
}) {
	return (
		<GlobalStage furthest={step} pi={pi}>
			<SessionMap facts={facts} pi={pi} placed={placed} step={step} />
			<p data-in-box={step} />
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

/** What the session's frame shows of each square: its light, or its size. */
const each = (what: "light" | "size") =>
	[...document.querySelectorAll<HTMLElement>("[data-square]")].map((square) => square.dataset[what]);

/** What Global's box holds past its steps with no provider, each copied into the session. */
const COPIES = ["This device", "Session defaults", "Coding tools", "AGENTS.md files", "Skills"].map(
	(name) => `${name} (copy)`,
);

describe("the session steps", () => {
	/** The owner's page, no provider in Global, the tour's session made, the Pi signed in to Radius or not. */
	async function opened({ radius = false } = {}) {
		const { page, session } = await tourPage(
			{
				provider: null,
				builtIns: ["things", "home"],
				components: [
					componentOf(ThingSquare, SquareProbe, { replaces: true }),
					componentOf(Invite, InviteProbe, { replaces: true }),
					componentOf(SessionHere, HereProbe),
					componentOf(Transcript, TranscriptProbe),
					componentOf(SessionComposer, ComposerProbe),
					componentOf(AttachDrop, Around),
					componentOf(TranscriptDock, Around),
				],
			},
			async ({ pi, place }) => {
				if (radius) await radiusSignedIn();
				return { session: await place("My first session", pi, SessionWorkspace) };
			},
		);
		return { page, session, pi: page.pi };
	}

	describe("session", () => {
		it("makes the session on arrival once, saying so while it is made", async () => {
			const { page, pi } = await opened();
			const moved = noMoves();
			page.render(<SessionStep {...propsOf(pi, "session", factsOf({ kind: "none" }), moved)} />);
			await waitFor(() => assert.equal(moved.opened, 1));
			// Once, also where React runs the effect twice (its development check).
			await page.loaded();
			assert.equal(moved.opened, 1);
			assert.equal((await present("[data-tour-making]")).textContent, "Making your session…");
		});

		it("makes nothing while its facts are read", async () => {
			const { page, pi } = await opened();
			const moved = noMoves();
			const props = propsOf(pi, "session", factsOf({ kind: "none" }), moved, { state: { kind: "loading" } });
			page.render(<SessionStep {...props} />);
			await present("[data-tour-making]");
			await page.loaded();
			assert.equal(moved.opened, 0);
		});

		it("makes a gone session anew only on the press", async () => {
			const { page, pi } = await opened();
			const moved = noMoves();
			page.render(<SessionStep {...propsOf(pi, "session", factsOf({ kind: "gone" }), moved)} />);
			const button = await page.screen.findByRole("button", { name: "Make a new one" });
			await page.loaded();
			assert.equal(moved.opened, 0);
			await page.user.click(button);
			assert.equal(moved.opened, 1);
		});

		it("shows a refused make's words with Make a new one", async () => {
			const { page, pi } = await opened();
			const moved = noMoves();
			const opening: Opening = { kind: "failed", error: "No room" };
			page.render(<SessionStep {...propsOf(pi, "session", factsOf({ kind: "none" }), moved, { opening })} />);
			await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, "No room"));
			assert.ok(page.screen.getByRole("button", { name: "Make a new one" }));
			await page.loaded();
			assert.equal(moved.opened, 0);
		});
	});

	describe("share", () => {
		it("is the who-is-here chip, its press its own without a tip", async () => {
			const { page, pi, session } = await opened();
			page.render(<TourShare pi={pi} session={session} tip={undefined} />);
			const chip = await page.screen.findByRole("button", { name: "Share" });
			assert.equal(chip.dataset.codingHere, sessionOf(session));
			await page.loaded();
			await page.user.click(chip);
			assert.ok(chip.hasAttribute("data-chip-sheet"), "the chip's own sheet");
			assert.ok(document.querySelector("[data-invite]") === null, "not the tour's sheet");
			assert.ok(document.querySelector("[data-tour-tip]") === null, "no tip");
		});

		it("opens the tour's invite sheet on a press on the chip while its tip waits, and goes on once it closed", async () => {
			const { page, pi, session } = await opened({ radius: true });
			let done = 0;
			page.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			await present("[data-tour-share-now]");
			await page.loaded();
			const chip = await present("[data-coding-here]");
			await page.user.click(chip);
			assert.ok(!chip.hasAttribute("data-chip-sheet"), "not the chip's sheet");
			const sheet = await present("[data-invite]");
			assert.equal(sheet.dataset.invite, session);
			await page.user.click(sheet);
			assert.equal(done, 1);
		});

		it("has only Next in its tip, going on at once, while Radius isn't signed in", async () => {
			const { page, pi, session } = await opened();
			let done = 0;
			page.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			const next = await present("[data-tour-tip-next]");
			await page.loaded();
			assert.ok(document.querySelector("[data-tour-share-now]") === null, "no Share");
			await page.user.click(next);
			assert.equal(done, 1);
		});

		it("goes on from its tip by Not now, or once the sheet its Share opened closed", async () => {
			const { page, pi, session } = await opened({ radius: true });
			let done = 0;
			page.render(<TourShare pi={pi} session={session} tip={{ onDone: () => done++ }} />);
			const tip = await present("[data-tour-tip]");
			assert.match(tip.textContent ?? "", /^Any session in Pi Roam can be shared with anyone\./);
			await present("[data-tour-share-now]");
			await page.loaded();
			await page.user.click(await present("[data-tour-not-now]"));
			assert.equal(done, 1);
			await page.user.click(await present("[data-tour-share-now]"));
			const sheet = await present("[data-invite]");
			// The tip fades out (the popup's closing), then is gone while the sheet shows.
			await gone("[data-tour-tip]");
			await page.user.click(sheet);
			assert.equal(done, 2);
		});
	});

	describe("anywhere", () => {
		it("shows remote access with the step itself, signed in: nothing of it comes a moment later", async () => {
			const { page, pi } = await opened({ radius: true });
			// What the step held each time the page drew it.
			const drawn = new Set<string>();
			const watching = new MutationObserver(() => {
				const step = document.querySelector("[data-tour-anywhere]");
				if (step !== null) drawn.add(step.querySelector("[data-tour-remote]") === null ? "without" : "with");
			});
			watching.observe(document.body, { childList: true, subtree: true });
			page.render(<AnywhereStep {...propsOf(pi, "anywhere", factsOf({ kind: "none" }), noMoves())} />);
			assert.equal((await present("[data-tour-remote]")).getAttribute("aria-checked"), "false");
			await page.loaded();
			watching.disconnect();
			assert.deepEqual([...drawn], ["with"], "its switch from its first drawing on");
		});

		it("offers Radius's sign-in while the Pi isn't signed in, and no switch", async () => {
			const { page, pi } = await opened();
			page.render(<AnywhereStep {...propsOf(pi, "anywhere", factsOf({ kind: "none" }), noMoves())} />);
			await present("[data-tour-anywhere] p");
			await page.loaded();
			assert.ok(document.querySelector("[data-tour-remote]") === null, "no switch");
		});
	});

	describe("the embedded session", () => {
		it("shows the main conversation, the tour's Share on its own line above the composer", async () => {
			const { page, session } = await opened();
			page.render(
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
			const composer = await present("[data-composer]");
			const share = document.querySelector("[data-share-here]");
			assert.ok(share !== null && !composer.contains(share), "outside the composer");
			assert.ok(share.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING, "above it");
			assert.equal(composer.dataset.composer, ROOT_CONVERSATION);
			assert.equal(document.querySelector<HTMLElement>("[data-transcript]")?.dataset.transcript, ROOT_CONVERSATION);
			await page.loaded();
			assert.ok(!page.calls.log.some((call) => call.method === "submit"), "nothing sent");
		});
	});

	describe("the session's frame", () => {
		/** A session already held, Global's list still on its way until the case releases it. */
		async function sessionFirst(at: Awaited<ReturnType<typeof opened>>, step: TourStep) {
			function SessionFirst() {
				const listed = useThings(at.session);
				return listed.kind === "ready" ? <InBox facts={factsOf(live(at))} pi={at.pi} step={step} /> : null;
			}
			at.page.frames.gate('"from":"here"');
			at.page.render(<SessionFirst />);
			await present("[data-tour-session-frame]");
			await waitFor(() => assert.ok(at.page.frames.held().length > 0, "Global's things asked for"));
		}

		it("lets Global's copies flow in one after another on the session step, no agent yet", async () => {
			const at = await opened();
			await sessionFirst(at, "session");
			at.page.frames.release();
			await waitFor(() => assert.deepEqual(squares(), COPIES));
			assert.deepEqual(
				each("light"),
				["arriving 350", "arriving 470", "arriving 590", "arriving 710", "arriving 830"],
				"one after another",
			);
			assert.equal(document.querySelector("[data-tour-session-frame] h3")?.textContent, "Session");
			assert.deepEqual(
				each("size"),
				COPIES.map(() => "medium"),
			);
			await at.page.loaded();
			assert.deepEqual(squares(), COPIES, "no agent");
		});

		it("comes in once: shown again (Back, then Next) it stands in place, its copies lit", async () => {
			const at = await opened();
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} step="session" />);
			await waitFor(() => assert.deepEqual(squares(), COPIES));
			assert.ok(!document.querySelector("[data-tour-session-frame]")?.hasAttribute("data-settled"), "rises in");
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} step="places" />);
			await waitFor(() => assert.deepEqual(squares(), []));
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} step="session" />);
			await waitFor(() => assert.deepEqual(squares(), COPIES));
			assert.ok(document.querySelector("[data-tour-session-frame]")?.hasAttribute("data-settled"), "in place");
			assert.deepEqual(
				each("light"),
				COPIES.map(() => "lit"),
			);
		});

		it("shows the agent on the agent step once placed, its square taking the hero's name", async () => {
			const at = await opened();
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} placed={false} step="agent" />);
			await waitFor(() => assert.deepEqual(squares(), COPIES));
			await at.page.loaded();
			assert.deepEqual(squares(), COPIES, "no agent until placed");
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} step="agent" />);
			await waitFor(() => assert.deepEqual(squares(), [...COPIES, "Agent*"]));
			const agent = document.querySelector<HTMLElement>('[data-square="Agent"]');
			assert.deepEqual(
				[agent?.dataset.morph, agent?.dataset.size, agent?.dataset.caption],
				// Named "Agent", its caption says it once.
				["thing-agent", "medium", "Agent"],
			);
		});

		it("shows Global's copies and a widget living there", async () => {
			const at = await opened();
			const { session } = at;
			await at.page.things.make({
				kind: WidgetKind.name,
				workspace: session,
				name: "Clock",
				input: { html: "<p>12:00</p>" },
				by: BY,
			});
			await sessionFirst(at, "anywhere");
			await waitFor(() => assert.deepEqual(squares(), ["Clock", "Agent"]));
			assert.deepEqual(each("light"), ["lit", "lit"], "the session's own things don't wait for Global");
			at.page.frames.release();
			await waitFor(() => assert.deepEqual(squares(), [...COPIES, "Clock", "Agent"]));
			assert.ok(document.querySelector("[data-morph]") === null, "no morph name off the agent step");
			assert.equal(document.querySelector<HTMLElement>('[data-square="Clock"]')?.dataset.caption, "Clock · App");
		});

		it("draws nothing before the session step, a session made already", async () => {
			const at = await opened();
			at.page.render(<InBox facts={factsOf(live(at))} pi={at.pi} step="places" />);
			await present("[data-in-box]");
			await at.page.loaded();
			assert.ok(document.querySelector("[data-tour-session-frame]") === null, "no frame");
		});

		it("draws nothing while the session is not live", async () => {
			const at = await opened();
			at.page.render(<InBox facts={factsOf({ kind: "gone" })} pi={at.pi} step="make" />);
			await present("[data-in-box]");
			await at.page.loaded();
			assert.ok(document.querySelector("[data-tour-session-frame]") === null, "no frame");
		});
	});
});
