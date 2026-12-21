// The composer's `attach` parts (`ComposerParts`, target §18): each part's component rendered while the composer shows.
// The composer attaches with the first part, in plugin order, that reports how; with none it takes no files. A failed
// upload's Retry asks the part it went through how it attaches now (`PartsReport.now`).
// They are rendered too where a send handed over to a session uploads its held files (`handed-sends.tsx`); a part
// reports `none` with why where nothing attaches, so such a send comes back rather than waits.

import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { type AttacherProps, type AttachReport, type ComposerPart, ComposerParts } from "./contract.web.ts";
import { messages } from "./messages.ts";
import type { AttachPartNow, AttachThrough } from "./uploads.ts";

/** An `attach` entry of `ComposerParts`, with the plugin that gives it. */
type AttachPart = Extract<ComposerPart, { readonly slot: "attach" }> & { readonly plugin: string };

/** The `attach` entries of `ComposerParts`, in plugin order (one array while the registry stays). */
export function useAttachParts(): readonly AttachPart[] {
	const parts = useRegistry(ComposerParts);
	return useMemo(() => {
		const found: AttachPart[] = [];
		for (const { value, plugin } of parts?.values() ?? [])
			if (value.slot === "attach") found.push({ ...value, plugin });
		return found;
	}, [parts]);
}

/**
 * What the `attach` parts report together: not known yet, through the first part in plugin order that attaches (its
 * name, its plugin and its `Attach`), or not at all, with why; and how each attaches now (`now`: a failed upload's Retry
 * goes through the part it went through).
 */
export type PartsReport = (
	| { readonly kind: "loading" }
	| ({ readonly kind: "attach" } & AttachThrough)
	| { readonly kind: "none"; readonly why: string }
) & { readonly now: AttachPartNow };

const LOADING = { kind: "loading" } as const;

/** The parts' report before they gave one: each loading. */
export const PARTS_LOADING: PartsReport = { kind: "loading", now: () => LOADING };

/** Renders every `attach` part at `where`; `onReport` gets what they report together (see the file's head). */
export const Attachers = memo(function Attachers(props: {
	readonly where: MentionWhere;
	readonly onReport: (report: PartsReport) => void;
}) {
	const { t } = useMessages(messages);
	const attachers = useAttachParts();
	const [reports, setReports] = useState<ReadonlyMap<string, Reported>>(NONE);
	const report = useCallback<Report>(
		(part, from, report) =>
			setReports((before) => {
				const was = before.get(part);
				if (report === undefined) {
					// A component's end clears its own report only, never its successor's (reported in the same commit).
					if (was?.from !== from) return before;
					const next = new Map(before);
					next.delete(part);
					return next;
				}
				if (was?.from === from && was.report === report) return before;
				return new Map(before).set(part, { from, report });
			}),
		[],
	);
	const together = useMemo((): PartsReport => {
		const now: AttachPartNow = (asked) => {
			const found = attachers.find(({ part, plugin }) => part === asked.part && plugin === asked.plugin);
			return found === undefined ? undefined : reportOf(found, reports);
		};
		let loading = false;
		let why: string | undefined;
		for (const each of attachers) {
			const report = reportOf(each, reports);
			if (report.kind === "attach")
				return { kind: "attach", part: each.part, plugin: each.plugin, attach: report.attach, now };
			if (report.kind === "loading") loading = true;
			else why ??= report.why;
		}
		if (loading) return { kind: "loading", now };
		return { kind: "none", why: why ?? t("attachNothing"), now };
	}, [attachers, reports, t]);
	const { onReport } = props;
	useEffect(() => onReport(together), [together, onReport]);
	return attachers.map(({ part, component: Attacher }) => (
		<Reporting Attacher={Attacher} key={part} part={part} report={report} where={props.where} />
	));
});

/** A part's report and the component that gave it. */
type Reported = { readonly from: AttachPart["component"]; readonly report: AttachReport };

/** Sets part `part`'s report as component `from` gives it (`undefined`: `from` ended). */
type Report = (part: string, from: AttachPart["component"], report: AttachReport | undefined) => void;

const NONE: ReadonlyMap<string, Reported> = new Map();

/** Part `part`'s report from its current component (`loading` until it gave one): a replaced one's is never used. */
function reportOf(part: AttachPart, reports: ReadonlyMap<string, Reported>): AttachReport {
	const reported = reports.get(part.part);
	return reported?.from === part.component ? reported.report : LOADING;
}

/**
 * One part's component, its report bound to its name and to it (one identity per part and component, as
 * `AttacherProps` promises). A part gone, or its component replaced (an apply of its plugin), takes its report with it:
 * the new component's is waited for, never the previous one's used, and the previous one's end never clears it.
 */
function Reporting(props: {
	readonly part: string;
	readonly where: MentionWhere;
	readonly Attacher: AttachPart["component"];
	readonly report: Report;
}) {
	const { part, report, Attacher } = props;
	const bound = useCallback<AttacherProps["report"]>((each) => report(part, Attacher, each), [part, Attacher, report]);
	useEffect(() => () => report(part, Attacher, undefined), [part, Attacher, report]);
	return <Attacher report={bound} where={props.where} />;
}
