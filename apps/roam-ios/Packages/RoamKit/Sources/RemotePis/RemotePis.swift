import Foundation
import OSLog
import Observation

/// The app's Radius account, its Pis, and the Pis added by a link.
///
/// What it last knew is stored, without secrets, so the list is there at launch and offline. `refresh()` brings it up
/// to date.
@MainActor
@Observable
public final class RemotePis {
	/// The app's Radius sign-in.
	public enum AccountState: Hashable, Sendable {
		case signedOut
		case signedIn(RadiusAccount)
		/// Radius ended the sign-in, so the account's Pis open only after a new one.
		case ended(RadiusAccount)

		/// The account, also after its sign-in ended.
		public var account: RadiusAccount? {
			switch self {
			case .signedOut: nil
			case .signedIn(let account), .ended(let account): account
			}
		}
	}

	/// Where a sign-in to Radius stands.
	public enum SignInStep: Equatable, Sendable {
		case idle
		/// The browser's sheet is open or about to open.
		case browser
		/// The person must approve this code at `page` before `expires`.
		///
		/// `filled` is the same page with the code in it.
		case code(String, page: URL, filled: URL, expires: Date)
		/// Radius answered, and the app reads the account and its Pis.
		case finishing
		/// The person closed the sign-in before it was done.
		case closed
		case failed(RemoteFailure)

		/// Whether a sign-in runs.
		public var isRunning: Bool {
			switch self {
			case .idle, .closed, .failed: false
			case .browser, .code, .finishing: true
			}
		}
	}

	/// Which Pi the id in a deep link names.
	public enum LookUp: Equatable, Sendable {
		case pi(RemotePiID)
		/// The app knows no such Pi.
		case unknown
		/// The app is signed out of Radius, so it cannot tell.
		case signedOut
		/// Asking Radius failed.
		case failed(RemoteFailure)
	}

	/// Where the app finds Radius and keeps its data.
	public let configuration: RemotePisConfiguration
	/// The app's Radius sign-in.
	public private(set) var accountState = AccountState.signedOut
	/// Where a sign-in to Radius stands.
	public private(set) var signInStep = SignInStep.idle
	/// Whether a refresh runs.
	public private(set) var isRefreshing = false
	/// A link that the app was given, until the person decides about it.
	public var incoming: PiLink?
	/// Closes the windows of these Pis before their data is erased.
	@ObservationIgnored public var willRemove: ([RemotePiID]) async -> Void = { _ in }
	/// Opens the pages of this linked Pi again after another sign-in replaced theirs.
	///
	/// The data of the earlier sign-in is erased next.
	@ObservationIgnored public var didReplaceSignIn: (RemotePiID) async -> Void = { _ in }

	private var listed: [RadiusAPI.Listed] = []
	private var listing = RemotePiSection.Status.loading
	private(set) var linked: [LinkedPi] = []
	private var linkedStates: [UUID: RemotePi.State] = [:]

	private struct KeptAccount: Codable {
		var account: RadiusAccount
		var pis: [RadiusAPI.Listed]
		var opened: Set<UUID>
	}

	@ObservationIgnored private var opened: Set<UUID> = []
	@ObservationIgnored private let accountFile: KeptFile<KeptAccount>
	@ObservationIgnored private let linkedFile: KeptFile<[LinkedPi]>
	@ObservationIgnored private let secrets: any SecretStore
	@ObservationIgnored private let webData: any WebData
	@ObservationIgnored private var api: RadiusAPI
	@ObservationIgnored private let oauth: RadiusOAuth
	@ObservationIgnored private var refreshing: Task<Void, Never>?
	@ObservationIgnored private var signingIn: Task<Void, Never>?

	/// The app's remote Pis, with their secrets in the Keychain.
	public convenience init(configuration: RemotePisConfiguration = .app()) {
		self.init(
			configuration: configuration, secrets: Keychain(service: configuration.keychainService),
			webData: WebKitData())
	}

	init(configuration: RemotePisConfiguration, secrets: any SecretStore, webData: any WebData) {
		self.configuration = configuration
		self.secrets = secrets
		self.webData = webData
		accountFile = KeptFile(url: configuration.folder.appending(path: "account.json"))
		linkedFile = KeptFile(url: configuration.folder.appending(path: "linked.json"))
		// The Keychain outlives the app's removal, so a new installation first deletes what the earlier one left.
		if !FileManager.default.fileExists(atPath: configuration.folder.path) {
			secrets.removeAll()
			try? FileManager.default.createDirectory(at: configuration.folder, withIntermediateDirectories: true)
		}
		let session = RadiusSession(gateway: configuration.gateway, secrets: secrets)
		api = RadiusAPI(gateway: configuration.gateway, session: session)
		oauth = RadiusOAuth(gateway: configuration.gateway)
		linked = linkedFile.read() ?? []
		if let kept = accountFile.read() {
			accountState = .signedIn(kept.account)
			listed = kept.pis.map(\.withoutStatus)
			opened = kept.opened
		}
	}

	// MARK: - The list

	/// The Pis in their sections, as the lists show them.
	public var sections: [RemotePiSection] {
		var sections: [RemotePiSection] = []
		if let account = accountState.account {
			sections.append(
				RemotePiSection(
					kind: .account, title: account.organizationName,
					pis: listed.filter { !$0.shared }.map { pi($0, of: account) }, status: listing))
			let shared = listed.filter(\.shared)
			if !shared.isEmpty {
				sections.append(
					RemotePiSection(
						kind: .shared, title: String(localized: "Shared with you", bundle: .module),
						pis: shared.map { pi($0, of: account) }, status: .ready))
			}
		}
		if !linked.isEmpty {
			sections.append(
				RemotePiSection(
					kind: .linked, title: String(localized: "Added by link", bundle: .module), pis: linked.map(pi),
					status: .ready))
		}
		return sections
	}

	/// Whether there is neither an account nor a linked Pi.
	public var isEmpty: Bool { accountState == .signedOut && linked.isEmpty }

	/// The Pi `id`, if the app knows it.
	public func pi(_ id: RemotePiID) -> RemotePi? {
		sections.lazy.flatMap(\.pis).first { $0.id == id }
	}

	/// Asks Radius for the account's Pis, and asks each linked Pi whether it answers.
	///
	/// Only one refresh runs at a time.
	public func refresh() async {
		if let refreshing { return await refreshing.value }
		isRefreshing = true
		let task = Task {
			async let account: Void = refreshAccount()
			async let links: Void = refreshLinked()
			_ = await (account, links)
		}
		refreshing = task
		await task.value
		refreshing = nil
		isRefreshing = false
	}

	/// The Pi that the id in a deep link names (`RemotePiID.deepLinkID`).
	///
	/// Asks Radius for an id that the app does not know yet.
	public func lookUp(_ id: String) async -> LookUp {
		if let known = linked.first(where: { RemotePiID.linked($0.id).deepLinkID == id }) {
			return .pi(.linked(known.id))
		}
		func found() -> RemotePiID? {
			guard let account = accountState.account else { return nil }
			return listed.first { $0.server == id }?.id(in: account)
		}
		if let known = found() { return .pi(known) }
		guard case .signedIn(let account) = accountState else { return .signedOut }
		await refresh()
		guard accountState.account == account else { return .signedOut }
		if let known = found() { return .pi(known) }
		if case .failed(let failure) = listing, failure != .notEnabled {
			return failure == .signInEnded ? .signedOut : .failed(failure)
		}
		return .unknown
	}

	/// How a window reaches the Pi `id`.
	///
	/// The connection holds the account and the link as they are now. Ask for a new one after either changed.
	public func connection(to id: RemotePiID) -> RemoteConnection {
		let route: RemoteConnection.Route
		var store = id.dataStoreID
		switch id {
		case .radius(_, let organization, let server):
			let account = accountState.account.flatMap {
				piDataStoreID(account: $0, organization: organization, server: server) == store ? $0 : nil
			}
			route = .radius(api: api, account: account, organization: organization, server: server)
			if account != nil, opened.insert(store).inserted { keepAccount() }
		case .linked(let id):
			let pi = linked.first { $0.id == id }
			store = pi?.store ?? store
			switch pi {
			case let pi? where pi.way == .token: route = .token(pi, secrets)
			case let pi?: route = .relayed(pi)
			case nil: route = .gone
			}
		}
		return RemoteConnection(dataStoreID: store, route: route, cookies: webData.cookies(of: store))
	}

	private func pi(_ listed: RadiusAPI.Listed, of account: RadiusAccount) -> RemotePi {
		RemotePi(
			id: listed.id(in: account),
			name: listed.name ?? String(listed.server.prefix { $0 != "-" }), state: listed.state,
			showable: listed.state != .online || listed.hostBridge, shared: listed.shared,
			organizationName: listed.shared ? listed.organizationName : nil)
	}

	private func pi(_ linked: LinkedPi) -> RemotePi {
		RemotePi(
			id: .linked(linked.id), name: linked.name, state: linkedStates[linked.id] ?? .unknown,
			address: PiLink.host(of: linked.origin), signIn: linked.signIn)
	}

	private func refreshAccount() async {
		guard let account = accountState.account else { return }
		do {
			let pis = try await api.pis(of: account)
			// The person signed out or switched accounts meanwhile, so this answer is not for the account that is
			// signed in now.
			guard accountState.account == account else { return }
			listing = .ready
			accountState = .signedIn(account)
			await replaceListing(pis, of: account)
		} catch {
			guard accountState.account == account else { return }
			let failure = RemoteFailure.of(error, host: "Radius")
			if failure != .cancelled {
				Logger.remotePis.error("Radius listed nothing: \(String(describing: failure), privacy: .private)")
			}
			switch failure {
			case .signedOut, .signInEnded:
				accountState = .ended(account)
				listing = .failed(.signInEnded)
			case .notEnabled:
				listing = .failed(failure)
				return await replaceListing([], of: account)
			case .cancelled: return
			default: listing = .failed(failure)
			}
			listed = listed.map(\.withoutStatus)
		}
	}

	/// Closes withdrawn Pis but leaves their stores in `opened`, so that signing out erases them.
	private func replaceListing(_ next: [RadiusAPI.Listed], of account: RadiusAccount) async {
		let current = Set(next.map { $0.id(in: account) })
		let removed = listed.map { $0.id(in: account) }.filter { !current.contains($0) }
		listed = next
		keepAccount()
		if !removed.isEmpty { await willRemove(removed) }
	}

	private func refreshLinked() async {
		await withTaskGroup { group in
			for pi in linked {
				let connection = connection(to: .linked(pi.id))
				group.addTask {
					do {
						_ = try await connection.origin()
						return (pi, RemotePi.State.online)
					} catch {
						return (pi, error as? RemoteFailure == .needsNewLink ? .signedOut : .notAnswering)
					}
				}
			}
			// Another sign-in may have replaced this one while the check ran.
			for await (pi, state) in group where linked.contains(where: { $0.store == pi.store }) {
				linkedStates[pi.id] = state
			}
		}
	}

	private func keepAccount() {
		accountFile.write(accountState.account.map { KeptAccount(account: $0, pis: listed, opened: opened) })
	}

	// MARK: - The Radius account

	/// Signs in to Radius in a browser sheet, which `open` shows.
	///
	/// `open` returns when the sheet was sent to the app's scheme, and throws when the person closes it. Signing in to
	/// another account replaces the current one.
	public func signIn(opening open: @escaping @MainActor (URL) async throws -> Void) async {
		await signIn { [self] in
			let state = RadiusOAuth.random(bytes: 24)
			let loopback = try await OAuthLoopback.start(
				state: state, after: URL(string: "\(configuration.scheme)://signed-in")!)
			let stay = SignInStay(loopback)
			defer {
				stay.end()
				loopback.stop()
			}
			let authorization = try await oauth.authorization(redirect: loopback.redirect, state: state)
			let sheet = Task {
				// The sheet may report its end just before the code arrives, so the loopback listens a little longer.
				do {
					try await open(authorization.page)
					try await Task.sleep(for: .seconds(2))
				} catch {}
				loopback.stop()
			}
			defer { sheet.cancel() }
			let code = try await loopback.code()
			signInStep = .finishing
			return try await oauth.exchange(code, of: authorization)
		}
	}

	/// Signs in to Radius with a code that the person approves in any browser, on any device.
	public func signInWithCode() async {
		await signIn { [self] in
			let device = try await oauth.device()
			signInStep = .code(device.userCode, page: device.page, filled: device.filled, expires: device.expires)
			var interval = device.interval
			while device.expires > .now {
				try await Task.sleep(for: interval)
				do {
					switch try await oauth.poll(device) {
					case .granted(let credential): return credential
					case .pending: break
					case .slowDown: interval += .seconds(5)
					}
				} catch RemoteFailure.unreachable, RemoteFailure.noNetwork {
					// The network is often away for a moment when the app returns to the front. The code is still
					// valid.
					continue
				}
			}
			throw RemoteFailure.codeExpired
		}
	}

	/// Cancels the sign-in to Radius that runs now.
	public func cancelSignIn() {
		signingIn?.cancel()
		if !signInStep.isRunning { signInStep = .idle }
	}

	/// Signs out of Radius, on this device and at Radius.
	///
	/// The account's Pis leave the list, and what their pages kept on this device is erased.
	public func signOut() async {
		signingIn?.cancel()
		await signingIn?.value
		await forgetAccount()
	}

	private func signIn(_ credential: @escaping @MainActor () async throws -> RadiusCredential) async {
		if let signingIn {
			signingIn.cancel()
			await signingIn.value
		}
		signInStep = .browser
		let task = Task {
			do {
				try await take(try await credential())
				signInStep = .idle
			} catch {
				let failure = RemoteFailure.of(error, host: "Radius")
				signInStep = Task.isCancelled ? .idle : failure == .cancelled ? .closed : .failed(failure)
				if case .failed = signInStep {
					Logger.remotePis.error("no Radius sign-in: \(String(describing: failure), privacy: .private)")
				}
			}
		}
		signingIn = task
		await task.value
		if signingIn == task { signingIn = nil }
	}

	/// Finds out whose `credential` it is before anything changes, so that a failed sign-in keeps the current one.
	private func take(_ credential: RadiusCredential) async throws {
		signInStep = .finishing
		let account: RadiusAccount
		do {
			let candidate = RadiusSession(gateway: configuration.gateway, secrets: MemorySecrets())
			try await candidate.signIn(credential)
			account = try await RadiusAPI(gateway: configuration.gateway, session: candidate).account()
			try Task.checkCancellation()
			if let before = accountState.account,
				before.principal != account.principal || before.organization != account.organization
			{
				await forgetAccount()
			}
			if let before = try await api.session.signIn(credential) { revoke(before) }
		} catch {
			revoke(credential)
			throw error
		}
		accountState = .signedIn(account)
		listing = .loading
		keepAccount()
		await refreshing?.value
		await refresh()
	}

	private func revoke(_ credential: RadiusCredential) {
		Task { [oauth] in
			if await !oauth.revoke(credential) { Logger.remotePis.error("Radius did not end a sign-in") }
		}
	}

	private func forgetAccount() async {
		guard let account = accountState.account else { return }
		let ids = listed.map { $0.id(in: account) }
		let stores = opened
		let ended = await api.session.signOut()
		let gateway = configuration.gateway
		api = RadiusAPI(gateway: gateway, session: RadiusSession(gateway: gateway, secrets: secrets))
		accountState = .signedOut
		listed = []
		listing = .loading
		opened = []
		accountFile.write(nil)
		await willRemove(ids)
		for store in stores { await webData.erase(store) }
		if let ended { revoke(ended) }
	}

	// MARK: - Links

	/// Takes `url`, and returns whether it is one of the package's links.
	///
	/// A link that adds a Pi waits in `incoming`, and its host is asked nothing before the person agrees. Any app can
	/// open `<scheme>://signed-in`, so it only brings the app back. `OAuthLoopback` checks the real answer.
	@discardableResult public func handle(_ url: URL) -> Bool {
		guard url.scheme?.lowercased() == configuration.scheme.lowercased() else { return false }
		if url.host()?.lowercased() == "signed-in" { return true }
		guard url.host()?.lowercased() == "add",
			let link = try? PiLink(url, configuration: configuration)
		else { return false }
		incoming = link
		return true
	}

	#if DEBUG
		/// Follows `link` without asking the person, for the launch arguments of tests.
		///
		/// A Pi that was added from the same address is returned as it is.
		public func add(link: String, name: String = "Tester") async throws(RemoteFailure) -> RemotePiID {
			let link = try PiLink(link, configuration: configuration)
			if case .signIn(_, let origin, _, _) = link, let known = linked.first(where: { $0.origin == origin }) {
				return .linked(known.id)
			}
			do {
				guard case .added(let id, _, _) = try await follow(link, name: name) else {
					throw RemoteFailure.notALink
				}
				return id
			} catch {
				throw RemoteFailure.of(error, host: link.host ?? "Radius")
			}
		}
	#endif

	enum Followed: Equatable {
		case added(RemotePiID, route: String, known: Bool)
		case asksName(note: String)
		case joins(URL)
	}

	func follow(_ link: PiLink, name: String? = nil) async throws -> Followed {
		switch link {
		case .radiusInvite(let url): return .joins(url)
		case .radiusPi(let organization, let server, let route):
			guard let account = accountState.account else { throw RemoteFailure.signedOut }
			if !listed.contains(where: { $0.server == server && $0.organization == organization }) {
				await refresh()
				guard accountState.account == account else { throw RemoteFailure.signedOut }
			}
			// The link may name the organization by a word other than its id.
			let found =
				listed.first { $0.server == server && $0.organization == organization }
				?? listed.first { $0.server == server }
			guard let found else { throw RemoteFailure.notListed }
			return .added(found.id(in: account), route: route, known: true)
		case .page(let origin, let route):
			if let known = linked.first(where: { $0.origin == origin }) {
				return .added(.linked(known.id), route: route, known: true)
			}
			throw RemoteFailure.onlyAnAddress(host: PiLink.host(of: origin))
		case .signIn(let way, let origin, let path, let token):
			guard Self.loopbackReachesPis || !Wire.isLoopback(origin) else { throw RemoteFailure.loopbackLink }
			let known = linked.first { $0.origin == origin && $0.way == .token }
			let kept = known.flatMap { secrets.read($0.secret) }.map { String(decoding: $0, as: UTF8.self) }
			let signIn = LinkSignIn(origin: origin)
			let result = try await signIn.follow(path: path, token: token, name: name, as: way == .invite ? kept : nil)
			// The person may have followed another link or removed the Pi meanwhile, and this answer must not undo
			// that.
			let current = linked.first { $0.origin == origin && $0.way == .token }
			guard current?.store == known?.store else {
				if case .signedIn(let token, _) = result,
					current.flatMap({ secrets.read($0.secret) }) != Data(token.utf8)
				{
					await signIn.signOut(token)
				}
				throw RemoteFailure.cancelled
			}
			switch result {
			case .asksName(let note): return .asksName(note: note)
			case .joined(let route):
				guard let known else { throw RemoteFailure.notAPi(host: PiLink.host(of: origin)) }
				linkedStates[known.id] = .online
				return .added(.linked(known.id), route: route, known: true)
			case .signedIn(let token, let route):
				// The Pi may answer with the sign-in that the app already has.
				if let known, token == kept {
					linkedStates[known.id] = .online
					return .added(.linked(known.id), route: route, known: true)
				}
				let pi: LinkedPi
				do {
					pi = try await signedIn(token, at: origin, as: current)
				} catch {
					// The app could not store this sign-in, so it must not stay valid at the Pi.
					await signIn.signOut(token)
					throw error
				}
				if let kept { await signIn.signOut(kept) }
				return .added(.linked(pi.id), route: route, known: known != nil)
			}
		}
	}

	func joined(_ origin: URL, store: UUID) -> RemotePiID {
		keep(LinkedPi(id: store, origin: origin, name: LinkedPi.name(for: origin, id: store), way: .relayed))
		return .linked(store)
	}

	func abandon(_ store: UUID) async {
		await webData.erase(store)
	}

	/// The Simulator shares the loopback of the Mac, where a Pi may run.
	static let loopbackReachesPis: Bool = {
		#if targetEnvironment(simulator) || os(macOS)
			true
		#else
			false
		#endif
	}()

	/// Takes `token`, a new sign-in at `origin`, for the Pi `known` or for a new one.
	///
	/// The app cannot tell whether the same person signed in. So the sign-in gets an identity and a data store of its
	/// own, and what the earlier one kept is erased.
	private func signedIn(_ token: String, at origin: URL, as known: LinkedPi?) async throws -> LinkedPi {
		let id = known?.id ?? UUID()
		var pi = known ?? LinkedPi(id: id, origin: origin, name: LinkedPi.name(for: origin, id: id), way: .token)
		if known != nil { pi.signIn = UUID() }
		var next = linked.filter { $0.id != pi.id }
		next.insert(pi, at: linked.firstIndex { $0.id == pi.id } ?? next.endIndex)
		// Stored under a new name, so that the earlier token stays valid until the file names this one.
		try secrets.write(Data(token.utf8), as: pi.secret)
		do {
			try linkedFile.keep(next)
		} catch {
			secrets.remove(pi.secret)
			throw RemoteFailure.notKept
		}
		linked = next
		linkedStates[pi.id] = .online
		if let known {
			secrets.remove(known.secret)
			await didReplaceSignIn(.linked(pi.id))
			await webData.erase(known.store)
		}
		return pi
	}

	private func keep(_ pi: LinkedPi) {
		linked.append(pi)
		linkedStates[pi.id] = .online
		linkedFile.write(linked)
	}

	/// Sets the name of the linked Pi `id` on this device.
	///
	/// An empty name restores the one made of its address.
	public func rename(_ id: RemotePiID, to name: String) {
		guard case .linked(let id) = id, let index = linked.firstIndex(where: { $0.id == id }) else { return }
		let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
		linked[index].name = name.isEmpty ? LinkedPi.name(for: linked[index].origin, id: id) : String(name.prefix(80))
		linkedFile.write(linked)
	}

	/// Removes the linked Pi `id`, signs out of it, and erases what its pages kept.
	public func remove(_ id: RemotePiID) async {
		guard case .linked(let key) = id, let pi = linked.first(where: { $0.id == key }) else { return }
		let token = secrets.read(pi.secret).map { String(decoding: $0, as: UTF8.self) }
		linked.removeAll { $0.id == key }
		linkedStates[key] = nil
		linkedFile.write(linked)
		secrets.remove(pi.secret)
		await willRemove([id])
		await webData.erase(pi.store)
		if let token { Task { await LinkSignIn(origin: pi.origin).signOut(token) } }
	}
}

extension RadiusAPI.Listed {
	fileprivate var withoutStatus: Self {
		Self(
			server: server, organization: organization, organizationName: organizationName, name: name, state: .unknown,
			hostBridge: hostBridge, shared: shared)
	}

	fileprivate func id(in account: RadiusAccount) -> RemotePiID {
		.radius(
			store: piDataStoreID(account: account, organization: organization, server: server),
			organization: organization, server: server)
	}
}
