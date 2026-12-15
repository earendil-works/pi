// The composer's `attach` parts (`ComposerParts`, target §18): each part's component rendered while the composer shows.
// The composer attaches with the first part, in plugin order, that reports how; with none it takes no files.
// They are rendered too where a send outside a session uploads its files (`FilesAtSend`); a part reports `none` with
// why where nothing attaches, so such a send fails rather than waits.

import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { type AttacherProps, type AttachReport, type ComposerPart, ComposerParts } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** An `attach` entry of `ComposerParts`. */
type AttachPart = Extract<ComposerPart, { readonly slot: "attach" }>;

/** The `attach` entries of `ComposerParts`, in plugin order (one array while the registry stays). */
export function useAttachParts(): readonly AttachPart[] {
	const parts = useRegistry(ComposerParts);
	return useMemo(() => {
		const found: AttachPart[] = [];
		for (const { value } of parts?.values() ?? []) if (value.slot === "attach") found.push(value);
		return found;
	}, [parts]);
}

/**
 * Renders every `attach` part at `where`, for the composer's own place (`scope`); `onReport` gets what they report
 * together (see the file's head).
 */
export const Attachers = memo(function Attachers(props: {
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly onReport: (report: AttachReport) => void;
}) {
	const { t } = useMessages(messages);
	const attachers = useAttachParts();
	const [reports, setReports] = useState<ReadonlyMap<string, AttachReport>>(NONE);
	const report = useCallback(
		(part: string, report: AttachReport | undefined) =>
			setReports((before) => {
				if (before.get(part) === report) return before;
				const next = new Map(before);
				if (report === undefined) next.delete(part);
				else next.set(part, report);
				return next;
			}),
		[],
	);
	const together = useMemo((): AttachReport => {
		let loading = false;
		let why: string | undefined;
		for (const { part } of attachers) {
			const each = reports.get(part) ?? LOADING;
			if (each.kind === "attach") return each;
			if (each.kind === "loading") loading = true;
			else why ??= each.why;
		}
		if (loading) return LOADING;
		return { kind: "none", why: why ?? t("attachNothing") };
	}, [attachers, reports, t]);
	const { onReport } = props;
	useEffect(() => onReport(together), [together, onReport]);
	return attachers.map(({ part, attacher: Attacher }) => (
		<Reporting Attacher={Attacher} key={part} part={part} report={report} scope={props.scope} where={props.where} />
	));
});

const NONE: ReadonlyMap<string, AttachReport> = new Map();

const LOADING: AttachReport = { kind: "loading" };

/** One part's component, its report bound to its name (one identity per part, as `AttacherProps` promises). */
function Reporting(props: {
	readonly part: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly Attacher: AttachPart["attacher"];
	readonly report: (part: string, report: AttachReport | undefined) => void;
}) {
	const { part, report, Attacher } = props;
	const bound = useCallback<AttacherProps["report"]>((each) => report(part, each), [part, report]);
	// A part gone (a reload without it) takes its report with it.
	useEffect(() => () => report(part, undefined), [part, report]);
	return <Attacher report={bound} scope={props.scope} where={props.where} />;
}
