// The Plugins page's Add plugin (target §21, "Plugin sources"): a row opening a sheet with one field for a source
// (`npm:…`, `git:…`, a git URL, or a folder on the server's machine as a full path or `~/…`), Look up (an inert
// preview: nothing of the package runs and no dependency is fetched before the owner says Install), then the preview
// with Install, or the refusal's words. What comes with the source (the plugins it requires that say where they come
// from, installed where they aren't here, updated where they are too old) is listed under it, and Install installs all
// of it or nothing. Install turns on, with the source, the plugins it requires that are off (each a checkbox, on by
// default); an install that went through closes the sheet, one with trouble (refused, failed, not rolled out
// everywhere, its switch not done) says so in it. A preview shows only while the field still says what it looked up: an
// edit asks for a new lookup. The same sheet (`useInstallSheet`) opens on a source a plugin needs, looked up at once,
// and on the preview of an update that does more than update its source: one yes for all of it.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, type PluginName, shownVersion } from "@earendil-works/pi-roam/v1";
import {
	type ControlPlugins,
	type InstallAnswer,
	outcomeUnsettled,
	type PreviewPlugin,
	type PreviewWith,
	type ReadyPreview,
	recordFailed,
	type SourcePreview,
} from "@earendil-works/pi-roam/v1/control";
import {
	ActionRow,
	AddIcon,
	CheckRow,
	ErrorLine,
	InputRow,
	type PlainAccess,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import styles from "./add-plugin.module.css";
import { type ChromeWords, messages } from "./messages.ts";
import { ProblemLine } from "./problem-text.tsx";

/** The owner's plugins as Add plugin calls them: `lookUp`, `cancel` and `install`. */
type Installing = PlainAccess<typeof ControlPlugins>;

/** The Add plugin row and, while open, its sheet (see the file's head). */
export function AddPluginRow({ plugins }: { readonly plugins: Installing }) {
	const { t } = useMessages(messages);
	const install = useInstallSheet(plugins);
	return (
		<>
			<ActionRow
				data={{ "data-chrome-add-plugin": "" }}
				Icon={AddIcon}
				label={t("addPlugin")}
				onChoose={() => install.open({ kind: "empty" })}
			/>
			{install.sheet}
		</>
	);
}

/**
 * What the sheet opens on: an empty field; the source of a missing plugin, looked up at once and refused unless it holds
 * that plugin; or the preview of an update.
 */
type Opening =
	| { readonly kind: "empty" }
	| { readonly kind: "missing"; readonly source: string; readonly plugin: PluginName }
	| { readonly kind: "update"; readonly preview: ReadyPreview };

/** The install sheet of one component: `open` it, and `sheet`, what the component draws of it. */
export function useInstallSheet(plugins: Installing): {
	open(opening: Opening): void;
	readonly sheet: ReactNode;
} {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [opening, setOpening] = useState<Opening>({ kind: "empty" });
	// Each cancellation its own call: one waiting for its copy's deletion never holds back the next.
	const cancel = useAction(plugins);
	const drop = useRef((_ticket: string) => {});
	useLayoutEffect(() => {
		drop.current = (ticket) => void cancel.overlap((ctx) => plugins.cancel({ ticket }, ctx));
	});
	// The previews the sheet received and no install took, kept by the row, which outlives each opening: whichever
	// opening's end runs (a press queued behind a close may open another than the one shown), every one is declined.
	const [tickets] = useState(() => newTickets((ticket) => drop.current(ticket)));
	const open = (next: Opening) => {
		if (sheet.isOpen(ADD)) return;
		setOpening(next);
		if (next.kind === "update") tickets.received(next.preview.ticket, tickets.started());
		sheet.open(ADD, { ended: () => tickets.ended() });
	};
	const onInstalled = () => {
		// Only while its own sheet is still open: an answer landing after Back closes nothing else.
		if (sheet.isOpen(ADD)) sheet.close();
	};
	return {
		open,
		sheet: !sheet.isOpen(ADD) ? null : opening.kind === "update" ? (
			<SheetFrame onClose={sheet.close} title={t("updateAsk", opening.preview.label)}>
				<Preview onInstalled={onInstalled} plugins={plugins} preview={opening.preview} tickets={tickets} />
			</SheetFrame>
		) : (
			<SheetFrame onClose={sheet.close} title={t("addPlugin")}>
				<AddPlugin onInstalled={onInstalled} plugins={plugins} tickets={tickets} wanted={opening} />
			</SheetFrame>
		),
	};
}

/**
 * The tickets of the previews Add plugin's sheet received that no install took and nobody declined yet. A preview
 * replaced is declined at once; a sheet ending (any of its openings) declines every one waiting and starts a new
 * generation; a preview whose lookup began in an earlier generation (it outlived its sheet) is declined on arrival,
 * whatever sheet shows now: no declined copy waits for its hour.
 */
type Tickets = {
	/** The generation a lookup starting now belongs to. */
	started(): number;
	received(ticket: string, generation: number): void;
	declined(ticket: string): void;
	taken(ticket: string): void;
	ended(): void;
};

/** One sheet's tickets, `drop` cancelling one. */
function newTickets(drop: (ticket: string) => void): Tickets {
	const waiting = new Set<string>();
	let generation = 0;
	return {
		started: () => generation,
		received: (ticket, from) => {
			if (from !== generation) drop(ticket);
			else waiting.add(ticket);
		},
		declined: (ticket) => {
			if (waiting.delete(ticket)) drop(ticket);
		},
		taken: (ticket) => {
			waiting.delete(ticket);
		},
		ended: () => {
			generation += 1;
			for (const ticket of waiting) drop(ticket);
			waiting.clear();
		},
	};
}

/** Add plugin's sheet. */
const ADD = "add-plugin";

/** A lookup's answer with the text it looked up: shown only while the field still says that text. */
type Looked = { readonly text: string; readonly preview: SourcePreview };

/** The sheet's content: the field (a missing plugin's source in it, looked up at once), Look up, then the preview or the refusal. */
function AddPlugin({
	plugins,
	onInstalled,
	tickets,
	wanted,
}: {
	readonly plugins: Installing;
	readonly onInstalled: () => void;
	readonly tickets: Tickets;
	readonly wanted: Exclude<Opening, { kind: "update" }>;
}) {
	const { t } = useMessages(messages);
	const lookUp = useAction(plugins);
	const [text, setText] = useState(wanted.kind === "missing" ? wanted.source : "");
	const [looked, setLooked] = useState<Looked | undefined>(undefined);
	const source = text.trim();
	const shown = looked !== undefined && looked.text === source ? looked.preview : undefined;
	const look = () => {
		if (source === "" || lookUp.pending) return;
		// The preview this lookup replaces goes now, never offered again (a field edited back to its text shows nothing
		// until this lookup answers).
		const replaced = looked?.preview.kind === "ready" ? looked.preview.ticket : undefined;
		setLooked(undefined);
		if (replaced !== undefined) tickets.declined(replaced);
		const generation = tickets.started();
		void lookUp.run(async (ctx) => {
			// Another source typed over it is the person's own choice.
			const holds = wanted.kind === "missing" && source === wanted.source ? { holds: wanted.plugin } : {};
			const preview = await plugins.lookUp({ source, ...holds }, ctx);
			if (preview.kind === "ready") tickets.received(preview.ticket, generation);
			setLooked({ text: source, preview });
		});
	};
	// Once per sheet, also where a mount's effects run twice.
	const begun = useRef(false);
	const begin = useEffectEvent(look);
	useEffect(() => {
		if (begun.current) return;
		begun.current = true;
		begin();
	}, []);
	return (
		<Stack data-chrome-add-plugin-sheet="" gap="small">
			<RowList>
				<InputRow
					autoFocus
					data={{ "data-chrome-add-plugin-source": "" }}
					label={t("addPluginSource")}
					onChange={setText}
					onSubmit={look}
					placeholder={t("addPluginHint")}
					value={text}
				/>
			</RowList>
			{shown?.kind === "ready" ? null : (
				<div className={styles.buttons}>
					<Button data-chrome-add-plugin-look="" disabled={lookUp.pending || source === ""} onClick={look}>
						{lookUp.pending ? t("lookingUp") : t("lookUp")}
					</Button>
					<ErrorLine text={lookUp.error} />
				</div>
			)}
			{shown === undefined ? null : (
				<Looked onInstalled={onInstalled} tickets={tickets} plugins={plugins} preview={shown} />
			)}
		</Stack>
	);
}

/** A lookup's answer: the preview to install, or why there is none. */
function Looked({
	preview,
	plugins,
	onInstalled,
	tickets,
}: {
	readonly preview: SourcePreview;
	readonly plugins: Installing;
	readonly onInstalled: () => void;
	readonly tickets: Tickets;
}) {
	const { t } = useMessages(messages);
	switch (preview.kind) {
		case "ready":
			// Keyed by its ticket: another lookup's preview starts with its own choices.
			return (
				<Preview
					key={preview.ticket}
					onInstalled={onInstalled}
					plugins={plugins}
					preview={preview}
					tickets={tickets}
				/>
			);
		case "listed":
			return <RowNote data={{ "data-chrome-add-plugin-listed": "" }}>{t("sourceListed")}</RowNote>;
		case "refused":
		case "failed":
			return <ProblemLine text={preview.why} />;
	}
}

/**
 * The preview: what the source resolved to, its plugins, what comes with it, the switches it may turn on, its warnings;
 * Install, or Update for a source that is here.
 */
function Preview({
	preview,
	plugins,
	onInstalled,
	tickets,
}: {
	readonly preview: ReadyPreview;
	readonly plugins: Installing;
	readonly onInstalled: () => void;
	readonly tickets: Tickets;
}) {
	const { t } = useMessages(messages);
	const install = useAction(plugins);
	// The offered plugins left off: the rest of `offered` turns on with the install.
	const [leftOff, setLeftOff] = useState<ReadonlySet<string>>(() => new Set());
	const [trouble, setTrouble] = useState<string | undefined>(undefined);
	const go = () =>
		void install.run(async (ctx: Context) => {
			const turnOn = preview.offered.filter((name) => !leftOff.has(name));
			// The install takes the ticket whole: nothing is left to decline.
			tickets.taken(preview.ticket);
			const answer = await plugins.install({ ticket: preview.ticket, turnOn }, ctx);
			const said = installTrouble(answer, t);
			setTrouble(said);
			if (said === undefined) onInstalled();
		});
	return (
		<Stack data-chrome-add-plugin-preview={preview.source} gap="small">
			<PreviewedSource source={preview} updates={preview.replaces} />
			{preview.with.length === 0 ? null : <RowHeading>{t("previewWith")}</RowHeading>}
			{preview.with.map((source) => (
				<Stack className={styles.with} data-chrome-add-plugin-with={source.source} gap="small" key={source.source}>
					<PreviewedSource source={source} updates={source.replaces} />
					{source.warnings.map((warning) => (
						<RowNote key={warning}>{warning}</RowNote>
					))}
				</Stack>
			))}
			{preview.offered.length === 0 ? null : (
				<RowList>
					{preview.offered.map((name) => (
						<CheckRow
							checked={!leftOff.has(name)}
							data={{ "data-chrome-add-plugin-turn-on": name }}
							key={name}
							label={t("turnOnWith", name)}
							onChange={(on) =>
								setLeftOff((now) => {
									const next = new Set(now);
									if (on) next.delete(name);
									else next.add(name);
									return next;
								})
							}
						/>
					))}
				</RowList>
			)}
			{preview.warnings.map((warning) => (
				<RowNote key={warning}>{warning}</RowNote>
			))}
			<Text className={styles.trust}>{t(preview.with.length === 0 ? "previewRuns" : "previewRunsAll")}</Text>
			<div className={styles.buttons}>
				<Button data-chrome-add-plugin-install="" disabled={install.pending} onClick={go}>
					{preview.replaces === null
						? t(install.pending ? "installing" : "install")
						: t(install.pending ? "updating" : "update")}
				</Button>
				<ProblemLine text={install.error ?? trouble} />
			</div>
		</Stack>
	);
}

/** One source of a preview: what it resolved to (`updates`: from the version it runs now), and its plugins. */
function PreviewedSource({
	source: { label, artifact, pinned, plugins },
	updates,
}: {
	readonly source: Pick<PreviewWith, "label" | "artifact" | "pinned" | "plugins">;
	readonly updates: PreviewWith["replaces"];
}) {
	const { t } = useMessages(messages);
	const version = shownVersion(artifact);
	const from =
		updates !== null
			? t("previewUpdates", label, shownVersion(updates), version)
			: version === ""
				? label
				: t("previewFrom", label, version);
	return (
		<>
			<Text className={styles.from}>
				{from}
				{pinned ? ` · ${t("sourcePinned")}` : ""}
			</Text>
			{plugins.map((plugin) => (
				<PreviewedPlugin key={plugin.name} plugin={plugin} />
			))}
		</>
	);
}

/** One plugin of a preview: its title and version, its description, the plugins it requires and how they stand. */
function PreviewedPlugin({ plugin }: { readonly plugin: PreviewPlugin }) {
	const { t } = useMessages(messages);
	return (
		<Stack data-chrome-add-plugin-plugin={plugin.name} gap="xxSmall">
			<RowHeading>{t("previewPlugin", plugin.title, plugin.version)}</RowHeading>
			<Text className={styles.description}>{plugin.description}</Text>
			{plugin.requires.map(({ name, state }) => (
				<Text className={styles.requires} data-state={state} key={name}>
					{t(REQUIRES[state], name)}
				</Text>
			))}
		</Stack>
	);
}

/** How a requirement stands, by its state. */
const REQUIRES = {
	on: "requiresOn",
	off: "requiresOff",
	missing: "requiresMissing",
	added: "requiresAdded",
	updated: "requiresUpdated",
} as const;

/** What went wrong with an install, in the page's words; `undefined` when it went through and rolled out. */
export function installTrouble(answer: InstallAnswer, t: ChromeWords): string | undefined {
	switch (answer.kind) {
		case "listed":
			return t("sourceListed");
		case "refused":
		case "failed":
			return answer.why;
		case "installed": {
			const { rollout, switched } = answer;
			for (const { outcome } of [answer, ...answer.with]) if (outcomeUnsettled(outcome)) return outcome.why;
			if (rollout.kind === "owed") return t("rolloutOwed", rollout.why);
			if (rollout.kind === "applied" && rollout.record !== null && recordFailed(rollout.record))
				return t("rolloutFailed");
			if (switched !== null && switched.kind !== "delivered") return t("switchNotDone");
			return answer.restartNeeded ? t("restartToLoad") : undefined;
		}
	}
}
