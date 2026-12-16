// The tour's box: the owner's Pi as Global draws it, a frame holding a grid of tiles, one per thing, each in one of the
// Pi mark's colours, the free slots drawn empty so the person sees there is room for more. Below Global's things, once
// the tour reached it, the onboarding session: a frame of its own, a small copy of each of Global's things come down
// into it (the coding tools faded once hidden there), and what lives in it (its agent, the widget it made); once moved
// into a project, the project's frame around it with the project's own instructions. What the current step is about is
// lit, and named as it really is in a legend under the box; a thing the step is about to add (a model provider not made
// yet) shows as a dashed slot with a plus.

import {
	AddIcon,
	BuildIcon,
	ChatBubbleIcon,
	CodeIcon,
	ComputerIcon,
	DescriptionIcon,
	EditSquareIcon,
	FolderIcon,
	KeyIcon,
	LayersIcon,
	SettingsIcon,
	SmartToyIcon,
	TerminalIcon,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";
import type { TourThings } from "./tour-things.ts";

/** A part of the box the tour shows or lights: a thing, a frame, or the session's hidden tools. */
export type Part =
	| "global"
	| "provider"
	| "defaults"
	| "machine"
	| "tools"
	| "agents"
	| "skills"
	| "session"
	| "agent"
	| "hidden"
	| "widget"
	| "project"
	| "instructions";

/** The box: Global, its things, the session and its project as far as the tour reached; `lit` what the step is about. */
export function TourBox({
	things,
	shown,
	lit,
	session,
	project,
}: {
	readonly things: TourThings;
	readonly shown: ReadonlySet<Part>;
	readonly lit: ReadonlySet<Part>;
	/** The session's name. */
	readonly session: string;
	/** The project's name (none: the session is in Global). */
	readonly project: string | undefined;
}) {
	const { t } = useMessages(messages);
	// The defaults exist from the first start; their tile names the model new sessions start with.
	const labels: Record<Global, string | undefined> = { ...things, defaults: things.model ?? t("noModel") };
	const global = GLOBAL.filter((name) => shown.has(name) && labels[name] !== undefined);
	// A lit thing that isn't there yet is what the step adds.
	const adding = GLOBAL.filter((name) => lit.has(name) && labels[name] === undefined);
	const hidden = things.toolsInSession?.hidden === true;
	// The legend names what the step lights, as it really is.
	const named: { readonly title: string; readonly label: string; readonly color: Color }[] = [
		...global
			.filter((name) => lit.has(name))
			.map((name) => ({ title: t(name), label: labels[name] ?? "", color: COLORS[name] })),
		...(lit.has("agent") && things.agent !== undefined
			? [{ title: t("agent"), label: things.agent, color: AGENT }]
			: []),
		...(lit.has("widget") && things.widget !== undefined
			? [{ title: t("widget"), label: things.widget, color: WIDGET }]
			: []),
		...(lit.has("instructions") && things.instructions !== undefined
			? [{ title: things.instructions, label: t("pirate"), color: INSTRUCTIONS }]
			: []),
	];
	const sessionTiles = [
		shown.has("agent") && things.agent !== undefined ? (
			<Tile
				color={AGENT}
				icon={SmartToyIcon}
				key="agent"
				lit={lit.has("agent")}
				title={`${t("agent")}: ${things.agent}`}
			/>
		) : null,
		things.widget === undefined ? null : (
			<Tile
				color={WIDGET}
				icon={CodeIcon}
				key="widget"
				lit={lit.has("widget")}
				title={`${t("widget")}: ${things.widget}`}
			/>
		),
	].filter((tile) => tile !== null);
	const sessionFrame = (
		<Frame icon={ChatBubbleIcon} lit={lit.has("session")} name={session} tone="session">
			<div className={styles.copies}>
				{global.map((name) => {
					const Icon = ICONS[name];
					return (
						<span
							className={styles.copy}
							data-color={COLORS[name]}
							data-hidden={name === "tools" && hidden ? "" : undefined}
							data-lit={name === "tools" && lit.has("hidden") ? "" : undefined}
							key={name}
						>
							<Icon />
						</span>
					);
				})}
				{things.instructions === undefined ? null : (
					<span className={styles.copy} data-color={INSTRUCTIONS}>
						<EditSquareIcon />
					</span>
				)}
			</div>
			{sessionTiles.length === 0 ? null : <Grid slots={ROW} tiles={sessionTiles} />}
		</Frame>
	);
	return (
		<div className={styles.box}>
			<Frame icon={LayersIcon} lit={lit.has("global")} name={t("global")} tone="global">
				<Grid
					slots={2 * ROW}
					tiles={[
						...global.map((name) => (
							<Tile
								color={COLORS[name]}
								icon={ICONS[name]}
								key={name}
								lit={lit.has(name)}
								title={`${t(name)}: ${labels[name] ?? ""}`}
							/>
						)),
						...adding.map((name) => (
							<span aria-label={t(name)} className={styles.tile} data-adding="" key={name} role="img">
								<AddIcon />
							</span>
						)),
					]}
				/>
				{!shown.has("session") ? null : project === undefined ? (
					sessionFrame
				) : (
					<Frame icon={FolderIcon} lit={lit.has("project")} name={project} tone="project">
						{things.instructions === undefined ? null : (
							<Grid
								slots={ROW}
								tiles={[
									<Tile
										color={INSTRUCTIONS}
										icon={EditSquareIcon}
										key="instructions"
										lit={lit.has("instructions")}
										title={`${things.instructions}: ${t("pirate")}`}
									/>,
								]}
							/>
						)}
						{sessionFrame}
					</Frame>
				)}
			</Frame>
			{named.length === 0 && adding.length === 0 ? null : (
				<ul className={styles.legend}>
					{adding.map((name) => (
						<li key={name}>
							<span aria-hidden className={styles.swatch} data-adding="" />
							<span>
								{t("adding")} <strong>{t(name)}</strong>
							</span>
						</li>
					))}
					{named.map((each) => (
						<li key={each.title}>
							<span aria-hidden className={styles.swatch} data-color={each.color} />
							<span>
								{/* A thing named as what it is (Coding tools) says it once. */}
								<strong>{each.title}</strong> {each.label === each.title ? null : each.label}
							</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** Global's things, in the order they come into the box. */
const GLOBAL = ["provider", "defaults", "machine", "tools", "agents", "skills"] as const;

type Global = (typeof GLOBAL)[number];

/** One of the Pi mark's four colours, by number: each thing's tile takes one, so the box reads as the mark does. */
type Color = 1 | 2 | 3 | 4;

/** Each of Global's things' colour. */
const COLORS: Record<Global, Color> = { provider: 1, defaults: 4, machine: 3, tools: 2, agents: 1, skills: 4 };

/** The colours of the session's things and the project's instructions. */
const AGENT: Color = 2;
const WIDGET: Color = 3;
const INSTRUCTIONS: Color = 3;

/** Tiles in a row of a grid. */
const ROW = 6;

/** A workspace's colour, one of the Pi mark's, on its frame's icon: Global's, the session's, the project's. */
type Tone = "global" | "session" | "project";

/** Each of Global's things' icon. */
const ICONS: Record<Global, ComponentType> = {
	provider: KeyIcon,
	defaults: SettingsIcon,
	machine: ComputerIcon,
	tools: TerminalIcon,
	agents: DescriptionIcon,
	skills: BuildIcon,
};

/** A workspace as a frame: its icon and name on top, what it holds below; lit while the step is about it. */
function Frame({
	icon: Icon,
	name,
	tone,
	lit,
	children,
}: {
	readonly icon: ComponentType;
	readonly name: string;
	readonly tone: Tone;
	readonly lit: boolean;
	readonly children: ReactNode;
}) {
	return (
		<div className={styles.frame} data-lit={lit ? "" : undefined} data-tone={tone}>
			<span className={styles.frameLabel}>
				<Icon />
				{name}
			</span>
			{children}
		</div>
	);
}

/** A grid of tiles, filled up with empty ones to `slots` (more tiles than that open new rows). */
function Grid({ slots, tiles }: { readonly slots: number; readonly tiles: readonly ReactNode[] }) {
	return (
		<div className={styles.grid}>
			{tiles}
			{Array.from({ length: Math.max(0, slots - tiles.length) }, (_, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing but their place
				<span aria-hidden className={styles.tile} data-empty="" key={index} />
			))}
		</div>
	);
}

/** A thing as a tile in its colour: its icon, what it is and its name in its tooltip; it drops in, lit while the step is about it. */
function Tile({
	icon: Icon,
	title,
	color,
	lit,
}: {
	readonly icon: ComponentType;
	readonly title: string;
	readonly color: Color;
	readonly lit: boolean;
}) {
	return (
		<span
			aria-label={title}
			className={styles.tile}
			data-color={color}
			data-lit={lit ? "" : undefined}
			role="img"
			title={title}
		>
			<Icon />
		</span>
	);
}
