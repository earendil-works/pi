// `admitBySessionAccess` (target §9, "Reaching the worker"): a session worker's object admitted from its caller's
// answer on the session's agent thing (`SessionAccess`, asked of the server, live): a person granted exactly the
// answer's ticks the object's contract declares (the answer carries every tick its ticks give: Send alone is Read and
// Send), denied with none; the session's own worker and the server granted every tick the contract declares; another
// session's worker denied. So a worker object (the transcript, a conversation) checks Read, Send and Stop without a
// tick graph of its own.

import {
	type Admit,
	type AdmitSelf,
	allow,
	type Contract,
	constant,
	deny,
	type TickName,
	ticksOf,
} from "@earendil-works/chord";
import { callerKey, type P4Principal } from "../../../app.ts";
import { SessionAccess } from "../shared/session-access.ts";
import { WorkerRuntime } from "../worker.ts";

/**
 * The admission of a session worker's object of contract `Type` from the session's agent thing (see the file's head):
 * for a contract whose admission declares no data of its own (`admission: obj({})`).
 */
export function admitBySessionAccess<C extends Contract>(Type: C): Admit<C, P4Principal> {
	// The names `ticksOf` lists are the contract's ticks: its tick names.
	const declared = ticksOf(Type).map(({ name }) => name) as TickName<C>[];
	const all = allow({ granted: declared });
	const admit = (_params: unknown, principal: P4Principal, self: AdmitSelf) => {
		const session = self.registry(WorkerRuntime).value.session;
		switch (principal.kind) {
			case "server":
				return constant(all);
			case "worker":
				return constant(principal.session === session ? all : deny("a worker reaches no other session's objects"));
			case "person": {
				const answer = self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer;
				return self.derive([answer], ([given]) =>
					given === null
						? deny("no access to this session")
						: allow({ granted: declared.filter((tick) => given.ticks.includes(tick)) }),
				);
			}
		}
	};
	// `C` is generic here: TypeScript can't resolve its admitted type; every decision is `granted` of its own ticks,
	// which a contract declaring no admission data of its own admits.
	return admit as unknown as Admit<C, P4Principal>;
}
