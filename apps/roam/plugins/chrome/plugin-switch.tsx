// A plugin's switch on the owner's Plugins page (`plugins-page.tsx`, the list's rows) and in its own view
// (`plugin-view.tsx`, its head): the switch turning at once while its call is out ("Turning off…"), the one confirm for
// the plugins a switch needs (checked: them too; unchecked: the plugin alone, `others: "leave"`), a refusal's words in the
// row's muted line; that line otherwise the plugin's state, its source's update, what locks or requires it, how many of
// its requirements are off, or its description.

import {
	type Blocker,
	type Context,
	configSourceText,
	type PluginName,
	type PluginSwitch,
	type RequiredWhy,
	type SwitchLock,
	type SwitchRefusal,
	type SwitchRequest,
} from "@earendil-works/pi-roam/v1";
import type { ControlPlugins, PluginEntry, PluginEntryState, SwitchedAnswer } from "@earendil-works/pi-roam/v1/control";
import {
	CheckRow,
	ConfirmSheet,
	type Owned,
	type PlainAccess,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useState } from "react";
import { type ChromeWords, messages } from "./messages.ts";

/** What a switch calls: the owner's held plugins object (its calls are the object's, whatever a holder reads). */
export type Switching = Owned & { readonly plain: PlainAccess<typeof ControlPlugins> };

/**
 * One plugin folder as the list shows it: its row, state, title, description, icon and its view's address (a page path,
 * and as a link).
 */
export type Listed = {
	readonly row: PluginEntry;
	readonly state: PluginEntryState;
	readonly title: string;
	readonly description: string;
	readonly Icon: ComponentType;
	readonly path: string;
	readonly href: string;
};

/** A plugin as its switch's row shows it: its row, state, title, description and icon (none in its own view). */
export type Switched = Pick<Listed, "row" | "state" | "title"> & {
	readonly description?: string;
	readonly Icon?: ComponentType;
};

/** A switch that isn't required's: on or off by the app, the manifest, pi.json, the device policy or the base. */
export type Switchable = Exclude<PluginSwitch, { readonly kind: "required" }>;

/** A proposal the switch asked about: the request and the plugins it would switch with it. */
type Asked = { readonly request: SwitchRequest; readonly also: readonly PluginName[] };

/**
 * A plugin's switch: its new position shown at once while its call is out (its own guess, dropped once the call answered), "Turning off…" in its line; an answer that
 * asks to switch others too opens the one confirm; a refusal's or an owed answer's words stand in its line until the
 * next switch.
 */
export function SwitchedRow({
	listed,
	current,
	name,
	held,
	href,
	data,
	titleOf,
	update,
	label,
}: {
	readonly listed: Switched;
	readonly current: Switchable;
	readonly name: PluginName;
	readonly held: Switching;
	/** Where the row's press goes (the list's row: the plugin's view), only its switch turning; none in the view itself. */
	readonly href?: string;
	readonly data: Record<`data-${string}`, string>;
	readonly titleOf: (name: string) => string;
	readonly update: string | undefined;
	/** The switch's label: the plugin's title (the list's row), else what it says (the view's head). */
	readonly label?: string;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	// The position asked while its call is out; the server's once it answered (a call settles after its changes
	// reached the page).
	const [guess, setGuess] = useState<boolean | undefined>(undefined);
	const on = guess ?? current.on;
	const [asked, setAsked] = useState<Asked | undefined>(undefined);
	const [said, setSaid] = useState<string | undefined>(undefined);
	/** What `answer` says on this row: the confirm for a proposal, else its words (none when delivered). */
	const take = (request: SwitchRequest, answer: SwitchedAnswer) => {
		if (answer.kind === "delivered") return setSaid(undefined);
		if (answer.kind === "owed") return setSaid(t("switchOwed", answer.why));
		const [only, ...rest] = answer.refusals;
		// A proposal alone is asked; with a blocker beside it, it can't succeed: both are said.
		if (only?.kind === "also" && rest.length === 0)
			return setAsked({ request, also: request.on ? only.on : only.off });
		setSaid(
			t(
				"refusals",
				answer.refusals.map((refusal) => refusalWords(refusal, t, titleOf)),
			),
		);
	};
	const send = async (next: boolean) => {
		setGuess(next);
		setSaid(undefined);
		const request: SwitchRequest = { plugins: [name], on: next };
		const answered = await action.run((ctx) => held.plain.switch(request, ctx));
		setGuess(undefined);
		if (answered.kind === "done") take(request, answered.value);
	};
	const turning = guess !== undefined;
	const line = turning
		? t(on ? "turningOn" : "turningOff")
		: (said ?? action.error ?? lineOf(listed, current, update, t, titleOf));
	return (
		<>
			<SwitchRow
				checked={on}
				data={data}
				description={line}
				disabled={current.kind === "locked" || turning}
				Icon={listed.Icon}
				href={href}
				label={label ?? listed.title}
				onChange={send}
			/>
			{asked === undefined ? null : (
				<AlsoConfirm
					asked={asked}
					onAnswer={take}
					onClose={() => setAsked(undefined)}
					switchPlugins={(request, ctx) => held.plain.switch(request, ctx)}
					title={listed.title}
					titleOf={titleOf}
				/>
			)}
		</>
	);
}

/**
 * The one confirm of a switch others depend on (turning off) or that needs plugins that are off (turning on): its
 * checked row switches them too; unchecked, the plugin alone (`others: "leave"`).
 */
function AlsoConfirm({
	asked,
	title,
	titleOf,
	switchPlugins,
	onAnswer,
	onClose,
}: {
	readonly asked: Asked;
	readonly title: string;
	readonly titleOf: (name: string) => string;
	readonly switchPlugins: (request: SwitchRequest, ctx: Context) => Promise<SwitchedAnswer>;
	readonly onAnswer: (request: SwitchRequest, answer: SwitchedAnswer) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(true);
	const { request, also } = asked;
	const others = also.map(titleOf);
	const count = request.plugins.length + also.length;
	const act = request.on
		? all
			? t("onAct", count)
			: t("onOne", title)
		: all
			? t("offAct", count)
			: t("offOne", title);
	return (
		<ConfirmSheet
			act={act}
			danger={!request.on}
			data={{ "data-chrome-plugins-also": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				const sent: SwitchRequest = all
					? { plugins: [...request.plugins, ...also], on: request.on }
					: { ...request, others: "leave" };
				onAnswer(sent, await switchPlugins(sent, ctx));
			}}
			text={request.on ? t("alsoOnWhat") : t("alsoOffWhat")}
			title={request.on ? t("alsoOnAsk", title) : t("alsoOffAsk", title)}
		>
			<CheckRow
				checked={all}
				data={{ "data-chrome-plugins-also-row": "" }}
				label={request.on ? t("alsoOnRow", others) : t("alsoOffRow", others)}
				onChange={setAll}
			/>
		</ConfirmSheet>
	);
}

/**
 * A plugin's muted line, the first that applies: its state when not simply on or off, its source's update, what locks
 * or requires it, how many of its requirements are off while it is on, else its description.
 */
export function lineOf(
	{ row, state, description }: Switched,
	current: PluginSwitch,
	update: string | undefined,
	t: ChromeWords,
	titleOf: (name: string) => string,
): string | undefined {
	switch (state.kind) {
		case "failed":
			return t("lineFailed");
		case "changed":
			return t("lineChanged");
		case "needs_install":
			return state.next === "apply" ? t("lineInstall") : t("lineInstallRestart");
		case "off_pending":
			return t("lineOffPending");
		case "on_pending":
			return t("lineOnPending");
		default:
			break;
	}
	if (update !== undefined) return update;
	if (current.kind === "required") return requiredLine(current.why, t, titleOf);
	if (current.kind === "locked") return lockLine(current.by, t);
	if (current.on && row.needs > 0) return t("needs", row.needs);
	return description;
}

/** Why a plugin is required, in its line's words. */
export function requiredLine(why: RequiredWhy, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (why.kind) {
		case "base":
			return t("required");
		case "admin":
			return t("requiredByPolicy", configSourceText(why.origin));
		case "admin_source":
			return t("requiredBySource", why.source, configSourceText(why.origin));
		case "required_by":
			return t("requiredBy", titleOf(why.parent));
	}
}

/** What locks a switch, in its line's words. */
export function lockLine(by: SwitchLock, t: ChromeWords): string {
	switch (by.kind) {
		case "file":
			return t("setInFile");
		case "denied":
			return t("offPolicy", configSourceText(by.origin));
		case "base":
			return t("lockedByBase", by.reason);
	}
}

/** Why a plugin a switch reaches can't be switched, in a line's words. */
function blockerLine(reason: Blocker, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (reason.kind) {
		case "denied":
			return t("offPolicy", configSourceText(reason.origin));
		case "locked":
			return lockLine(reason.by, t);
		case "required":
			return requiredLine(reason.why, t, titleOf);
		case "missing":
			return t("notInstalled");
	}
}

/** A refusal in the row's words (a proposal alone is asked instead: `AlsoConfirm`). */
function refusalWords(refusal: SwitchRefusal, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (refusal.kind) {
		case "unknown":
			return t("refusedUnknown", refusal.name);
		case "required":
			return t("cantSwitch", titleOf(refusal.plugin), requiredLine(refusal.why, t, titleOf));
		case "locked":
			return t("cantSwitch", titleOf(refusal.plugin), lockLine(refusal.by, t));
		case "also":
			return t("refusedAlso", [...refusal.off, ...refusal.on].map(titleOf));
		case "blocked":
			return t(
				"cantSwitch",
				titleOf(refusal.through.at(-1) ?? refusal.plugin),
				blockerLine(refusal.reason, t, titleOf),
			);
		case "identity":
			return refusal.words;
	}
}

/**
 * A plugin's switch in its own view's facts: the switch with its full line (what locks it, its state), a required
 * plugin's line, nothing for a refused or shadowed folder (it has no switch).
 */
export function PluginSwitchFacts({
	row,
	title,
	held,
}: {
	readonly row: PluginEntry;
	readonly title: string;
	readonly held: Switching;
}) {
	const { t } = useMessages(messages);
	const current = row.switch;
	if (current === null || row.manifest === null) return null;
	// The header already gives the description. Keep this line for status and refusals.
	const switched: Switched = { row, state: row.state, title };
	const data = { "data-chrome-plugin-switch": row.plugin };
	return (
		<RowList data={{ "data-chrome-plugin-switch-facts": "" }}>
			{current.kind === "required" ? (
				<ValueRow
					data={data}
					description={lineOf(switched, current, undefined, t, (name) => name)}
					label={t("pluginEnabled")}
				/>
			) : (
				<SwitchedRow
					current={current}
					data={data}
					held={held}
					label={t("pluginEnabled")}
					listed={switched}
					name={row.manifest.name}
					titleOf={(name) => name}
					update={undefined}
				/>
			)}
		</RowList>
	);
}
