# Builds the Debug Pi Roam Dev.app (the dev variant) and runs it in the foreground against a Pi Roam server from this
# checkout. See README.md.
#
#   make run          start the default Pi in the background unless it runs, then the app (Ctrl-C quits the app)
#   make run PI=...   the same for the Pi of that name; the app lists it, pick it in the window's switcher
#   make start        only start the Pi;  make stop: stop it;  make status: whether it runs
#
# The Pi outlives the app: the app only connects to it, so quitting the app leaves it running (make stop ends it). The
# Pis are the dev app's, each in its own directory where the app finds it (pi-roam --dir
# "~/Library/Application Support/Pi Dev/pis/<name>", README's "Variants"), apart from the Pis of pi-roam in Terminal.

CHECKOUT ?= $(abspath ../roam)
REPO_ROOT := $(abspath $(CHECKOUT)/../..)
# PI_ROAM_NODE as the UI tests take it, else Homebrew's node@26 when installed, else the PATH's.
NODE ?= $(or $(PI_ROAM_NODE),$(wildcard /opt/homebrew/opt/node@26/bin/node),node)
PI ?=

APP_BIN := build/dd/Build/Products/Debug/Pi Roam Dev.app/Contents/MacOS/Pi Roam Dev
PI_ROAM = cd "$(CHECKOUT)" && $(NODE) --conditions=source --disable-warning=ExperimentalWarning src/bin.ts
# The dev app's folder in Application Support (Config/App.xcconfig's PI_APP_FOLDER_dev).
APP_FOLDER := $(shell sed -n 's/^PI_APP_FOLDER_dev = //p' Config/App.xcconfig)
PI_ARGS = --dir "$(HOME)/Library/Application Support/$(APP_FOLDER)/pis/$(or $(PI),default)"

.PHONY: build run start stop status checkout-ready clean

# xcodebuild needs Xcode: when xcode-select names the Command Line Tools, use /Applications/Xcode.app.
ifeq ($(DEVELOPER_DIR),)
ifneq ($(findstring CommandLineTools,$(shell xcode-select -p 2>/dev/null)),)
export DEVELOPER_DIR := $(wildcard /Applications/Xcode.app/Contents/Developer)
endif
endif

build:
	xcodebuild -scheme Pi -destination 'platform=macOS,arch=arm64' -derivedDataPath build/dd -quiet build

# Pi Roam needs Node 26.15.1 or newer and the checkout's dependencies; without them the Pi would never answer.
checkout-ready:
	@$(NODE) -e 'const [a,b,c]=process.versions.node.split(".").map(Number);process.exit(a>26||(a===26&&(b>15||(b===15&&c>=1)))?0:1)' \
		|| { echo "Pi Roam needs Node 26.15.1 or newer ($(NODE) is $$($(NODE) --version)); pass NODE=<path>"; exit 1; }
	@test -d "$(REPO_ROOT)/node_modules" || { echo "Run in $(REPO_ROOT): npm ci --ignore-scripts"; exit 1; }

start: checkout-ready
	$(PI_ROAM) start $(PI_ARGS)

stop:
	$(PI_ROAM) stop $(PI_ARGS)

status:
	$(PI_ROAM) status $(PI_ARGS)

run: build start
	"$(APP_BIN)"

clean:
	rm -rf build
