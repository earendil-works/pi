// The mutation check (testing.md rule 12; `test/mutate.ts`) for the Radius plugin's rules. The sign-in: signing the Pi
// in is an owner's, anyone but an owner sees no device code, an expired access token is refreshed once for every caller
// asking meanwhile, a rotated credential is saved though the plugin reloads mid-refresh (its successor waiting out the
// refresh's lease), a refused refresh asks to sign in again, signing out removes the credential from the vault; the Radius model provider is an owner's to make, and a
// request goes with the sign-in's access token at the signed-in gateway. The machines: nobody makes one by hand, the
// sync makes a machine Radius lists, deletes one removed there, follows a rename unless renamed in Pi, changes nothing
// with the sync off, leaves another organization's machines, remembers a hand delete until an owner adds it back (only
// a machine Radius lists), syncs at once after an enrollment, a removal and the switch turned on, keeps what it knows
// across a reload; the switch and adding back are an owner's; the plugin keeps one Radius model provider in Pi while
// signed in with its switch on, deletes it when turned off, remembers a hand delete as the switch off, leaves one made
// by hand alone, and its switch is an owner's; Radius's answers are wire input, a refused upgrade says
// why from its own status, no Radius body reaches a problem or the relay's answer and the log holds no bearer, a
// worker's target is the session's agent's only, the relay refuses an unknown or revoked ticket, Work is checked at
// each open and its loss, a delete and a sign-out close open channels, and each channel's outcome is the machine's last
// problem. The registration: it is off until an owner turns it on, an owner's, closed when turned off, its server id
// new only for another account; only the owner's channels (by principal id and organization, whatever kind) are
// opened; once replaced the link connects without `replace=1`; a response body goes within the relay's credit, a
// request body's parts are credited once p4 took them, a head the relay would refuse fails only its channel; only the
// expected shell frames the page; the sign-in route trusts its marks only on a request the relay admitted. This
// device's forwards: a private one looks unknown to visitors and every one to anyone but the owner, p4's own port is
// never reached, another page's WebSocket gets no owner's access, visitors hold at most so many channels and theirs
// end once the forward is private, a redirect to the program's address points at the forward, and the device forwards
// only while registered. A Radius machine's forwards: only this Pi's tag makes a forward its, opening a port forwarded
// already changes that forward, an agent without the feature can't forward. The
// channel, revocation and end-to-end cases need a pi-env daemon (`P4_PI_ENV_DAEMONS` in a copy, which has
// no cargo build).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/radius/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const R = "plugins/radius";
const SERVER = [`${R}/test/server.test.ts`];
const SYNC = [`${R}/test/sync.test.ts`];
const PROVIDER = [`${R}/test/provider-sync.test.ts`];
const MACHINE = [`${R}/test/machine.test.ts`];
const CHANNEL = [`${R}/test/channel.test.ts`];
const E2E = [`${R}/test/e2e.test.ts`];
const REMOTE = [`${R}/test/remote.test.ts`];
const LINK = [`${R}/test/remote-link.test.ts`];
const HTTP = [`${R}/test/remote-http.test.ts`];
const SIGN_IN = [`${R}/test/remote-sign-in.test.ts`];
const FORWARD = [`${R}/test/remote-forward.test.ts`];
const CARRIER = [`${R}/test/device-carrier.test.ts`];
const MACHINE_FORWARDS = [`${R}/test/machine-forwards.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "signing the Pi in is an owner's",
		file: `${R}/account.ts`,
		find: "await owners(SIGN_IN_OWNER_ONLY, ctx);\n\t\t\t\t\treturn signIn.start({}, ctx);",
		replace: "return signIn.start({}, ctx);",
		tests: SERVER,
		fails: "only an owner signs the Pi in",
	},
	{
		rule: "an expired access token is refreshed once for every caller asking meanwhile",
		file: `${R}/sign-in.ts`,
		find: "if (this.#refreshing?.token !== kept.token) {",
		replace: "if (this.#refreshing?.token !== kept.token || true) {",
		tests: SERVER,
		fails: "one refresh for every caller asking meanwhile",
	},
	{
		rule: "a refused refresh asks to sign in again",
		file: `${R}/sign-in.ts`,
		find: "if (draft.kept?.signIn === kept.signIn) draft.kept.refused = true;",
		replace: "",
		tests: SERVER,
		fails: "the refused sign-in shown",
	},
	{
		rule: "signing out removes the credential from the vault",
		file: `${R}/sign-in.ts`,
		find: "draft.kept = null;\n\t\t\t}, context);\n\t\t\tawait this.#removeSecret(previous.token, context);",
		replace: "draft.kept = null;\n\t\t\t}, context);",
		tests: SERVER,
		fails: "the vault keeps no credential once signed out",
	},
	{
		rule: "the Radius model provider is an owner's to make",
		file: `${R}/model-provider.ts`,
		find: 'if (by.kind === "person") await ownerOnly(by.person, messages.message("ownerOnlyProvider"), ctx);',
		replace: "",
		tests: SERVER,
		fails: "only an owner makes the Radius model provider",
	},
	{
		rule: "a request goes with the sign-in's access token at the signed-in gateway",
		file: `${R}/model-provider.ts`,
		find: "access.gateway === DEFAULT_GATEWAY ?",
		replace: "true ?",
		tests: SERVER,
		fails: "a request goes with the sign-in's token, at the signed-in gateway",
	},
	{
		rule: "anyone but an owner sees no device code",
		file: `${R}/account.ts`,
		find: 'if (owner || account.status !== "signingIn") return account;',
		replace: "return account;",
		tests: SERVER,
		fails: "no code for an Admin",
	},
	{
		rule: "a rotated credential is saved though the plugin reloads during its refresh",
		file: `${R}/sign-in.ts`,
		find: "await this.#save(kept.token, refreshed.credential);",
		replace: "",
		tests: SERVER,
		fails: "the rotated credential was saved",
	},
	{
		rule: "a reload's successor waits out a refresh under way before refreshing",
		file: `${R}/sign-in.ts`,
		find: "await this.#othersRefresh();",
		replace: "",
		tests: SERVER,
		fails: "the rotated credential was saved",
	},
	{
		rule: "nobody makes a Radius machine by hand",
		file: `${R}/contract.ts`,
		find: "\tversion: 1,\n\tstate: { machine: MachineFacts,",
		replace: "\tversion: 1,\n\tmake: { atLeast: editor },\n\tstate: { machine: MachineFacts,",
		tests: MACHINE,
		fails: "the owner isn't offered a Radius machine to make",
	},
	{
		rule: "the sync makes a machine Radius lists in Pi",
		file: `${R}/sync.ts`,
		find: "if (entry === undefined) {\n\t\t\t\tawait this.#make(",
		replace: "if (entry === undefined && false) {\n\t\t\t\tawait this.#make(",
		tests: SYNC,
		fails: "the machine in Pi",
	},
	{
		rule: "the sync deletes the thing of a machine removed at Radius",
		file: `${R}/sync.ts`,
		find: "else await this.#remove(server, entry, entry.place.thing, context);",
		replace: "",
		tests: SYNC,
		fails: "the thing went with the machine",
	},
	{
		rule: "a rename at Radius follows unless the thing was renamed in Pi",
		file: `${R}/sync.ts`,
		find: "if (now === entry.name) await things.rename(",
		replace: "await things.rename(",
		tests: SYNC,
		fails: "a rename at Radius follows unless renamed in Pi",
	},
	{
		rule: "nothing in Pi changes with the sync off",
		file: `${R}/sync.ts`,
		find: "if (machines !== undefined && this.#parts.synced.value.on)",
		replace: "if (machines !== undefined)",
		tests: SYNC,
		fails: "nothing synced with the sync off",
	},
	{
		rule: "turning the sync on syncs at once",
		file: `${R}/sync.ts`,
		find: "if (on) await sync.wake();",
		replace: "",
		tests: SYNC,
		fails: "synced once on",
	},
	{
		rule: "a sign-in to another organization deletes none of the first one's machines",
		file: `${R}/sync.ts`,
		find: "if (entry.organization !== organization || listed.has(server)) continue;",
		replace: "if (listed.has(server)) continue;",
		tests: SYNC,
		fails: "another organization's machine stays",
	},
	{
		rule: "a machine deleted by hand isn't made again",
		file: `${R}/sync.ts`,
		find: 'entry.place.kind === "going" ? undefined : { ...entry, place: DELETED }',
		replace: "undefined",
		tests: SYNC,
		fails: "a machine deleted by hand stays deleted",
	},
	{
		rule: "an owner adds a machine deleted by hand back",
		file: `${R}/sync.ts`,
		find: 'if (entry !== undefined && entry.place.kind !== "deleted") return;',
		replace: "if (entry !== undefined) return;",
		tests: SYNC,
		fails: "added back",
	},
	{
		rule: "only a machine Radius lists now is added",
		file: `${R}/sync.ts`,
		find: "const machine = (await this.#parts.api.list(context)).find((one) => one.server === server);",
		replace: "const machine = (await this.#parts.api.list(context))[0];",
		tests: SYNC,
		fails: "only a machine Radius lists now is added",
	},
	{
		rule: "an enrollment syncs at once",
		file: `${R}/machines.ts`,
		find: "const enrollment = await api.enroll(args, ctx);\n\t\t\t\t\tawait sync.wake({}, ctx);",
		replace: "const enrollment = await api.enroll(args, ctx);",
		tests: SYNC,
		fails: "made by the enrollment's sync",
	},
	{
		rule: "a removal at Radius syncs at once",
		file: `${R}/machines.ts`,
		find: "await api.remove(args, ctx);\n\t\t\t\t\tawait sync.wake({}, ctx);",
		replace: "await api.remove(args, ctx);",
		tests: MACHINE,
		fails: "its thing went with it",
	},
	{
		rule: "what the sync knows survives a reload",
		file: `${R}/sync.ts`,
		find: "\tpersist: true,\n\t// One small value",
		replace: "\tpersist: false,\n\t// One small value",
		tests: SYNC,
		fails: "the deleted one stays deleted after the reload",
	},
	{
		rule: "the sync's switch is an owner's",
		file: `${R}/account.ts`,
		find: "await owners(MACHINES_OWNER_ONLY, ctx);\n\t\t\t\t\treturn sync.setOn(args, ctx);",
		replace: "return sync.setOn(args, ctx);",
		tests: SYNC,
		fails: "the switch is an owner's",
	},
	{
		rule: "adding a machine back is an owner's",
		file: `${R}/account.ts`,
		find: "await owners(MACHINES_OWNER_ONLY, ctx);\n\t\t\t\t\treturn sync.add(args, ctx);",
		replace: "return sync.add(args, ctx);",
		tests: SYNC,
		fails: "adding back is an owner's",
	},
	{
		rule: "no Radius model provider is made with the switch off",
		file: `${R}/kept-thing.ts`,
		find: "if (!on) {",
		replace: "if (false) {",
		tests: PROVIDER,
		fails: "none with the switch off",
	},
	{
		rule: "turning the model switch off deletes the plugin's provider",
		file: `${R}/kept-thing.ts`,
		find: "await things.remove({ thing: place.thing }, ctx);",
		replace: "",
		tests: PROVIDER,
		fails: "deleted when turned off",
	},
	{
		rule: "a provider deleted by hand turns the model switch off",
		file: `${R}/kept-thing.ts`,
		find: "await write({ on: false, place: NONE }, ctx);",
		replace: "await write({ place: NONE }, ctx);",
		tests: PROVIDER,
		// The case waits for the switch off: the mutant never turns it, and the wait it began is printed.
		fails: "the switch turned off by the delete",
	},
	{
		rule: "the model switch is an owner's",
		file: `${R}/account.ts`,
		find: "await owners(MODELS_OWNER_ONLY, ctx);",
		replace: "",
		tests: PROVIDER,
		fails: "the model switch is an owner's",
	},
	{
		rule: "Radius's answers are wire input",
		file: `${R}/radius-api.ts`,
		find: "if (wrong !== undefined) throw",
		replace: "if (wrong !== undefined && false) throw",
		tests: MACHINE,
		fails: "radiusFailed",
	},
	{
		rule: "a refused upgrade says why from its own status",
		file: `${R}/channel.ts`,
		find: 'if (status === 503) return radiusError(messages.message("machineOffline"), details);',
		replace: "",
		tests: CHANNEL,
		fails: "machineOffline",
	},
	{
		rule: "no Radius body reaches a problem",
		file: `${R}/channel.ts`,
		find: "reject(refusal(status));",
		replace: 'reject(radiusError(messages.message("machineOffline"), body));',
		tests: CHANNEL,
		fails: "no bearer in a problem",
	},
	{
		rule: "the server's log never holds the bearer",
		file: `${R}/radius-api.ts`,
		find: "redacted(body, bearer)",
		replace: "body",
		tests: CHANNEL,
		fails: "the bearer redacted in the log",
	},
	{
		rule: "a refusal crosses the relay as its message key alone",
		file: `${R}/relay.ts`,
		find: "const key = problemOf(error, CONNECT_FAILED).message.key;",
		replace: "const key = JSON.stringify(problemOf(error, CONNECT_FAILED));",
		tests: CHANNEL,
		fails: "no details cross the relay",
	},
	{
		rule: "a worker's target is the session's agent's only",
		file: `${R}/targets.ts`,
		find: 'if (caller.kind !== "agent") return constant(NOT_WORKING);',
		replace: "",
		tests: MACHINE,
		fails: "no session's agent",
	},
	{
		rule: "the relay refuses an unknown ticket",
		file: `${R}/relay.ts`,
		find: "const ticketed = this.#tickets.get(ticket);",
		replace: "const ticketed = this.#tickets.get(ticket) ?? [...this.#tickets.values()][0];",
		tests: CHANNEL,
		fails: "an unknown ticket is refused",
	},
	{
		rule: "a revoked ticket is refused",
		file: `${R}/relay.ts`,
		find: "if (ticket !== undefined) this.#tickets.delete(ticket);",
		replace: "",
		tests: CHANNEL,
		fails: "a revoked ticket is refused",
	},
	{
		rule: "Work is checked at each channel open",
		file: `${R}/machine-channels.ts`,
		find: "if (ticket.work !== undefined && !ticket.work.works.value) throw",
		replace: "if (false) throw",
		tests: MACHINE,
		fails: "the held target is refused",
	},
	{
		rule: "withdrawn Work closes the agent's open channels",
		file: `${R}/machine-channels.ts`,
		find: "\t\t\t\t\trelay.value.close(ticket.key);",
		replace: "",
		tests: MACHINE,
		fails: "the open channel closed",
	},
	{
		rule: "deleting a machine closes its channels",
		file: `${R}/machine-channels.ts`,
		find: "relay.value.revokeMachine(machine);",
		replace: "",
		tests: MACHINE,
		fails: "the held target is refused",
	},
	{
		rule: "a sign-out closes every open channel",
		file: `${R}/machine-channels.ts`,
		find: "\t\t\t\t\trelay.value.closeAll();",
		replace: "",
		tests: MACHINE,
		fails: "the open channel closed",
	},
	{
		rule: "each channel's outcome is the machine's last problem",
		file: `${R}/machine-channels.ts`,
		find: "await store.report({ thing: ticket.machine, problem: null }, ctx);",
		replace: "",
		tests: E2E,
	},
	{
		rule: "the registration is off until an owner turns it on",
		file: `${R}/remote.ts`,
		find: "initial: () => ({ on: false, registration: null }),",
		replace: "initial: () => ({ on: true, registration: null }),",
		tests: REMOTE,
		fails: "the switch reads off at first",
	},
	{
		rule: "registering the Pi is an owner's",
		file: `${R}/account.ts`,
		find: "await owners(REMOTE_OWNER_ONLY, ctx);",
		replace: "",
		tests: REMOTE,
		fails: "only an owner registers the Pi",
	},
	{
		rule: "turning the registration off closes the link",
		file: `${R}/remote.ts`,
		find: "wanted.set(on.value ? access.value : undefined)",
		replace: "wanted.set(access.value)",
		tests: REMOTE,
		fails: "the host socket's close",
	},
	{
		rule: "the server id is new only for another account or gateway",
		file: `${R}/remote.ts`,
		find: "\t\t\t\tkept !== null &&",
		replace: "\t\t\t\tfalse &&",
		tests: REMOTE,
		fails: "a reconnect",
	},
	{
		rule: "only the owner's channels are opened",
		file: `${R}/remote-link.ts`,
		find: "if (!this.#isOwner(message.principal)) {",
		replace: "if (false) {",
		tests: LINK,
		fails: "refused: {}",
	},
	{
		rule: "the owner is told by principal id and organization, whatever kind",
		file: `${R}/remote-link.ts`,
		find: 'principal.kind !== "guest" &&',
		replace: 'principal.kind === "user" &&',
		tests: LINK,
		fails: "the owner whatever kind the relay names",
	},
	{
		rule: "after another host replaced it, the link connects without replace=1",
		file: `${R}/remote-link.ts`,
		find: 'claim = ended.kind === "replaced" ? "wait" : "replace";',
		replace: 'claim = "replace";',
		tests: LINK,
		fails: "no replace=1 once replaced",
	},
	{
		rule: "a response body goes within the relay's credit",
		file: `${R}/remote-http.ts`,
		find: "while (pending.length > 0 && available > 0) {\n\t\t\tconst chunk = pending[0]!;\n\t\t\tconst part = chunk.subarray(0, Math.min(chunk.byteLength, available, PART_BYTES));",
		replace:
			"while (pending.length > 0) {\n\t\t\tconst chunk = pending[0]!;\n\t\t\tconst part = chunk.subarray(0, Math.min(chunk.byteLength, PART_BYTES));",
		tests: HTTP,
		fails: "at most the window unacknowledged",
	},
	{
		rule: "a request body's parts are credited once p4 took them",
		file: `${R}/remote-http.ts`,
		find: 'if (!over && bytes > 0) sink.control({ version: 2, type: "credit", connection_id: id, bytes });',
		replace: "",
		tests: HTTP,
		fails: "the Pi's credit",
	},
	{
		rule: "a head the relay would refuse fails only its channel",
		file: `${R}/remote-http.ts`,
		find: "if (headers.length > HEADERS_MAX) return undefined;",
		replace: "",
		tests: HTTP,
		fails: "only that channel fails",
	},
	{
		rule: "only the expected shell may frame the page",
		file: `${R}/remote-mark.ts`,
		find: "if (name === SHELL_ORIGIN && value === shell) framer = shell;",
		replace: "if (name === SHELL_ORIGIN) framer = value;",
		tests: HTTP,
		fails: "framed by no other shell",
	},
	{
		rule: "the sign-in route trusts the marks only on a request this relay admitted",
		file: `${R}/remote-mark.ts`,
		find: 'if (request.provenance.kind !== "relayed" || request.provenance.relay !== RELAY) return undefined;',
		replace: "",
		tests: SIGN_IN,
		fails: 'GET {"x-pi-radius-principal"',
	},
	{
		rule: "a forward that is not public looks unknown to anyone not signed in",
		file: `${R}/remote-forward.ts`,
		find: 'if (caller === "anonymous" && !forward.public) return UNKNOWN;',
		replace: "",
		tests: FORWARD,
		fails: "a private forward looks unknown",
	},
	{
		rule: "nobody but the owner and a public forward's visitors reaches a forward",
		file: `${R}/remote-forward.ts`,
		find: ' || caller === "other") return UNKNOWN;',
		replace: ") return UNKNOWN;",
		tests: FORWARD,
		fails: "unknown to",
	},
	{
		rule: "a forward never reaches p4's own port",
		file: `${R}/remote-forward.ts`,
		find: "forward.port === ask.ownPort || ",
		replace: "",
		tests: FORWARD,
		fails: "p4's own port looks unknown",
	},
	{
		rule: "another page's WebSocket gets no owner's access to a forward",
		file: `${R}/forward-origin.ts`,
		find: 'if (kind === "ws") return false;',
		replace: "",
		tests: FORWARD,
		fails: "another page's WebSocket refused",
	},
	{
		rule: "visitors hold at most so many channels of a kind at once",
		file: `${R}/remote-forward.ts`,
		find: "if (visitor && ask.visitors >= VISITORS[ask.kind]) return BUSY;",
		replace: "",
		tests: FORWARD,
		fails: "the ninth visitor refused",
	},
	{
		rule: "a visitor's channels end once their forward is private",
		file: `${R}/remote-link.ts`,
		find: "if (!visitor || this.#forwardOf(forward)?.public === true) continue;",
		replace: "continue;",
		tests: FORWARD,
		fails: "the visitor's socket closed",
	},
	{
		rule: "a redirect to the program's own address points at the forward",
		file: `${R}/remote-http.ts`,
		find: 'lower === "location" ? publicLocation(raw[at + 1]!, target.port, pass.origin) : raw[at + 1]!',
		replace: "raw[at + 1]!",
		tests: FORWARD,
		fails: "the redirect at the forward's origin",
	},
	{
		rule: "this device forwards only while the Pi is registered with Radius",
		file: `${R}/remote.ts`,
		find: "isOn ? READY : REMOTE_OFF",
		replace: "READY",
		tests: CARRIER,
		fails: "unavailable while registration is off",
	},
	{
		rule: "only forwards tagged with this Pi's id are opened by it",
		file: `${R}/machine-forwards.ts`,
		find: "opened: tag !== undefined && tag.pi === pi ? tag.opened : null,",
		replace: "opened: tag !== undefined ? tag.opened : null,",
		tests: MACHINE_FORWARDS,
		fails: "another Pi's forward has no opener",
	},
	{
		rule: "opening a port a machine forwards already changes that forward",
		file: `${R}/machine-forwards.ts`,
		find: "found === undefined ? { tag: tagOf(await parts.pi(context), request.opened) } : { id: found.id };",
		replace: "{ tag: tagOf(await parts.pi(context), request.opened) };",
		tests: MACHINE_FORWARDS,
		fails: "one forward per port",
	},
	{
		rule: "an agent without the forwards feature can't forward",
		file: `${R}/machine-forwards.ts`,
		find: 'if (!(features ?? []).includes("forwards")) {',
		replace: "if (false) {",
		tests: MACHINE_FORWARDS,
		fails: "the old agent refused",
	},
	{
		rule: "a machine row takes its machine's fields: one machine changing renders its row alone",
		file: `${R}/account-machines.tsx`,
		find: "const MachineRow = memo(function MachineRow({",
		replace: "const MachineRow = (function MachineRow({",
		tests: [`${R}/test/account-machines.test.tsx`],
	},
];

await mutate(MUTATIONS);
