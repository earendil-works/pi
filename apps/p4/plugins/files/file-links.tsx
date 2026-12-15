// `FileLinks`' implementation: the links to a session's files it gives what it holds (`FileLinking`, read through
// `useFileLink`). A path is placed as `FilePreview` places it (`fullPath`: full, or in the session's location's folder,
// on its start machine), then asked of the machine once while this `FileLinks` holds it (`Files.info`, as the reader:
// without Use there no `Files` is held and nothing links), so a path links only once the machine says it names a file
// (a folder or nothing: no link). The machine's answer that it names nothing (`namesNothing`) is kept; any other
// failure keeps nothing, so the next follower asks again. A link opens the file the machine named (its spelling) in
// the File pane's pending tab of the session's area, as a chip opens it, its line asked first (`AskedLines`) so the
// pane marks it and brings it into sight. Nothing links where the session shows without an area.

import type { Reference } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type Action, slotOf, useAction, useHost } from "@earendil-works/p4/v1/web";
import { type SessionSide, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { useLayoutEffect, useMemo, useRef } from "react";
import { AskedLines } from "./asked-line.ts";
import type { Files } from "./contract.ts";
import { type FileLinking, FileLinkingContext, type FileLinksProps, FilePane } from "./contract.web.ts";
import { fileKey } from "./file-open.ts";
import { namesNothing } from "./file-source.ts";
import { NO_READ, useMachineFiles } from "./machine-files.ts";
import { fullPath } from "./spot.ts";
import { useFilesStart } from "./start.tsx";

/** Links to session `session`'s files for `children` (see the file's head). */
export function FileLinksPart({ session, children }: FileLinksProps) {
	const start = useFilesStart(session);
	const side = useSessionSide();
	const machine = start.kind === "at" ? start.machine : undefined;
	const folder = start.kind === "at" ? start.folder : undefined;
	const hold = useMachineFiles(session, machine, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The run of the language now, for a path asked later: one answer per path while what it reads with stays.
	const run = useRef(action.overlap);
	useLayoutEffect(() => {
		run.current = action.overlap;
	});
	const host = useHost();
	const linking = useMemo(
		() =>
			files === undefined || machine === undefined || side === undefined
				? undefined
				: new Links({
						files,
						machine,
						folder,
						side,
						askLine: (key, line) => slotOf(host, AskedLines, key).set({ line, reveal: true }),
						runOf: () => run.current,
					}),
		[files, machine, folder, side, host],
	);
	// Always the same tree, links or none: what it holds keeps its state as the links come.
	return <FileLinkingContext value={linking}>{children}</FileLinkingContext>;
}

/** What the links read and open with. */
type Linked = {
	readonly files: Pick<Reference<typeof Files>, "info">;
	readonly machine: MachineId;
	/** Where relative paths are placed: the session's location's folder (none: only full paths link). */
	readonly folder: string | undefined;
	readonly side: SessionSide;
	/** Asks the File pane to mark `line` of the file keyed `key` (`fileKey`) and bring it into sight. */
	readonly askLine: (key: string, line: number) => void;
	/** The caller's latest run, each ask through it. */
	readonly runOf: () => Action["overlap"];
};

/** What is known of a path: being asked, the file it names (as the machine spells it), or nothing to link. */
type Answer =
	| { readonly kind: "asking" }
	| { readonly kind: "file"; readonly path: string }
	| { readonly kind: "none" };

const ASKING: Answer = { kind: "asking" };

const NONE: Answer = { kind: "none" };

/** A `FileLinks`' links: the answers per path, each followed by the links naming it (see the file's head). */
class Links implements FileLinking {
	readonly #linked: Linked;
	readonly #answers = new Map<string, Answer>();
	readonly #followers = new Map<string, Set<() => void>>();

	constructor(linked: Linked) {
		this.#linked = linked;
	}

	readonly named = (path: string): boolean | undefined => {
		const answer = this.#answers.get(path);
		return answer === undefined || answer.kind === "asking" ? undefined : answer.kind === "file";
	};

	readonly follow = (path: string, changed: () => void): (() => void) => {
		let followers = this.#followers.get(path);
		if (followers === undefined) {
			followers = new Set();
			this.#followers.set(path, followers);
		}
		followers.add(changed);
		this.#ask(path);
		const kept = followers;
		return () => {
			kept.delete(changed);
			if (kept.size === 0) this.#followers.delete(path);
		};
	};

	readonly open = (path: string, line: number | undefined): void => {
		const answer = this.#answers.get(path);
		if (answer?.kind !== "file") return;
		const { machine, side, askLine } = this.#linked;
		const spot = { machine, path: answer.path };
		if (line !== undefined) askLine(fileKey(spot), line);
		side.open(FilePane, spot, PENDING);
	};

	/** Asks the machine what `path` names unless it is known or asked already. */
	#ask(path: string): void {
		if (this.#answers.has(path)) return;
		const { files, folder, runOf } = this.#linked;
		const full = fullPath(path, folder);
		if (full === undefined) {
			this.#answers.set(path, NONE);
			return;
		}
		this.#answers.set(path, ASKING);
		void runOf()(async (ctx) => {
			try {
				const entry = await files.info({ path: full }, ctx);
				return entry.kind === "directory" ? NONE : { kind: "file" as const, path: entry.path };
			} catch (error) {
				if (namesNothing(error)) return NONE;
				throw error;
			}
		}).then((result) => {
			if (result.kind === "failed") {
				this.#answers.delete(path);
				return;
			}
			this.#answers.set(path, result.value);
			for (const changed of this.#followers.get(path) ?? []) changed();
		});
	}
}

/** A file opens as the area's pending tab. */
const PENDING = { pending: true } as const;
