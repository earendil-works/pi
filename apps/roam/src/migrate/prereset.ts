// The stored definitions of the last build before Pi Roam's reset to version 1 (main at 3f5ab4750d, ERNDL-1192):
// what every store `pi-roam migrate` converts must record. Never edited: it describes stores that exist.
// Generated from the manifest of prereset (the tool: ERNDL-1192's roam-reset folder, manifest.mjs and freeze.mjs).

import type { Manifest } from "./manifest.ts";

export const PRERESET: Manifest = {
	tables: {
		blobs: {
			origin: "chord",
			version: 1,
			fingerprint: "4cee0eb0738fbea5",
			columns: {
				id: {
					type: "str",
				},
				size: {
					type: "int",
				},
				refs: {
					type: "int",
				},
			},
			key: ["id"],
			indexes: {},
			older: {},
		},
		conversations: {
			origin: "durable",
			version: 1,
			fingerprint: "1fc99af4a75bcba7",
			columns: {
				id: {
					type: "int",
				},
				owner_conversation_id: {
					type: "int",
				},
				owner_task_id: {
					type: "int",
				},
				record: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["id"],
			indexes: {
				by_owner_conversation: ["owner_conversation_id"],
				by_owner_task: ["owner_task_id"],
			},
			older: {},
		},
		entries: {
			origin: "durable",
			version: 1,
			fingerprint: "850d7550058d07c9",
			columns: {
				id: {
					type: "int",
				},
				conversation_id: {
					type: "int",
				},
				commit_seq: {
					type: "int",
				},
				record: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["id"],
			indexes: {
				by_conversation: ["conversation_id"],
			},
			older: {},
		},
		entry_heads: {
			origin: "durable",
			version: 1,
			fingerprint: "bea63f09dcc0fb58",
			columns: {
				id: {
					type: "int",
				},
				conversation_id: {
					type: "int",
				},
			},
			key: ["id"],
			indexes: {
				by_conversation: ["conversation_id"],
			},
			older: {},
		},
		files: {
			origin: "chord",
			version: 1,
			fingerprint: "51840615759721c2",
			columns: {
				id: {
					type: "str",
				},
				space: {
					type: "str",
				},
				folder: {
					type: "str",
				},
				path: {
					type: "str",
				},
				version: {
					type: "int",
				},
				latest: {
					type: "int",
				},
				blob: {
					type: "str",
				},
				size: {
					type: "int",
				},
				mime: {
					type: "str",
				},
				source: {
					type: "str",
				},
				ref: {
					type: "str",
				},
				key: {
					type: "str",
				},
				created: {
					type: "int",
				},
				meta: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["id"],
			indexes: {
				by_folder: ["space", "folder", "latest", "path"],
				by_path: ["space", "path", "version"],
				by_ref: ["space", "ref", "created"],
				by_key: ["space", "key"],
				by_created: ["space", "created"],
			},
			older: {},
		},
		folders: {
			origin: "chord",
			version: 1,
			fingerprint: "885bae8d335ec784",
			columns: {
				id: {
					type: "str",
				},
				space: {
					type: "str",
				},
				parent: {
					type: "str",
				},
				path: {
					type: "str",
				},
				created: {
					type: "int",
				},
			},
			key: ["id"],
			indexes: {
				by_path: ["space", "path"],
				by_parent: ["space", "parent", "path"],
			},
			older: {},
		},
		paths: {
			origin: "chord",
			version: 1,
			fingerprint: "9d0b5c7111d8f312",
			columns: {
				space: {
					type: "str",
				},
				path: {
					type: "str",
				},
				last: {
					type: "int",
				},
			},
			key: ["space", "path"],
			indexes: {},
			older: {},
		},
		"pi.agent-to-agent.grants": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "a9d5c8fe36e87a65",
			columns: {
				request: {
					type: "str",
				},
				from: {
					type: "str",
				},
				to: {
					type: "str",
				},
				at: {
					type: "int",
				},
			},
			key: ["request"],
			indexes: {
				by_pair: ["to", "from", "at"],
				by_from: ["from"],
			},
			older: {},
		},
		"pi.agent-to-agent.inboxes": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "6aac2c06ce9c0847",
			columns: {
				session: {
					type: "str",
				},
				inbox: {
					type: "str",
				},
				whilePrivate: {
					type: "bool",
				},
			},
			key: ["session"],
			indexes: {},
			older: {},
		},
		"pi.agent-to-agent.sends": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "5bfb54414ade922a",
			columns: {
				request: {
					type: "str",
				},
				from: {
					type: "str",
				},
				to: {
					type: "str",
				},
				as: {
					type: "str",
				},
			},
			key: ["request"],
			indexes: {
				by_from: ["from"],
				by_to: ["to"],
			},
			older: {},
		},
		"pi.backup.caught-up": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "f5c0e81e64166aa1",
			columns: {
				session: {
					type: "str",
				},
				target: {
					type: "str",
				},
				done: {
					type: "bool",
				},
				failures: {
					type: "int",
				},
				firstFailedAt: {
					type: "num",
				},
				retryAt: {
					type: "num",
				},
				givenUp: {
					type: "bool",
				},
			},
			key: ["session"],
			indexes: {},
			older: {
				"1": "f5c0e81e64166aa1",
			},
		},
		"pi.backup.sessions": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "cba6dca9daac8a54",
			columns: {
				session: {
					type: "str",
				},
				kind: {
					type: "str",
				},
				state: {
					type: "json",
					optional: true,
					version: 2,
					fingerprint: "44bd3286003f9935",
				},
				changedAt: {
					type: "int",
				},
				target: {
					type: "str",
					default: "",
				},
			},
			key: ["session"],
			indexes: {
				by_target: ["target", "kind", "changedAt"],
			},
			older: {
				"1": "a28dbfed44e8a846",
			},
		},
		"pi.backup.target": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "40316d893aeb3fc8",
			columns: {
				slot: {
					type: "str",
				},
				target: {
					type: "str",
				},
				type: {
					type: "str",
				},
				settings: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["slot"],
			indexes: {},
			older: {},
		},
		"pi.canvas.boards": {
			origin: "pi-roam",
			version: 4,
			fingerprint: "069159b5d806e3f2",
			columns: {
				board: {
					type: "str",
				},
				nextZ: {
					type: "int",
				},
				items: {
					type: "int",
				},
				points: {
					type: "int",
				},
				chars: {
					type: "int",
					default: 0,
				},
				erased: {
					type: "int",
					default: 0,
				},
			},
			key: ["board"],
			indexes: {},
			older: {
				"1": "d52d4a54c14fd723",
				"2": "4bb6b8c65440440d",
				"3": "4871fb161c99b79d",
			},
		},
		"pi.canvas.erased": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "4baf445bcf9717ee",
			columns: {
				board: {
					type: "str",
				},
				item: {
					type: "str",
				},
				z: {
					type: "int",
				},
				author: {
					type: "json",
					version: 1,
					fingerprint: "3c89648a16531927",
				},
				x: {
					type: "num",
				},
				y: {
					type: "num",
				},
				w: {
					type: "num",
				},
				h: {
					type: "num",
				},
				rotation: {
					type: "num",
				},
				style: {
					type: "json",
					version: 1,
					fingerprint: "532e1d9e398bc1f9",
				},
				body: {
					type: "json",
					version: 1,
					fingerprint: "3d47775a444f76b1",
				},
				points: {
					type: "int",
				},
				erasedAt: {
					type: "int",
				},
			},
			key: ["board", "item"],
			indexes: {
				by_erased: ["board", "erasedAt", "item"],
			},
			older: {},
		},
		"pi.canvas.items": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "091149ad2558ceae",
			columns: {
				board: {
					type: "str",
				},
				item: {
					type: "str",
				},
				z: {
					type: "int",
				},
				author: {
					type: "json",
					version: 1,
					fingerprint: "3c89648a16531927",
				},
				x: {
					type: "num",
				},
				y: {
					type: "num",
				},
				w: {
					type: "num",
				},
				h: {
					type: "num",
				},
				rotation: {
					type: "num",
				},
				style: {
					type: "json",
					version: 1,
					fingerprint: "532e1d9e398bc1f9",
				},
				body: {
					type: "json",
					version: 1,
					fingerprint: "3d47775a444f76b1",
				},
				points: {
					type: "int",
				},
			},
			key: ["board", "item"],
			indexes: {
				by_z: ["board", "z"],
			},
			older: {},
		},
		"pi.coding.starter": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "ed63a6bd5edc5ed0",
			columns: {
				pi: {
					type: "str",
				},
			},
			key: ["pi"],
			indexes: {},
			older: {},
		},
		"pi.control.source-updates": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "4ea8204e0d818299",
			columns: {
				source: {
					type: "str",
				},
				against: {
					type: "json",
					version: 1,
					fingerprint: "1419a542f7e3c7e5",
				},
				request: {
					type: "str",
				},
				revision: {
					type: "int",
				},
				checkedAt: {
					type: "int",
				},
				result: {
					type: "json",
					version: 1,
					fingerprint: "c2f3061fa0b42888",
				},
			},
			key: ["source"],
			indexes: {},
			older: {},
		},
		"pi.html-widgets.errors": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "fb15ee31526ac652",
			columns: {
				widget: {
					type: "str",
				},
				version: {
					type: "int",
				},
				errors: {
					type: "json",
					version: 2,
					fingerprint: "e5367520157bce91",
				},
			},
			key: ["widget"],
			indexes: {},
			older: {
				"1": "88c836b95a1397a6",
			},
		},
		"pi.html-widgets.versions": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "ceae20356b3ed8c0",
			columns: {
				widget: {
					type: "str",
				},
				version: {
					type: "int",
				},
				html: {
					type: "str",
				},
				writtenAt: {
					type: "int",
				},
			},
			key: ["widget", "version"],
			indexes: {},
			older: {},
		},
		"pi.markdown-documents.versions": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "a874321f3ba9dce6",
			columns: {
				document: {
					type: "str",
				},
				version: {
					type: "int",
				},
				markdown: {
					type: "str",
				},
				writtenAt: {
					type: "int",
				},
			},
			key: ["document", "version"],
			indexes: {},
			older: {},
		},
		"pi.model-tools.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "47898633600fcc3e",
			columns: {
				modelTools: {
					type: "str",
				},
				disabled: {
					type: "json",
					version: 1,
					fingerprint: "70294cf0afb05293",
				},
			},
			key: ["modelTools"],
			indexes: {},
			older: {},
		},
		"pi.onboarding.progress": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "19cfd5db5dca6448",
			columns: {
				person: {
					type: "str",
				},
				track: {
					type: "str",
				},
				workspace: {
					type: "str",
					optional: true,
				},
				step: {
					type: "str",
				},
				finished: {
					type: "bool",
				},
			},
			key: ["person", "track"],
			indexes: {},
			older: {
				"1": "19cfd5db5dca6448",
			},
		},
		"pi.plugin-state.source-records": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "5db5ed414487e6bc",
			columns: {
				source: {
					type: "str",
				},
				layer: {
					type: "str",
				},
				request: {
					type: "str",
				},
				revision: {
					type: "int",
				},
				runningRequest: {
					type: "str",
					optional: true,
				},
				runningKind: {
					type: "str",
					optional: true,
				},
				runningNpmName: {
					type: "str",
					optional: true,
				},
				runningVersion: {
					type: "str",
					optional: true,
				},
				runningUrl: {
					type: "str",
					optional: true,
				},
				runningRefKind: {
					type: "str",
					optional: true,
				},
				runningRefName: {
					type: "str",
					optional: true,
				},
				runningCommit: {
					type: "str",
					optional: true,
				},
				runningPath: {
					type: "str",
					optional: true,
				},
				copy: {
					type: "str",
					optional: true,
				},
				targetKind: {
					type: "str",
					optional: true,
				},
				targetNpmName: {
					type: "str",
					optional: true,
				},
				targetVersion: {
					type: "str",
					optional: true,
				},
				targetUrl: {
					type: "str",
					optional: true,
				},
				targetRefKind: {
					type: "str",
					optional: true,
				},
				targetRefName: {
					type: "str",
					optional: true,
				},
				targetCommit: {
					type: "str",
					optional: true,
				},
				targetPath: {
					type: "str",
					optional: true,
				},
				targetCopy: {
					type: "str",
					optional: true,
				},
				pending: {
					type: "str",
				},
				pendingWhy: {
					type: "str",
					optional: true,
				},
				failedRequest: {
					type: "str",
					optional: true,
				},
				failedWhy: {
					type: "str",
					optional: true,
				},
				publishedAt: {
					type: "int",
					optional: true,
				},
				boundary: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "f757d79913db6156",
				},
			},
			key: ["source"],
			indexes: {},
			older: {},
		},
		"pi.plugin-state.source-revisions": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "18f17cba26eb2c6b",
			columns: {
				at: {
					type: "str",
				},
				last: {
					type: "int",
				},
			},
			key: ["at"],
			indexes: {},
			older: {},
		},
		"pi.plugin-state.sources": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "8b105b1ffc948a50",
			columns: {
				source: {
					type: "str",
				},
				request: {
					type: "str",
				},
				addedAt: {
					type: "int",
				},
				artifactKind: {
					type: "str",
				},
				npmName: {
					type: "str",
					optional: true,
				},
				version: {
					type: "str",
					optional: true,
				},
				url: {
					type: "str",
					optional: true,
				},
				refKind: {
					type: "str",
					optional: true,
				},
				refName: {
					type: "str",
					optional: true,
				},
				commit: {
					type: "str",
					optional: true,
				},
				path: {
					type: "str",
					optional: true,
				},
			},
			key: ["source"],
			indexes: {},
			older: {},
		},
		"pi.plugin-state.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "b31b80a133b6024a",
			columns: {
				plugin: {
					type: "str",
				},
				on: {
					type: "bool",
				},
				switchedAt: {
					type: "int",
				},
			},
			key: ["plugin"],
			indexes: {},
			older: {},
		},
		"pi.preferences.values": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "d674053254357161",
			columns: {
				person: {
					type: "str",
				},
				key: {
					type: "str",
				},
				version: {
					type: "int",
				},
				value: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["person", "key"],
			indexes: {},
			older: {},
		},
		"pi.providers.account-catalogs": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "cd02375a93388653",
			columns: {
				provider: {
					type: "str",
				},
				token: {
					type: "str",
				},
				catalog: {
					type: "json",
					version: 1,
					fingerprint: "c8967e675f7cd520",
				},
			},
			key: ["provider"],
			indexes: {},
			older: {},
		},
		"pi.providers.configs": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "36a9784bad423a5a",
			columns: {
				provider: {
					type: "str",
				},
				connection: {
					type: "json",
					version: 1,
					fingerprint: "7f9ce2ae42bd8d8d",
				},
				headers: {
					type: "json",
					version: 1,
					fingerprint: "4dc57576eeef126b",
				},
				models: {
					type: "json",
					version: 1,
					fingerprint: "21bf410bb7450c2e",
				},
				overrides: {
					type: "json",
					version: 1,
					fingerprint: "687dffb695f9f483",
				},
				revision: {
					type: "str",
				},
				hasValues: {
					type: "bool",
				},
			},
			key: ["provider"],
			indexes: {
				by_values: ["hasValues", "provider"],
			},
			older: {},
		},
		"pi.providers.device": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "1f8dcf4e5669cbaf",
			columns: {
				slot: {
					type: "str",
				},
				device: {
					type: "str",
				},
			},
			key: ["slot"],
			indexes: {},
			older: {},
		},
		"pi.providers.model-providers": {
			origin: "pi-roam",
			version: 7,
			fingerprint: "83980fe7e88cc502",
			columns: {
				provider: {
					type: "str",
				},
				providerType: {
					type: "str",
				},
				method: {
					type: "json",
					version: 1,
					fingerprint: "6c1e01307237298b",
				},
				token: {
					type: "str",
				},
				failedAt: {
					type: "int",
				},
				models: {
					type: "json",
					version: 1,
					fingerprint: "8ff8e50a2f259017",
				},
				holder: {
					type: "str",
				},
				longCache: {
					type: "bool",
					default: false,
				},
				warmCache: {
					type: "bool",
					default: true,
				},
				keyFrom: {
					type: "str",
					default: "secret",
				},
				keyValue: {
					type: "str",
					default: "",
				},
				signedFor: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "c3dd28d0c2e89d85",
				},
			},
			key: ["provider"],
			indexes: {
				by_key_from: ["keyFrom", "provider"],
			},
			older: {
				"1": "16d09f0e63b2dbd1",
				"2": "f6923e05c7d13d02",
				"3": "0a172f0ceefa09cd",
				"4": "f6923e05c7d13d02",
				"5": "d1c64a135f4d2622",
				"6": "fd587d34b72f7a57",
			},
		},
		"pi.radius.credential": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "e11ed91b57907976",
			columns: {
				slot: {
					type: "str",
				},
				thing: {
					type: "str",
				},
				token: {
					type: "str",
				},
				signIn: {
					type: "str",
				},
				failedAt: {
					type: "int",
				},
				holder: {
					type: "str",
				},
			},
			key: ["slot"],
			indexes: {},
			older: {},
		},
		"pi.radius.forwards": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "c20a5cffbe5ac1f0",
			columns: {
				forward: {
					type: "str",
				},
				port: {
					type: "int",
				},
				name: {
					type: "str",
				},
				public: {
					type: "bool",
				},
				opened: {
					type: "json",
					version: 1,
					fingerprint: "6769f28947bac446",
				},
			},
			key: ["forward"],
			indexes: {
				by_port: ["port", "forward"],
			},
			older: {},
		},
		"pi.radius.models-lists": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "5f4eaed0a6e89ccf",
			columns: {
				signIn: {
					type: "str",
				},
				entry: {
					type: "json",
					version: 2,
					fingerprint: "c8967e675f7cd520",
				},
			},
			key: ["signIn"],
			indexes: {},
			older: {
				"1": "e5d426cf2fbd051c",
			},
		},
		"pi.secrets.encrypted-values": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "87b509cf8944d26a",
			columns: {
				token: {
					type: "str",
				},
				thing: {
					type: "str",
				},
				vault: {
					type: "str",
				},
				nonce: {
					type: "str",
				},
				ciphertext: {
					type: "str",
				},
				tag: {
					type: "str",
				},
			},
			key: ["token"],
			indexes: {},
			older: {},
		},
		"pi.sessions.agents": {
			origin: "pi-roam",
			version: 5,
			fingerprint: "47dbcfeb08f62254",
			columns: {
				agentThing: {
					type: "str",
				},
				session: {
					type: "str",
				},
				createdAt: {
					type: "int",
				},
				model: {
					type: "json",
					version: 1,
					fingerprint: "60f94e10e504a9d9",
				},
				location: {
					type: "json",
					version: 2,
					fingerprint: "2f047ffc525f9451",
				},
				machine: {
					type: "str",
				},
				provider: {
					type: "str",
				},
				incarnation: {
					type: "str",
				},
				seq: {
					type: "int",
				},
				run: {
					type: "json",
					version: 1,
					fingerprint: "bbde70194ecbef42",
				},
				busy: {
					type: "int",
				},
				pending: {
					type: "int",
				},
				lastMessageAt: {
					type: "int",
				},
				answeredAt: {
					type: "int",
				},
				wakeAt: {
					type: "int",
				},
				standIn: {
					type: "str",
					default: "",
				},
				main: {
					type: "str",
					default: "1",
				},
				active: {
					type: "int",
					default: 0,
				},
			},
			key: ["agentThing"],
			indexes: {
				by_session: ["session", "agentThing"],
				pending: ["pending", "agentThing"],
				by_machine: ["machine", "session", "agentThing"],
				by_provider: ["provider", "session", "agentThing"],
			},
			older: {
				"1": "de00e6a7c3b73da4",
				"2": "56dad78af1caf579",
				"3": "ff2f24443ff9b807",
				"4": "97f67663be75dfa0",
			},
		},
		"pi.sessions.conversations": {
			origin: "pi-roam",
			version: 4,
			fingerprint: "183011e3ba888a4e",
			columns: {
				agentThing: {
					type: "str",
				},
				conversation: {
					type: "str",
				},
				name: {
					type: "str",
				},
				model: {
					type: "json",
					version: 1,
					fingerprint: "60f94e10e504a9d9",
				},
				location: {
					type: "json",
					version: 2,
					fingerprint: "2f047ffc525f9451",
				},
				run: {
					type: "json",
					version: 1,
					fingerprint: "bbde70194ecbef42",
				},
				lastActivityAt: {
					type: "int",
				},
				archived: {
					type: "int",
					default: 0,
				},
				subagent: {
					type: "int",
					default: 0,
				},
				forked: {
					type: "int",
					default: 0,
				},
			},
			key: ["agentThing", "conversation"],
			indexes: {
				by_archived: ["agentThing", "archived", "lastActivityAt", "conversation"],
				by_subagents: ["agentThing", "archived", "subagent", "lastActivityAt", "conversation"],
			},
			older: {
				"1": "5bb383b2efe5eff9",
				"2": "67b8b71970901008",
				"3": "d7a0acf601426697",
			},
		},
		"pi.sessions.defaults": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "ba4ed09b3789166e",
			columns: {
				sessionDefaults: {
					type: "str",
				},
				defaults: {
					type: "json",
					version: 3,
					fingerprint: "0b59a3361e773dcf",
				},
				machine: {
					type: "str",
				},
				provider: {
					type: "str",
				},
			},
			key: ["sessionDefaults"],
			indexes: {
				by_machine: ["machine", "sessionDefaults"],
				by_provider: ["provider", "sessionDefaults"],
			},
			older: {
				"1": "d9228da24132d667",
				"2": "589e1ca5fb52ecf4",
			},
		},
		"pi.sessions.recent": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "4ce8b86daef16d7c",
			columns: {
				person: {
					type: "str",
				},
				machine: {
					type: "str",
				},
				folder: {
					type: "str",
				},
				usedAt: {
					type: "int",
				},
			},
			key: ["person", "machine", "folder"],
			indexes: {
				by_used: ["person", "machine", "usedAt", "folder"],
			},
			older: {},
		},
		"pi.sessions.settings": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "300b29ac8abbda6f",
			columns: {
				agentThing: {
					type: "str",
				},
				conversation: {
					type: "str",
				},
				session: {
					type: "str",
				},
				model: {
					type: "json",
					version: 1,
					fingerprint: "b92c0b1aff7392cb",
				},
				location: {
					type: "json",
					version: 2,
					fingerprint: "fca3c5aa1a68084f",
				},
				compaction: {
					type: "json",
					version: 1,
					fingerprint: "576ef15883ec4c7b",
				},
				machine: {
					type: "str",
				},
				provider: {
					type: "str",
				},
				tools: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "6b652c97d56dfeee",
				},
				name: {
					type: "str",
					default: "",
				},
				forkedAt: {
					type: "int",
					optional: true,
				},
				reply: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "7f9ce2ae42bd8d8d",
				},
			},
			key: ["agentThing", "conversation"],
			indexes: {
				by_machine: ["machine", "session", "agentThing", "conversation"],
				by_provider: ["provider", "session", "agentThing", "conversation"],
				by_name: ["agentThing", "name", "conversation"],
			},
			older: {
				"1": "8d0568c39370d240",
				"2": "9c8e2c5629e82bdd",
			},
		},
		"pi.sign-in.carried-imports": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "5db8dab1838c223c",
			columns: {
				record: {
					type: "str",
				},
			},
			key: ["record"],
			indexes: {},
			older: {},
		},
		"pi.sign-in.device-links": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "c5f67ebc90b659d7",
			columns: {
				person: {
					type: "str",
				},
				hash: {
					type: "str",
				},
				expiresAt: {
					type: "int",
				},
			},
			key: ["person"],
			indexes: {},
			older: {},
		},
		"pi.sign-in.identities": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "eaa08001f1dc7538",
			columns: {
				provider: {
					type: "str",
				},
				subject: {
					type: "str",
				},
				person: {
					type: "str",
				},
			},
			key: ["provider", "subject"],
			indexes: {
				by_person: ["person", "provider", "subject"],
			},
			older: {
				"1": "03c5eafeb2dc8ab1",
			},
		},
		"pi.sign-in.sign-ins": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "b367d18655db82dd",
			columns: {
				signIn: {
					type: "str",
				},
				hash: {
					type: "str",
				},
				provider: {
					type: "str",
				},
				subject: {
					type: "str",
				},
				label: {
					type: "str",
				},
				kind: {
					type: "json",
					version: 1,
					fingerprint: "f4315907b1b0ec76",
				},
				principal: {
					type: "json",
					version: 1,
					fingerprint: "79b76df32416297e",
				},
				person: {
					type: "str",
				},
				createdAt: {
					type: "int",
				},
				lastUsedAt: {
					type: "int",
				},
			},
			key: ["signIn"],
			indexes: {
				by_person_last_used: ["person", "lastUsedAt", "signIn"],
				by_identity: ["provider", "subject", "signIn"],
				by_last_used: ["lastUsedAt", "signIn"],
			},
			older: {},
		},
		"pi.terminals.calls": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "dfcbed3d10fdfd22",
			columns: {
				session: {
					type: "str",
				},
				key: {
					type: "str",
				},
				at: {
					type: "int",
				},
				result: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "5f39a4274b15ba4c",
				},
			},
			key: ["session", "key"],
			indexes: {
				by_time: ["session", "at"],
			},
			older: {},
		},
		"pi.terminals.terminals": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "e14fa78585163c0c",
			columns: {
				session: {
					type: "str",
				},
				terminal: {
					type: "str",
				},
				number: {
					type: "int",
				},
				name: {
					type: "str",
				},
				location: {
					type: "json",
					version: 2,
					fingerprint: "5ee13a9afff33013",
				},
				opener: {
					type: "json",
					version: 1,
					fingerprint: "3c89648a16531927",
				},
				openedAt: {
					type: "int",
				},
				run: {
					type: "json",
					version: 1,
					fingerprint: "b9acd4de244f4641",
				},
				kept: {
					type: "str",
				},
				readAt: {
					type: "int",
				},
			},
			key: ["session", "terminal"],
			indexes: {
				by_opened: ["session", "openedAt"],
			},
			older: {
				"1": "82f21ead8c5629f8",
			},
		},
		"pi.test-model-provider.scripts": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "bd2626c1e7b28b7c",
			columns: {
				thing: {
					type: "str",
				},
				script: {
					type: "json",
					version: 1,
					fingerprint: "b9ff37e8cbdd3eb1",
				},
			},
			key: ["thing"],
			indexes: {},
			older: {},
		},
		"pi.things.archive-clock": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "f4a94ab7d6dcfb76",
			columns: {
				clock: {
					type: "str",
				},
				archivedAt: {
					type: "int",
				},
			},
			key: ["clock"],
			indexes: {},
			older: {},
		},
		"pi.things.elevation-approvals": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "c59122a785f1087a",
			columns: {
				session: {
					type: "str",
				},
				request: {
					type: "str",
				},
				workspace: {
					type: "str",
				},
				lasted: {
					type: "int",
				},
			},
			key: ["session"],
			indexes: {},
			older: {},
		},
		"pi.things.elevation-ends": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "faaec8b0027652eb",
			columns: {
				id: {
					type: "str",
				},
				session: {
					type: "str",
				},
				at: {
					type: "str",
				},
				place: {
					type: "str",
				},
				end: {
					type: "json",
					version: 1,
					fingerprint: "329b798ba018353e",
				},
				conversation: {
					type: "str",
					optional: true,
				},
			},
			key: ["id"],
			indexes: {},
			older: {},
		},
		"pi.things.elevations": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "26ce70daa63d7c17",
			columns: {
				at: {
					type: "str",
				},
				partyKey: {
					type: "str",
				},
				party: {
					type: "json",
					version: 1,
					fingerprint: "e3964e0100886a5a",
				},
				by: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				grantedAt: {
					type: "int",
				},
				until: {
					type: "int",
				},
				request: {
					type: "str",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
			},
			key: ["at", "partyKey"],
			indexes: {
				by_until: ["until"],
				live: ["archivedAt", "at", "partyKey"],
				archived_party: ["partyKey", "archivedAt"],
			},
			older: {},
		},
		"pi.things.group-members": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "747962207e4ca8f7",
			columns: {
				group: {
					type: "str",
				},
				person: {
					type: "str",
				},
				source: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				sourceKey: {
					type: "str",
				},
				byKey: {
					type: "str",
				},
			},
			key: ["group", "person", "sourceKey"],
			indexes: {
				by_person: ["person"],
				by_source: ["sourceKey"],
				by_setter: ["byKey", "sourceKey"],
			},
			older: {},
		},
		"pi.things.groups": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "b4124d7d03cd2d8c",
			columns: {
				group: {
					type: "str",
				},
				name: {
					type: "str",
				},
				managedBy: {
					type: "json",
					version: 1,
					fingerprint: "0c9479eabb60661f",
				},
				managedByKey: {
					type: "str",
				},
			},
			key: ["group"],
			indexes: {
				by_manager: ["managedByKey"],
			},
			older: {},
		},
		"pi.things.home": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "4e9a3141e0958252",
			columns: {
				mark: {
					type: "str",
				},
				app: {
					type: "str",
				},
			},
			key: ["mark"],
			indexes: {},
			older: {},
		},
		"pi.things.invites": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "c0f4d7543a503475",
			columns: {
				invite: {
					type: "str",
				},
				hash: {
					type: "str",
				},
				workspace: {
					type: "str",
				},
				target: {
					type: "str",
				},
				role: {
					type: "str",
				},
				note: {
					type: "str",
				},
				expiresAt: {
					type: "int",
				},
				uses: {
					type: "json",
					version: 1,
					fingerprint: "108ee22b987c35a2",
				},
				used: {
					type: "int",
				},
				group: {
					type: "str",
				},
				by: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				byKey: {
					type: "str",
				},
				redeemedBy: {
					type: "str",
				},
				secret: {
					type: "str",
					default: "",
				},
			},
			key: ["invite"],
			indexes: {
				by_expiry: ["expiresAt"],
				by_maker: ["byKey"],
				by_workspace: ["workspace"],
				by_target: ["target"],
				by_group: ["group"],
			},
			older: {
				"1": "05cc136c9a6fc7cf",
			},
		},
		"pi.things.kind-forms": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "e6d4278f056186ac",
			columns: {
				kind: {
					type: "str",
				},
				version: {
					type: "int",
				},
				fingerprint: {
					type: "str",
				},
				ticks: {
					type: "json",
					version: 3,
					fingerprint: "dc5f97cbb24ce67a",
				},
			},
			key: ["kind"],
			indexes: {},
			older: {
				"1": "659939f7eb9c0940",
				"2": "519657942f430c5b",
			},
		},
		"pi.things.marks": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "86498859b93a0a24",
			columns: {
				person: {
					type: "str",
				},
				row: {
					type: "str",
				},
				mark: {
					type: "str",
				},
				value: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
			},
			key: ["person", "row", "mark"],
			indexes: {
				by_row: ["row"],
				by_person_mark: ["person", "mark"],
				live: ["archivedAt", "person", "row", "mark"],
				archived_row: ["row", "archivedAt"],
			},
			older: {},
		},
		"pi.things.owner": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "858105370bea5dce",
			columns: {
				mark: {
					type: "str",
				},
				person: {
					type: "str",
				},
			},
			key: ["mark"],
			indexes: {},
			older: {},
		},
		"pi.things.pending-secrets": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "719b5952eceeb435",
			columns: {
				token: {
					type: "str",
				},
				thing: {
					type: "str",
				},
			},
			key: ["token"],
			indexes: {},
			older: {},
		},
		"pi.things.persons": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "18aeb423422241e8",
			columns: {
				person: {
					type: "str",
				},
				name: {
					type: "str",
				},
				owner: {
					type: "int",
				},
				madeBy: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				madeByKey: {
					type: "str",
				},
			},
			key: ["person"],
			indexes: {
				by_owner: ["owner"],
				by_maker: ["madeByKey"],
			},
			older: {},
		},
		"pi.things.places": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "bf4f7ebf4bdb6fe6",
			columns: {
				thing: {
					type: "str",
				},
				workspace: {
					type: "str",
				},
				kind: {
					type: "str",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
			},
			key: ["thing"],
			indexes: {
				by_workspace: ["workspace", "thing"],
				by_kind: ["workspace", "kind"],
				live: ["archivedAt", "thing"],
				archived: ["workspace", "archivedAt", "thing"],
			},
			older: {},
		},
		"pi.things.plugin-people": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "d64e92fcd41ec36d",
			columns: {
				plugin: {
					type: "str",
				},
				provider: {
					type: "str",
				},
				scope: {
					type: "str",
				},
				subject: {
					type: "str",
				},
				person: {
					type: "str",
				},
			},
			key: ["plugin", "provider", "scope", "subject"],
			indexes: {
				by_subject: ["plugin", "provider", "subject"],
				by_person: ["person"],
			},
			older: {},
		},
		"pi.things.policy-pushed": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "4e4a1fbb7e9433ce",
			columns: {
				kind: {
					type: "str",
				},
				field: {
					type: "str",
				},
				value: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["kind", "field"],
			indexes: {},
			older: {},
		},
		"pi.things.request-addressees": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "5a27f531ef4252aa",
			columns: {
				request: {
					type: "str",
				},
				person: {
					type: "str",
				},
				eligible: {
					type: "bool",
				},
				closed: {
					type: "bool",
				},
				reply: {
					type: "json",
					version: 1,
					fingerprint: "e27f5edcf7d4beb1",
				},
				revision: {
					type: "str",
				},
				respondedAt: {
					type: "int",
					optional: true,
				},
			},
			key: ["request", "person"],
			indexes: {
				by_inbox: ["person", "closed", "request"],
				by_revision: ["person", "revision"],
			},
			older: {},
		},
		"pi.things.request-conversations": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "c506ad153eef3a06",
			columns: {
				request: {
					type: "str",
				},
				conversation: {
					type: "str",
				},
				toolCall: {
					type: "str",
				},
				card: {
					type: "str",
				},
				entry: {
					type: "str",
					optional: true,
				},
				ancestors: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "b9ff37e8cbdd3eb1",
				},
				delivery: {
					type: "str",
					optional: true,
				},
			},
			key: ["request", "conversation"],
			indexes: {},
			older: {},
		},
		"pi.things.request-forms": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "dfbbcb8b662a405a",
			columns: {
				type: {
					type: "str",
				},
				version: {
					type: "int",
				},
				fingerprint: {
					type: "str",
				},
			},
			key: ["type"],
			indexes: {},
			older: {},
		},
		"pi.things.request-waiters": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "8fcb49837ecd15b8",
			columns: {
				request: {
					type: "str",
				},
				session: {
					type: "str",
				},
				conversation: {
					type: "str",
				},
				task: {
					type: "str",
				},
				key: {
					type: "str",
				},
				toolCall: {
					type: "str",
					optional: true,
				},
				entry: {
					type: "str",
					optional: true,
				},
				delivery: {
					type: "str",
					optional: true,
				},
			},
			key: ["session", "task", "key"],
			indexes: {
				by_request: ["request", "task"],
			},
			older: {},
		},
		"pi.things.requests": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "3cc83211992876d2",
			columns: {
				request: {
					type: "str",
				},
				workspace: {
					type: "str",
				},
				session: {
					type: "str",
				},
				attentionAt: {
					type: "str",
				},
				type: {
					type: "str",
				},
				version: {
					type: "int",
				},
				input: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
				why: {
					type: "str",
				},
				by: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				byKey: {
					type: "str",
				},
				key: {
					type: "str",
				},
				origin: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "bb0b1b66c8063be7",
				},
				rule: {
					type: "json",
					version: 1,
					fingerprint: "67fc408e4d612f75",
				},
				atLeast: {
					type: "str",
				},
				tally: {
					type: "str",
				},
				raisedAt: {
					type: "int",
				},
				expiresAt: {
					type: "int",
				},
				closedAt: {
					type: "int",
				},
				outcome: {
					type: "json",
					version: 1,
					fingerprint: "2fc3f562a7db7e31",
				},
				entry: {
					type: "str",
					optional: true,
				},
				ancestors: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "b9ff37e8cbdd3eb1",
				},
				revision: {
					type: "str",
				},
				delivery: {
					type: "str",
					optional: true,
				},
				removed: {
					type: "int",
					optional: true,
				},
				notice: {
					type: "bool",
					default: true,
				},
			},
			key: ["request"],
			indexes: {
				by_place: ["workspace", "closedAt", "request"],
				by_session: ["session", "closedAt", "request"],
				by_session_revision: ["session", "revision"],
				by_asker: ["byKey", "closedAt", "request"],
				by_open_key: ["byKey", "workspace", "type", "key", "closedAt"],
				by_deadline: ["closedAt", "expiresAt", "request"],
				by_attention: ["attentionAt"],
				by_request_key: ["byKey", "type", "key", "request"],
			},
			older: {
				"1": "fdd43e227eca79b3",
			},
		},
		"pi.things.role-request-invocations": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "9dd56a125095e723",
			columns: {
				session: {
					type: "str",
				},
				workspace: {
					type: "str",
				},
				role: {
					type: "str",
				},
				invocation: {
					type: "str",
				},
				request: {
					type: "str",
				},
			},
			key: ["session", "workspace", "role", "invocation"],
			indexes: {
				by_request: ["request"],
			},
			older: {},
		},
		"pi.things.roles": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "319c5f7818871ee9",
			columns: {
				at: {
					type: "str",
				},
				partyKey: {
					type: "str",
				},
				party: {
					type: "json",
					version: 1,
					fingerprint: "e3964e0100886a5a",
				},
				role: {
					type: "str",
				},
				extras: {
					type: "json",
					version: 1,
					fingerprint: "b9ff37e8cbdd3eb1",
				},
				source: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				sourceKey: {
					type: "str",
				},
				by: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				byKey: {
					type: "str",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
			},
			key: ["at", "partyKey"],
			indexes: {
				by_party: ["partyKey"],
				by_setter: ["byKey", "sourceKey"],
				by_at: ["at"],
				live: ["archivedAt", "at", "partyKey"],
				archived_party: ["partyKey", "archivedAt"],
				by_source_party: ["sourceKey", "partyKey"],
			},
			older: {
				"1": "23f242e2d4e20b51",
			},
		},
		"pi.things.secrets": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "4d2d6c7c9d52b5f9",
			columns: {
				token: {
					type: "str",
				},
				thing: {
					type: "str",
				},
				committed: {
					type: "bool",
					default: true,
				},
				owner: {
					type: "str",
					default: "pi.secrets",
				},
			},
			key: ["token"],
			indexes: {
				by_owner_commit_thing: ["owner", "committed", "thing"],
				by_thing_owner: ["thing", "owner"],
			},
			older: {
				"1": "2d7408877aab2648",
				"2": "ba5242338fe1440c",
			},
		},
		"pi.things.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "f168aacfe52ad474",
			columns: {
				workspace: {
					type: "str",
				},
				itemKey: {
					type: "str",
				},
				item: {
					type: "json",
					version: 1,
					fingerprint: "417ff6c107ded82c",
				},
				shown: {
					type: "bool",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
			},
			key: ["workspace", "itemKey"],
			indexes: {
				by_item: ["itemKey"],
				live: ["archivedAt", "workspace", "itemKey"],
				archived_item: ["itemKey", "archivedAt"],
			},
			older: {},
		},
		"pi.things.things": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "d7331077128d3aee",
			columns: {
				thing: {
					type: "str",
				},
				kind: {
					type: "str",
				},
				name: {
					type: "str",
				},
				view: {
					type: "str",
				},
				madeBy: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				madeByKey: {
					type: "str",
				},
				madeAt: {
					type: "int",
				},
				fixed: {
					type: "bool",
				},
				touchedAt: {
					type: "int",
				},
				attention: {
					type: "str",
				},
				summary: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
				summaryVersion: {
					type: "int",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
				keptBy: {
					type: "str",
					default: "",
				},
				keptLayer: {
					type: "str",
					default: "",
				},
				keptFile: {
					type: "str",
					default: "",
				},
				runsState: {
					type: "int",
					default: 0,
				},
				runs: {
					type: "json",
					optional: true,
					version: 1,
					fingerprint: "7d2d69eee333c04b",
				},
				runsMark: {
					type: "str",
					default: "",
				},
			},
			key: ["thing"],
			indexes: {
				by_maker: ["madeByKey", "kind"],
				live: ["archivedAt", "thing"],
				by_keeper: ["keptBy", "keptFile", "thing"],
				pending_runs: ["runsState", "kind", "archivedAt", "thing"],
				by_kind: ["kind", "archivedAt"],
			},
			older: {
				"1": "e0421d756760f4ba",
				"2": "d4b0c85c34e2324f",
			},
		},
		"pi.things.workspaces": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "28bf3c933d5f6ea4",
			columns: {
				workspace: {
					type: "str",
				},
				kind: {
					type: "str",
				},
				name: {
					type: "str",
				},
				sort: {
					type: "str",
				},
				view: {
					type: "str",
				},
				opensApp: {
					type: "bool",
				},
				madeBy: {
					type: "json",
					version: 1,
					fingerprint: "2f5bb77499b59555",
				},
				madeByKey: {
					type: "str",
				},
				madeAt: {
					type: "int",
				},
				parent: {
					type: "str",
				},
				private: {
					type: "bool",
				},
				showsThings: {
					type: "bool",
				},
				pathText: {
					type: "str",
				},
				touchedAt: {
					type: "int",
				},
				attention: {
					type: "str",
				},
				summary: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
				summaryVersion: {
					type: "int",
				},
				archivedAt: {
					type: "int",
					default: 0,
				},
				archived: {
					type: "bool",
					default: false,
				},
			},
			key: ["workspace"],
			indexes: {
				live: ["archivedAt", "workspace"],
				archived_under: ["archivedAt", "pathText"],
				archived_paths: ["archived", "pathText", "workspace"],
				archived_children: ["parent", "archivedAt", "workspace"],
				by_name: ["kind", "sort", "workspace"],
				by_activity: ["kind", "touchedAt", "workspace"],
				children: ["parent", "workspace"],
				children_of: ["parent", "kind"],
				under: ["pathText"],
				under_of: ["kind", "pathText"],
				recent: ["parent", "touchedAt", "workspace"],
				attentive: ["parent", "attention"],
			},
			older: {},
		},
		"pi.tools.coding": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "86a16c75726fde36",
			columns: {
				codingTools: {
					type: "str",
				},
				disabled: {
					type: "json",
					version: 1,
					fingerprint: "70294cf0afb05293",
				},
				maxLines: {
					type: "int",
					default: 2000,
				},
				maxBytes: {
					type: "int",
					default: 51200,
				},
			},
			key: ["codingTools"],
			indexes: {},
			older: {
				"1": "28dadbc5fc5e9704",
			},
		},
		"pi.vcs.comments": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "5bd3349a8c42056f",
			columns: {
				session: {
					type: "str",
				},
				comment: {
					type: "str",
				},
				parent: {
					type: "str",
				},
				anchor: {
					type: "json",
					version: 1,
					fingerprint: "d1a67ac3c8b51778",
				},
				body: {
					type: "str",
				},
				author: {
					type: "json",
					version: 1,
					fingerprint: "3c89648a16531927",
				},
				authorName: {
					type: "str",
				},
				at: {
					type: "int",
				},
				state: {
					type: "str",
				},
			},
			key: ["session", "comment"],
			indexes: {
				by_time: ["session", "at"],
			},
			older: {},
		},
		record_ids: {
			origin: "durable",
			version: 1,
			fingerprint: "3b12a004f5e9f237",
			columns: {
				id: {
					type: "int",
				},
				record_type: {
					type: "str",
				},
			},
			key: ["id"],
			indexes: {},
			older: {},
		},
		submissions: {
			origin: "durable",
			version: 2,
			fingerprint: "e00c49ecc0a71f7b",
			columns: {
				id: {
					type: "int",
				},
				conversation_id: {
					type: "int",
				},
				request_id: {
					type: "str",
				},
				status: {
					type: "str",
				},
				record: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["id"],
			indexes: {
				by_request: ["conversation_id", "request_id"],
				by_conversation: ["conversation_id"],
				by_status: ["status"],
			},
			older: {
				"1": "e00c49ecc0a71f7b",
			},
		},
		tasks: {
			origin: "durable",
			version: 2,
			fingerprint: "ab39659b5022fe84",
			columns: {
				id: {
					type: "int",
				},
				conversation_id: {
					type: "int",
				},
				kind: {
					type: "str",
				},
				status: {
					type: "str",
				},
				abort_requested: {
					type: "int",
				},
				background: {
					type: "int",
				},
				record: {
					type: "json",
					version: 1,
					fingerprint: "c23ed8f0cea7ec19",
				},
			},
			key: ["id"],
			indexes: {
				by_status: ["status"],
				by_conversation: ["conversation_id"],
				by_kind: ["kind"],
				by_abort_requested: ["abort_requested"],
				by_background: ["background"],
			},
			older: {
				"1": "ab39659b5022fe84",
			},
		},
	},
	documents: {
		"pi.agent-to-agent.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "aada2d43e6f5f5b2",
			keyed: true,
		},
		"pi.backup.counts": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "40d3bafeffbb6caf",
			keyed: false,
		},
		"pi.backup.settings": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "cb100252bc1eeb95",
			keyed: false,
		},
		"pi.backup.target-picks": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "54f9ee386a42aba3",
			keyed: false,
		},
		"pi.canvas.text-keys": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "45c69af2e5b5b049",
			keyed: true,
		},
		"pi.canvas.text-log": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "90e45fd2af0bc1bf",
			keyed: true,
		},
		"pi.canvas.text-snapshot": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "70e987e1125147d4",
			keyed: true,
		},
		"pi.context.settings": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "29602d7aed05896d",
			keyed: true,
		},
		"pi.control.switches": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "57feb1e22ecaa8bb",
			keyed: true,
		},
		"pi.control.update-schedule": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "db64a33c64f590ed",
			keyed: false,
		},
		"pi.docs.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "411ab43f3f7f73b6",
			keyed: true,
		},
		"pi.harness.settings": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "7d2bdc9c1bd5dfbd",
			keyed: true,
		},
		"pi.harness.switches": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "5868427ab8264a43",
			keyed: true,
		},
		"pi.html-widgets.state": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "fa75bdb4f970cac3",
			keyed: true,
		},
		"pi.markdown-documents.text-keys": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "45c69af2e5b5b049",
			keyed: true,
		},
		"pi.markdown-documents.text-log": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "90e45fd2af0bc1bf",
			keyed: true,
		},
		"pi.markdown-documents.text-snapshot": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "70e987e1125147d4",
			keyed: true,
		},
		"pi.mcp.file-sign-ins": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "33c3f628045abfbd",
			keyed: true,
		},
		"pi.mcp.files": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "69a2e10e26df27c7",
			keyed: true,
		},
		"pi.mcp.servers": {
			origin: "pi-roam",
			version: 6,
			fingerprint: "56260700ea72338d",
			keyed: true,
		},
		"pi.ports.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "20f0067b055452a6",
			keyed: true,
		},
		"pi.prompt.agents-files": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "43f16e8ea016f035",
			keyed: true,
		},
		"pi.prompt.skills": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "83b97320797f8591",
			keyed: true,
		},
		"pi.prompt.templates": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "83b97320797f8591",
			keyed: true,
		},
		"pi.prompt.texts": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "1b4b4b07b71bd6ca",
			keyed: true,
		},
		"pi.public-address.hosts": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "ecf34b0b470fbc2e",
			keyed: false,
		},
		"pi.radius.global-sign-in": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "8e7413ea77a25f65",
			keyed: false,
		},
		"pi.radius.linked-provider": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "2973f7c54b66bda4",
			keyed: false,
		},
		"pi.radius.machines": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "396d64ec6fd77d4b",
			keyed: true,
		},
		"pi.radius.mcp-server": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "2973f7c54b66bda4",
			keyed: false,
		},
		"pi.radius.problems": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "9f348c9c7530783d",
			keyed: true,
		},
		"pi.radius.prompt-cache": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "381e0265ae81a6fa",
			keyed: true,
		},
		"pi.radius.remote": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "9e07856ea18e186b",
			keyed: false,
		},
		"pi.radius.sync": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "12c3334d1d8c348e",
			keyed: false,
		},
		"pi.secrets.vault-custody": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "380d685855ba25ad",
			keyed: false,
		},
		"pi.ssh.hosts": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "46c4a4bd4a1e2bc0",
			keyed: true,
		},
		"pi.ssh.problems": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "9f348c9c7530783d",
			keyed: true,
		},
		"pi.ssh.runs": {
			origin: "pi-roam",
			version: 3,
			fingerprint: "6805d33097a2473d",
			keyed: true,
		},
		"pi.subagents.switches": {
			origin: "pi-roam",
			version: 2,
			fingerprint: "ba8e829364bca2c4",
			keyed: true,
		},
		"pi.terminals.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "7ff01a2b4284cde6",
			keyed: true,
		},
		"pi.test-model-provider.prompt-cache": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "381e0265ae81a6fa",
			keyed: true,
		},
		"pi.things.job-retry": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "ef0b6c9db88c988a",
			keyed: false,
		},
		"pi.vcs.switches": {
			origin: "pi-roam",
			version: 1,
			fingerprint: "8225f25ee9786bb1",
			keyed: true,
		},
		summary: {
			origin: "chord",
			version: 1,
			fingerprint: "a577e79596026e00",
			keyed: true,
		},
		usage: {
			origin: "chord",
			version: 1,
			fingerprint: "35c0c10894e9a343",
			keyed: false,
		},
	},
	jobs: {
		"pi.things.deliver-request": {
			version: 3,
			fingerprint: "ee53960a700f8f7f",
		},
		"pi.things.gone": {
			version: 1,
			fingerprint: "fd16ae4f7f9fc5de",
			state: "pi.things.job-retry",
		},
		"pi.things.made": {
			version: 1,
			fingerprint: "bddc2ebb7c8a670e",
			state: "pi.things.job-retry",
		},
		"pi.things.making": {
			version: 1,
			fingerprint: "dd227c40dbf652b1",
		},
		"pi.things.place-request": {
			version: 2,
			fingerprint: "8148ad4b3dcb4fae",
			state: "pi.things.job-retry",
		},
		"pi.things.remove": {
			version: 1,
			fingerprint: "f30db93e44426853",
			state: "pi.things.job-retry",
		},
		"pi.things.retire": {
			version: 1,
			fingerprint: "5a0808226992b49f",
			state: "pi.things.job-retry",
		},
		"pi.things.sign-out": {
			version: 1,
			fingerprint: "92122fda9a57ec65",
			state: "pi.things.job-retry",
		},
	},
	durableDocuments: {
		"pi.agent": {
			origin: "durable",
			version: 1,
			history: "rewindable",
		},
		"pi.codemode.journal": {
			origin: "durable",
			version: 1,
			history: "none",
		},
		"pi.codemode.run": {
			origin: "durable",
			version: 1,
			history: "none",
		},
		"pi.codemode.store": {
			origin: "durable",
			version: 1,
			history: "rewindable",
		},
		"pi.inbox": {
			origin: "durable",
			version: 1,
			history: "latest",
		},
		"pi.live": {
			origin: "durable",
			version: 4,
			history: "latest",
		},
		"pi.provider": {
			origin: "durable",
			version: 1,
			history: "latest",
		},
		"pi.sessions.archive-mark": {
			origin: "pi-roam",
			version: 1,
			history: "latest",
		},
		"pi.sessions.chat": {
			origin: "pi-roam",
			version: 1,
			history: "latest",
		},
		"pi.sessions.returns": {
			origin: "pi-roam",
			version: 1,
			history: "latest",
		},
		"pi.sessions.stops": {
			origin: "pi-roam",
			version: 1,
			history: "latest",
		},
		"pi.subagents.delivered": {
			origin: "pi-roam",
			version: 3,
			history: "latest",
		},
		"pi.tool.nested-call": {
			origin: "durable",
			version: 1,
			history: "none",
		},
		"pi.usage": {
			origin: "durable",
			version: 1,
			history: "latest",
		},
	},
	durableTasks: {
		"pi.codemode.deadline": {
			origin: "durable",
			version: 1,
		},
		"pi.compaction": {
			origin: "durable",
			version: 1,
		},
		"pi.generation": {
			origin: "durable",
			version: 3,
		},
		"pi.harness.reply-given": {
			origin: "pi-roam",
			version: 1,
		},
		"pi.sessions.archive-own": {
			origin: "pi-roam",
			version: 1,
		},
		"pi.subagents.anchor": {
			origin: "pi-roam",
			version: 1,
		},
		"pi.subagents.reporter": {
			origin: "pi-roam",
			version: 3,
		},
		"pi.tool": {
			origin: "durable",
			version: 5,
		},
	},
	requests: {
		"pi.mcp.sign-in": {
			version: 1,
			fingerprint: "4efce7be91545167:baa283d15d59bf94",
		},
		"pi.things.elevation": {
			version: 1,
			fingerprint: "1fb76b7df2383dca:a83ca7e5c69058d2",
		},
		"pi.things.question": {
			version: 1,
			fingerprint: "f7b0a4f6c7ca4471:f1724e8ceaf0bceb",
		},
		"pi.things.role": {
			version: 1,
			fingerprint: "e519eae234506acb:0eaffb7bf8a62a36",
		},
		"pi.things.thing": {
			version: 2,
			fingerprint: "5362f9a956979780:a87674fd56e696e0",
		},
	},
	preferences: {
		"pi.chrome.language": {
			version: 1,
		},
		"pi.chrome.theme": {
			version: 1,
		},
		"pi.commands.keys": {
			version: 2,
		},
		"pi.transcript.detail": {
			version: 1,
		},
	},
	kinds: {
		"pi.agent-to-agent.messages": {
			version: 1,
		},
		"pi.backup.backup": {
			version: 5,
		},
		"pi.canvas.board": {
			version: 4,
		},
		"pi.context.tools": {
			version: 1,
		},
		"pi.control.tools": {
			version: 2,
		},
		"pi.docs.tools": {
			version: 1,
		},
		"pi.environments.this-device": {
			version: 1,
		},
		"pi.harness.codemode": {
			version: 1,
		},
		"pi.harness.places": {
			version: 3,
		},
		"pi.html-widgets.widget": {
			version: 4,
		},
		"pi.markdown-documents.document": {
			version: 3,
		},
		"pi.mcp.files": {
			version: 2,
		},
		"pi.mcp.server": {
			version: 6,
		},
		"pi.model-tools.tools": {
			version: 1,
		},
		"pi.ports.forwards": {
			version: 1,
		},
		"pi.prompt.agents-files": {
			version: 1,
		},
		"pi.prompt.instructions": {
			version: 1,
		},
		"pi.prompt.skills": {
			version: 1,
		},
		"pi.prompt.templates": {
			version: 1,
		},
		"pi.providers.amazon-bedrock": {
			version: 9,
		},
		"pi.providers.ant-ling": {
			version: 9,
		},
		"pi.providers.anthropic": {
			version: 9,
		},
		"pi.providers.azure": {
			version: 9,
		},
		"pi.providers.baseten": {
			version: 9,
		},
		"pi.providers.cerebras": {
			version: 9,
		},
		"pi.providers.cloudflare-ai-gateway": {
			version: 9,
		},
		"pi.providers.cloudflare-workers-ai": {
			version: 9,
		},
		"pi.providers.compatible": {
			version: 2,
		},
		"pi.providers.deepseek": {
			version: 9,
		},
		"pi.providers.fireworks": {
			version: 9,
		},
		"pi.providers.github-copilot": {
			version: 9,
		},
		"pi.providers.google": {
			version: 9,
		},
		"pi.providers.google-vertex": {
			version: 9,
		},
		"pi.providers.groq": {
			version: 9,
		},
		"pi.providers.huggingface": {
			version: 9,
		},
		"pi.providers.kimi-coding": {
			version: 9,
		},
		"pi.providers.meta": {
			version: 9,
		},
		"pi.providers.minimax": {
			version: 9,
		},
		"pi.providers.minimax-cn": {
			version: 9,
		},
		"pi.providers.mistral": {
			version: 9,
		},
		"pi.providers.moonshotai": {
			version: 9,
		},
		"pi.providers.moonshotai-cn": {
			version: 9,
		},
		"pi.providers.nvidia": {
			version: 9,
		},
		"pi.providers.openai": {
			version: 9,
		},
		"pi.providers.openai-codex": {
			version: 9,
		},
		"pi.providers.opencode": {
			version: 9,
		},
		"pi.providers.opencode-go": {
			version: 9,
		},
		"pi.providers.openrouter": {
			version: 9,
		},
		"pi.providers.qwen-token-plan": {
			version: 9,
		},
		"pi.providers.qwen-token-plan-cn": {
			version: 9,
		},
		"pi.providers.qwen-token-plan-individual": {
			version: 9,
		},
		"pi.providers.qwen-token-plan-individual-cn": {
			version: 9,
		},
		"pi.providers.radius": {
			version: 9,
		},
		"pi.providers.together": {
			version: 9,
		},
		"pi.providers.typesafe": {
			version: 9,
		},
		"pi.providers.vercel-ai-gateway": {
			version: 9,
		},
		"pi.providers.xai": {
			version: 9,
		},
		"pi.providers.xiaomi": {
			version: 9,
		},
		"pi.providers.xiaomi-token-plan-ams": {
			version: 9,
		},
		"pi.providers.xiaomi-token-plan-cn": {
			version: 9,
		},
		"pi.providers.xiaomi-token-plan-sgp": {
			version: 9,
		},
		"pi.providers.zai": {
			version: 9,
		},
		"pi.providers.zai-coding-cn": {
			version: 9,
		},
		"pi.public-address.address": {
			version: 1,
		},
		"pi.radius.account": {
			version: 10,
		},
		"pi.radius.machine": {
			version: 1,
		},
		"pi.radius.models": {
			version: 5,
		},
		"pi.secrets.file": {
			version: 1,
		},
		"pi.secrets.macos-keychain": {
			version: 1,
		},
		"pi.secrets.settings": {
			version: 1,
		},
		"pi.sessions.agent": {
			version: 6,
		},
		"pi.sessions.defaults": {
			version: 2,
		},
		"pi.ssh.host": {
			version: 3,
		},
		"pi.subagents.tools": {
			version: 2,
		},
		"pi.terminals.tools": {
			version: 1,
		},
		"pi.test-model-provider.faux": {
			version: 4,
		},
		"pi.things.workspace": {
			version: 10,
		},
		"pi.tools.coding": {
			version: 2,
		},
		"pi.vcs.tools": {
			version: 1,
		},
	},
	workspaceKinds: {
		"pi.coding.project": {},
		"pi.sessions.session": {
			summary: {
				version: 2,
				fingerprint: "bcd67171a24de682",
			},
		},
		"pi.test-places.place": {},
		"pi.things.pi": {},
	},
};
