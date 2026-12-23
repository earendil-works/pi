# The app's everyday commands. All of it is Simulator only.
#
#   make build                      a Debug build for the simulator
#   make test                       the UI tests on an iPhone 18 Pro's simulator, against a stand-in Pi they serve themselves
#   make test DEVICE="iPhone Air"   the same on another device

DEVICE ?= iPhone 18 Pro

.PHONY: build test

build:
	xcodebuild -project Pi.xcodeproj -scheme Pi -destination 'generic/platform=iOS Simulator' \
		-derivedDataPath build/dd -quiet build

test:
	xcodebuild -project Pi.xcodeproj -scheme Pi -destination 'platform=iOS Simulator,name=$(DEVICE)' \
		-derivedDataPath build/dd test
