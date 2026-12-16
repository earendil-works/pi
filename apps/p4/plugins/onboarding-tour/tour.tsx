// "Build your Pi" (`pi.onboarding-tour.tour`): the tour "Show me around" opens, drawn at the onboarding session. It
// shows the owner's real Pi as a box (`TourBox`) and builds it up step by step, a card saying what each step is: first
// a model to sign in to (Next waits for one; skipped when the owner has one), then Global's things, then the session, where the tour talks to the
// session's agent in its chat (`TourChat`), the card above its composer so its controls stay in sight. The steps that
// make something make it for real: hide Global's coding tools in the session, a widget the agent makes, a project the
// session moves into, instructions in the project, sharing it. The step is the app's piece (`?app=…/hide`), so a reload
// stays where the person was; the project is read from the session's path.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp, Project } from "@earendil-works/p4/v1/coding";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	AppCannotShow,
	type AppProps,
	CloseIcon,
	ErrorLine,
	ManageDialog,
	PiMark,
	type RouteShape,
	ThingPart,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import type { SessionComposerHandle } from "@earendil-works/p4/v1/web/transcript";
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { ConnectModels } from "./connect.tsx";
import { TourApp } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";
import { type Part, TourBox } from "./tour-box.tsx";
import { TourChat } from "./tour-chat.tsx";
import { type TourThings, useTourThings } from "./tour-things.ts";

/** The tour at the onboarding session the address names; anywhere else it can't show it and says so. */
export function TourAppView({ path, focus, route }: AppProps<StepName>) {
	const shown = path.at(-1);
	const pi = path[0];
	// No `root` check: the session opens with the coding app, not the tour, so `?app=` gives the tour no root there.
	if (shown === undefined || pi === undefined || shown.kind !== SessionWorkspace.name) {
		return focus === null ? null : <AppCannotShow app={TourApp} target={focus} />;
	}
	const project = path.find((row) => row.kind === Project.name);
	return (
		<Tour
			pi={pi.workspace}
			project={project === undefined ? undefined : { workspace: project.workspace, name: project.name }}
			session={{ workspace: shown.workspace, name: shown.name }}
			step={route.value}
			// Each step is an entry: Back in the browser goes a step back.
			go={route.go}
			replace={route.replace}
		/>
	);
}

/** The tour's steps, in order: its chapter, its texts, what it adds to the box and what it lights there. */
const STEPS = [
	{ name: "model", chapter: "model", text: "modelText", more: "piNoModel", adds: ["global", "provider", "defaults"] },
	{ name: "pi", chapter: "things", text: "piText", more: "piMore", adds: ["global"] },
	{ name: "machine", chapter: "things", text: "machineText", more: "machineMore", adds: ["machine"] },
	{ name: "tools", chapter: "things", text: "toolsText", more: "toolsMore", adds: ["tools"] },
	{ name: "agents", chapter: "things", text: "agentsText", more: "agentsMore", adds: ["agents"] },
	{ name: "skills", chapter: "things", text: "skillsText", more: "skillsMore", adds: ["skills"] },
	{ name: "session", chapter: "sessions", text: "sessionText", more: "sessionMore", adds: ["session"] },
	{ name: "agent", chapter: "sessions", text: "agentText", more: "agentMore", adds: ["agent"] },
	{ name: "first", chapter: "chat", text: "firstText", more: "firstMore", adds: [] },
	{ name: "hide", chapter: "chat", text: "hideText", more: undefined, adds: ["hidden"] },
	{ name: "make", chapter: "chat", text: "makeText", more: undefined, adds: ["widget"] },
	{ name: "project", chapter: "projects", text: "projectText", more: "projectMore", adds: ["project"] },
	{ name: "instructions", chapter: "projects", text: "projectThingText", more: undefined, adds: ["instructions"] },
	{ name: "share", chapter: "projects", text: "shareText", more: "shareMore", adds: [] },
	{ name: "plugins", chapter: "plugins", text: "pluginsText", more: "pluginsMore", adds: [] },
] as const;

type Step = (typeof STEPS)[number];

/** A step's name: the app's piece (none for the first). */
type StepName = Step["name"];

/** The chapters, in order. */
const CHAPTERS = ["model", "things", "sessions", "chat", "projects", "plugins"] as const;

/** Where the tour starts: Global's things. An owner without a model is sent back to the model step from there. */
const START = STEPS[1];

/**
 * The app's piece: a step's name, none for the start. Read back from the address (a trust boundary): a name no step
 * has is malformed.
 */
export const tourRoute: RouteShape<StepName> = {
	parse: ([name, ...rest]) => {
		const step = name === undefined ? START : STEPS.find((each) => each.name === name);
		return step === undefined || rest.length > 0 ? undefined : { value: step.name, inner: [] };
	},
	format: (name) => (name === START.name ? [] : [name]),
};

/** The tour at step `step`: the box, and the card (above the session's composer once the tour reached it). */
function Tour({
	pi,
	session,
	project,
	step: name,
	go,
	replace,
}: {
	readonly pi: WorkspaceId;
	readonly session: { readonly workspace: WorkspaceId; readonly name: string };
	readonly project: { readonly workspace: WorkspaceId; readonly name: string } | undefined;
	readonly step: StepName;
	readonly go: (step: StepName) => void;
	readonly replace: (step: StepName) => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const at = STEPS.findIndex((each) => each.name === name);
	const step = STEPS[at] ?? STEPS[0];
	const things = useTourThings({ pi, session: session.workspace, project: project?.workspace });
	// The start needs a model: without one the tour goes to the model step instead (no step of history).
	const noModel = name === START.name && things.models === false;
	useEffect(() => {
		if (noModel) {
			replace(STEPS[0].name);
		}
	}, [noModel, replace]);
	const composer = useRef<SessionComposerHandle>(null);
	const shown = new Set<Part>(STEPS.slice(0, at + 1).flatMap((each) => each.adds));
	const lit = new Set<Part>(step.adds);
	const talking = shown.has("session");
	// While the agent answers, the card steps aside; a step its answer completes moves on once the agent is done.
	const agent = useSessionAgent(sessionOf(session.workspace), RUN);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const run = data?.conversations.rows.find((row) => row.conversation === data.main)?.run.kind;
	const answered =
		step.name === "first" ||
		(step.name === "hide" && things.toolsInSession?.hidden === true) ||
		(step.name === "instructions" && things.instructions !== undefined);
	const advance = useEffectEvent(() => {
		const next = STEPS[at + 1];
		if (answered && next !== undefined) {
			go(next.name);
		}
	});
	const ran = useRef(run);
	useEffect(() => {
		if (ran.current === "busy" && run === "idle") {
			advance();
		}
		ran.current = run;
	}, [run]);
	const card = (
		<Card
			at={at}
			composer={composer}
			go={go}
			pi={pi}
			project={project?.workspace}
			session={session.workspace}
			step={step}
			things={things}
		/>
	);
	return (
		<div className={styles.tour} data-onboarding-tour={step.name} data-talking={talking ? "" : undefined}>
			{/* Leaving goes to the session as it opens on its own (the coding app); the tour keeps its step. */}
			<ButtonLink
				className={styles.exit}
				data-onboarding-tour-exit=""
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "workspace", workspace: session.workspace }, { kind: "default" })}
				iconStart={<CloseIcon />}
			>
				{t("exit")}
			</ButtonLink>
			<div className={styles.stage}>
				<header className={styles.title}>
					<PiMark size={32} />
					<h1 className={styles.heading}>{t("tour")}</h1>
				</header>
				<div className={styles.split}>
					<div className={styles.side}>
						<Progress chapter={step.chapter} />
						<TourBox lit={lit} project={project?.name} session={session.name} shown={shown} things={things} />
					</div>
					{talking ? null : card}
				</div>
			</div>
			{talking ? (
				<TourChat composer={composer} session={session.workspace}>
					{run === "busy" ? null : card}
				</TourChat>
			) : null}
		</div>
	);
}

/** Where the tour is: one short bar per chapter, the done ones filled, the current one long; only it is named (a
 * later one's name means nothing yet). */
function Progress({ chapter }: { readonly chapter: Step["chapter"] }) {
	const { t } = useMessages(messages);
	const now = CHAPTERS.indexOf(chapter);
	return (
		<div className={styles.progress}>
			<ol aria-hidden className={styles.chapters}>
				{CHAPTERS.map((name, index) => (
					<li
						className={styles.chapter}
						data-done={index < now ? "" : undefined}
						data-now={index === now ? "" : undefined}
						key={name}
					/>
				))}
			</ol>
			<span className={styles.chapterName}>{t(`chapter_${chapter}`)}</span>
		</div>
	);
}

/** The step's card: what the step says and does, Back and Next. */
function Card({
	at,
	step,
	things,
	pi,
	session,
	project,
	composer,
	go,
}: {
	readonly at: number;
	readonly step: Step;
	readonly things: TourThings;
	readonly pi: WorkspaceId;
	readonly session: WorkspaceId;
	readonly project: WorkspaceId | undefined;
	readonly composer: RefObject<SessionComposerHandle | null>;
	readonly go: (step: StepName) => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Nothing before the start: the model step is only for an owner without a model.
	const previous = step.name === START.name ? undefined : STEPS[at - 1];
	const next = STEPS[at + 1];
	// A suggestion goes into the message box; the person sends it.
	const suggest = (text: string) => (
		<Button density="compact" hierarchy="secondary" onClick={() => composer.current?.insert(text)}>
			{`${t("try")}: “${text}”`}
		</Button>
	);
	return (
		<section aria-live="polite" className={styles.card}>
			<StepBody
				key={step.name}
				pi={pi}
				project={project}
				session={session}
				step={step}
				suggest={suggest}
				things={things}
			/>
			<nav className={styles.nav}>
				{previous === undefined ? (
					<span />
				) : (
					<Button hierarchy="tertiary" onClick={() => go(previous.name)}>
						{t("back")}
					</Button>
				)}
				{next === undefined ? (
					<Button
						hierarchy="primary"
						onClick={() => links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })}
					>
						{t("openCoding")}
					</Button>
				) : (
					<Button
						disabled={step.name === "model" && things.models !== true}
						hierarchy="primary"
						onClick={() => go(next.name)}
					>
						{t("next")}
					</Button>
				)}
			</nav>
		</section>
	);
}

/** What the step says, and what it offers to do; a step that made its thing says so instead. */
function StepBody({
	step,
	things,
	pi,
	session,
	project,
	suggest,
}: {
	readonly step: Step;
	readonly things: TourThings;
	readonly pi: WorkspaceId;
	readonly session: WorkspaceId;
	readonly project: WorkspaceId | undefined;
	readonly suggest: (text: string) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = (main: string, more: string | undefined, controls?: ReactNode) => (
		<div className={styles.body}>
			<p className={styles.text}>{main}</p>
			{more === undefined ? null : (
				<p className={styles.more}>
					{/* `*word*` highlights: split on the stars, every second part is marked. */}
					{more.split("*").map((part, index) => (index % 2 === 1 ? <strong key={part}>{part}</strong> : part))}
				</p>
			)}
			{controls === undefined ? null : <div className={styles.controls}>{controls}</div>}
		</div>
	);
	const settings = (thing: TourThings["settings"]["tools"]) =>
		thing === undefined ? undefined : <ThingPart part="Settings" thing={thing} workspace={pi} />;
	switch (step.name) {
		case "model":
			return things.models === true
				? text(t("modelDone"), t("modelDoneMore"))
				: text(t("modelText"), t("piNoModel"), <ConnectModels pi={pi} />);
		case "tools":
			return text(t("toolsText"), t("toolsMore"), settings(things.settings.tools));
		case "agents":
			return text(t("agentsText"), t("agentsMore"), settings(things.settings.agents));
		case "skills":
			return text(t("skillsText"), t("skillsMore"), settings(things.settings.skills));
		case "first":
			return text(t("firstText"), t("firstMore"), suggest(t("askTools")));
		case "hide":
			return things.toolsInSession?.hidden === true
				? text(t("hiddenText"), t("hiddenMore"), suggest(t("askAgain")))
				: text(t("hideText"), undefined, <HideTools session={session} things={things} />);
		case "make":
			return things.widget === undefined
				? text(t("makeText"), undefined, suggest(t("askWidget")))
				: text(t("madeText"), t("madeMore"));
		case "project":
			return project === undefined
				? text(t("projectText"), t("projectMore"), <MakeProject pi={pi} session={session} />)
				: text(t("projectMadeText"), t("projectMore"));
		case "instructions":
			return project === undefined
				? text(t("projectThingText"), t("projectMore"))
				: things.instructions === undefined
					? text(t("projectThingText"), undefined, <AddInstructions project={project} />)
					: text(t("projectThingMadeText"), t("projectThingMore"), suggest(t("askPirate")));
		case "share":
			return text(t("shareText"), t("shareMore"), project === undefined ? undefined : <Share project={project} />);
		case "plugins":
			return text(t("pluginsText"), t("pluginsMore"), suggest(t("askPlugin")));
		default:
			return text(t(step.text), step.more === undefined ? undefined : t(step.more));
	}
}

/** Hides Global's coding tools in the session: its Hide here, as the session's Settings face does it. */
function HideTools({ session, things }: { readonly session: WorkspaceId; readonly things: TourThings }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session, NO_READ);
	const hide = held.kind === "ready" ? held.held.can.hide : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	const row = things.toolsInSession;
	return (
		<>
			<Button
				disabled={hide === undefined || row === undefined || action.pending}
				hierarchy="secondary"
				onClick={() =>
					row !== undefined && void action.run((ctx) => hide?.hideThing({ thing: row.thing, shown: false }, ctx))
				}
			>
				{t("hideTools")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Makes a project in Global at the session's folder and moves the session into it, in two writes. */
function MakeProject({ pi, session }: { readonly pi: WorkspaceId; readonly session: WorkspaceId }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(pi, NO_READ);
	const can = held.kind === "ready" ? held.held.can : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	const agent = useSessionAgent(sessionOf(session), LOCATION);
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	const make = can?.make;
	const move = can?.move;
	return (
		<>
			<Button
				disabled={make === undefined || move === undefined || location === null || action.pending}
				hierarchy="secondary"
				onClick={() =>
					location !== null &&
					void action.run(async (ctx) => {
						const input = { folder: location.folder, machine: location.machine };
						const made = await make?.makeWorkspace({ kind: Project.name, name: t("projectName"), input }, ctx);
						if (made !== undefined) {
							await move?.moveWorkspace({ workspace: session, to: made.workspace }, ctx);
						}
					})
				}
			>
				{t("makeProject")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** What `MakeProject` reads of the session's agent: where its conversations work. */
const LOCATION = ["location"] as const;

/** What the tour reads of the session's agent to follow its answer: the conversations' runs, the main one. */
const RUN = ["conversations", "main"] as const;

/** Adds instructions to the project, as + New there would: answer like a pirate. */
function AddInstructions({ project }: { readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	return (
		<>
			<Button
				disabled={action.pending}
				hierarchy="secondary"
				onClick={() =>
					void action.run((ctx) =>
						makeIn(project, InstructionsKind, { name: t("instructionsName"), input: { text: t("pirate") } }, ctx),
					)
				}
			>
				{t("addPirate")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Opens the project's Share, in a sheet. */
function Share({ project }: { readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button hierarchy="secondary" onClick={() => setOpen(true)}>
				{t("shareProject")}
			</Button>
			{open ? <ManageDialog onClose={() => setOpen(false)} workspace={project} /> : null}
		</>
	);
}

/** A workspace held only to call it: nothing of it is read. */
const NO_READ = [] as const;
