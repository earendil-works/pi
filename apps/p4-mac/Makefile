# Builds the Debug Pi.app and runs it in the foreground against a p4 from this checkout. See README.md.
#
#   make run          start the default Pi in the background unless it runs, then the app (Ctrl-C quits the app)
#   make run DIR=...  the same for a Pi in that directory (p4 --dir, the app's -PiDataDirectory)
#   make start        only start the Pi;  make stop: stop it;  make status: whether it runs
#
# The Pi outlives the app: the app only connects to it, so quitting the app leaves it running (make stop ends it).

CHECKOUT ?= $(abspath ../p4)
REPO_ROOT := $(abspath $(CHECKOUT)/../..)
# P4_NODE as the UI tests take it, else Homebrew's node@26 when installed, else the PATH's.
NODE ?= $(or $(P4_NODE),$(wildcard /opt/homebrew/opt/node@26/bin/node),node)
DIR ?=

APP_BIN := build/dd/Build/Products/Debug/Pi.app/Contents/MacOS/Pi
P4 = cd "$(CHECKOUT)" && $(NODE) --conditions=source --disable-warning=ExperimentalWarning src/bin.ts
PI_ARGS = $(if $(DIR),--dir "$(abspath $(DIR))")
APP_ARGS = $(if $(DIR),-PiDataDirectory "$(abspath $(DIR))")

.PHONY: build run start stop status checkout-ready clean

# xcodebuild needs Xcode: when xcode-select names the Command Line Tools, use /Applications/Xcode.app.
ifeq ($(DEVELOPER_DIR),)
ifneq ($(findstring CommandLineTools,$(shell xcode-select -p 2>/dev/null)),)
export DEVELOPER_DIR := $(wildcard /Applications/Xcode.app/Contents/Developer)
endif
endif

build:
	xcodebuild -scheme Pi -destination 'platform=macOS,arch=arm64' -derivedDataPath build/dd -quiet build

# p4 needs Node 26.3.1 or newer and the checkout's dependencies; without them the Pi would never answer.
checkout-ready:
	@$(NODE) -e 'const [a,b,c]=process.versions.node.split(".").map(Number);process.exit(a>26||(a===26&&(b>3||(b===3&&c>=1)))?0:1)' \
		|| { echo "p4 needs Node 26.3.1 or newer ($(NODE) is $$($(NODE) --version)); pass NODE=<path>"; exit 1; }
	@test -d "$(REPO_ROOT)/node_modules" || { echo "Run in $(REPO_ROOT): npm ci --ignore-scripts"; exit 1; }

start: checkout-ready
	$(P4) start $(PI_ARGS)

stop:
	$(P4) stop $(PI_ARGS)

status:
	$(P4) status $(PI_ARGS)

run: build start
	$(APP_BIN) $(APP_ARGS)

clean:
	rm -rf build
