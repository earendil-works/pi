// The file servers' status on the server (`file-status.ts`): one board per session (`FileBoard`, in memory) keeps the
// last report of the session's worker with that worker's incarnation, and shows it only while the worker that sent it
// still holds its `McpFileReport`, as Chord's presence lists it (`host.references`, design §19): an idle stop releases
// that hold, a killed worker's link drops, and either takes its entry out in the batch where it happens, so the status
// turns `null` then (nothing stored, nothing timed). A new worker has a new incarnation: the last worker's report
// never shows for it. `McpFileReport` says `missing` while the board shows nothing, so the worker reports again after
// anything that lost its report (this plugin's reload on the server starts the board over). Pages read the board
// through `McpFileStatus` and hold nothing on the worker.

import {
	type Admission,
	type Admit,
	allow,
	constant,
	deny,
	type FacetHost,
	method,
	nul,
	obj,
	type P4Principal,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { FileStatus, McpFileReport, McpFileStatus } from "./file-status.ts";
import { mcpPlugin } from "./plugin.ts";

/** A report with the incarnation of the worker that sent it. */
const Reported = obj({ incarnation: str(), status: FileStatus });

/** A report with the incarnation of the worker that sent it (see `Reported`). */
type Reported = Static<typeof Reported>;

/** One session's last report, in memory: gone with the board, once neither its worker nor a page holds it. */
const FileBoard = mcpPlugin.local("file-board", {
	version: 1,
	params: { session: SessionId },
	members: { status: union([FileStatus, nul()]), put: method(Reported) },
});

/** Serves `McpFileReport`, `McpFileStatus` and the board behind them on `host`. */
export function serveFileBoard(host: FacetHost<P4Principal>): void {
	host.serve(FileBoard, ({ session }, self) => {
		const last = self.writable<Reported | null>(null);
		return {
			// Shown only while the worker that reported still holds its report object: a link drop removes its entry.
			status: self.derive([last, host.references(McpFileReport)], ([reported, references]) =>
				reported !== null &&
				references.some(
					({ params, incarnation }) => params.session === session && incarnation === reported.incarnation,
				)
					? reported.status
					: null,
			),
			put: async (reported) => {
				last.set(reported);
				return null;
			},
		};
	});
	host.serve(
		McpFileReport,
		({ session }, _principal, _admitted, self) => {
			const board = self.get(FileBoard, { session });
			return {
				missing: self.derive([board.status], ([status]) => status === null),
				// The call's incarnation is the calling worker's, the one its reference carries.
				report: ({ status }, ctx) => board.put({ incarnation: ctx.incarnation, status }, ctx),
			};
		},
		{ admit: ownWorker },
	);
	host.serve(
		McpFileStatus,
		({ session }, _principal, _admitted, self) => {
			const board = self.get(FileBoard, { session });
			return { status: board.status };
		},
		{ admit: reader },
	);
}

const ADMITTED: Admission<Record<string, never>> = allow({});

const NOT_OWN: Admission<never> = deny("mcp: a session's own worker only");

/** `McpFileReport`'s admission: the session's own worker only. */
const ownWorker: Admit<typeof McpFileReport, P4Principal> = ({ session }, principal) =>
	constant(principal.kind === "worker" && principal.session === session ? ADMITTED : NOT_OWN);

const NO_ACCESS: Admission<never> = deny("mcp: no access to this session");

/** `McpFileStatus`'s admission: a person let in on the session's agent thing (live), the server; no worker. */
const reader: Admit<typeof McpFileStatus, P4Principal> = ({ session }, principal, self) => {
	switch (principal.kind) {
		case "server":
			return constant(ADMITTED);
		case "worker":
			return constant(NO_ACCESS);
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) => (given === null ? NO_ACCESS : ADMITTED));
		}
	}
};
