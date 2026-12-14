// The composer's `attach` parts (`ComposerParts`, target §18): each part's component rendered while the composer
// shows, reporting how files attach where it writes; the composer attaches with the first part, in plugin order, that
// reports one, and with none it takes no files (a paste of a file stays the browser's, Attach is not shown).

import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { type Attach, type AttacherProps, type ComposerPart, ComposerParts } from "./contract.web.ts";

/** An `attach` entry of `ComposerParts`. */
type AttachPart = Extract<ComposerPart, { readonly slot: "attach" }>;

/** Renders every `attach` part where the composer writes; `onAttach` gets the first one's report (or `undefined`). */
export const Attachers = memo(function Attachers(props: {
	readonly where: MentionWhere;
	readonly onAttach: (attach: Attach | undefined) => void;
}) {
	const parts = useRegistry(ComposerParts);
	const attachers = useMemo(() => {
		const found: AttachPart[] = [];
		for (const { value } of parts?.values() ?? []) if (value.slot === "attach") found.push(value);
		return found;
	}, [parts]);
	const [reports, setReports] = useState<ReadonlyMap<string, Attach>>(NONE);
	const report = useCallback(
		(part: string, attach: Attach | undefined) =>
			setReports((before) => {
				if (before.get(part) === attach) return before;
				const next = new Map(before);
				if (attach === undefined) next.delete(part);
				else next.set(part, attach);
				return next;
			}),
		[],
	);
	const first = attachers.find(({ part }) => reports.has(part));
	const attach = first === undefined ? undefined : reports.get(first.part);
	const { onAttach } = props;
	useEffect(() => onAttach(attach), [attach, onAttach]);
	return attachers.map(({ part, attacher: Attacher }) => (
		<Reporting Attacher={Attacher} key={part} part={part} report={report} where={props.where} />
	));
});

const NONE: ReadonlyMap<string, Attach> = new Map();

/** One part's component, its report bound to its name (one identity per part, as `AttacherProps` promises). */
function Reporting(props: {
	readonly part: string;
	readonly where: MentionWhere;
	readonly Attacher: AttachPart["attacher"];
	readonly report: (part: string, attach: Attach | undefined) => void;
}) {
	const { part, report, Attacher } = props;
	const bound = useCallback<AttacherProps["report"]>((attach) => report(part, attach), [part, report]);
	// A part gone (a reload without it) takes its report with it.
	useEffect(() => () => report(part, undefined), [part, report]);
	return <Attacher report={bound} where={props.where} />;
}
