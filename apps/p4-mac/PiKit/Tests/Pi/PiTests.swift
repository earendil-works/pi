// A Pi as the app knows it (Pi.swift): its identity, the value a window keeps across launches, comes back as it was
// stored; p4's rule for a Pi's name; where no source says, a Pi is reached in the Pis folder of the app's home folder;
// the command that starts it is `p4` or `p4 --pi <name>`, none for a name p4 does not take.

import Foundation
import Testing

@testable import PiKit

@Suite struct PiTests {
	@Test(arguments: [Pi.ID.defaultPi, .local(name: "dev"), .local(name: "x; rm")])
	func anIdentityComesBackAsItWasStored(_ id: Pi.ID) throws {
		let stored = try JSONEncoder().encode(id)
		#expect(try JSONDecoder().decode(Pi.ID.self, from: stored) == id)
	}

	@Test func theDefaultPiIsTheOneNamedDefault() {
		#expect(Pi.ID.defaultPi == .local(name: "default"))
		#expect(Pi.ID.local(name: "dev").name == "dev")
	}

	@Test func aNameIsP4s() {
		for name in ["default", "dev", "a-1_b", "0", String(repeating: "a", count: 32)] {
			#expect(Pi.isPiName(name), "\(name)")
		}
		for name in ["", "_x", "-x", "Dev", "dév", "x y", "x/y", "x; rm -rf ~", String(repeating: "a", count: 33)] {
			#expect(!Pi.isPiName(name), "\(name)")
		}
	}

	@Test func whereNoSourceSaysAPiIsReachedInThePisFolderOfTheHomeFolder() {
		let home = URL(filePath: "/Users/x", directoryHint: .isDirectory)
		#expect(
			Pi.ID.local(name: "dev").presumedRoute(home: home)
				== .socket(dataDirectory: URL(filePath: "/Users/x/Library/Application Support/Pi/Pis/dev/")))
	}

	@Test func theCommandThatStartsItIsP4ByName() {
		#expect(Pi.ID.defaultPi.command == "p4")
		#expect(Pi.ID.local(name: "dev").command == "p4 --pi dev")
		#expect(Pi.ID.local(name: "a-1_b").command == "p4 --pi a-1_b")
		// A name p4 does not take (a restored value) makes no command.
		for name in ["_x", "-x", "x; rm -rf ~", String(repeating: "a", count: 33), ""] {
			#expect(Pi.ID.local(name: name).command == nil, "\(name)")
		}
	}
}
