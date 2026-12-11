//! Where pi-env keeps its files on each platform (docs/paths.md, the one statement of the layout of every Pi tool):
//! its data (enrollment, credentials, the installed binary), its state (`agent.log`, `status.json`) and the Tools
//! folder a deployment over SSH puts the binary in. The function is pure, of the platform, the home and the
//! environment, so the tests check every platform's case of the shared fixture on any host.
//!
//! On Linux and Android pi-env reads no `XDG_*` variable: its files are found by every command from every shell,
//! service manager and `ssh` command, whose variables differ, so they are where the defaults put them. A variable that
//! would put them elsewhere is named in a warning (`ignored_variables`).

/// The systems whose conventions differ: macOS (Apple's folders), Windows (`%LOCALAPPDATA%`), and every other POSIX
/// system (the XDG base directories), Linux and Android among them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Platform {
    MacOs,
    Windows,
    Posix,
}

impl Platform {
    /// The system this binary runs on.
    pub fn current() -> Platform {
        if cfg!(target_os = "macos") {
            Platform::MacOs
        } else if cfg!(windows) {
            Platform::Windows
        } else {
            Platform::Posix
        }
    }
}

/// pi-env's folders, in the platform's own spelling.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Dirs {
    /// The enrollment, the credentials, the port forwards and the installed binary.
    pub data: String,
    /// The agent's log and the status it reports.
    pub state: String,
    /// The pi-env binaries a deployment over SSH puts on this machine.
    pub tools: String,
}

/// pi-env's folders on `platform` for the user whose home is `home`; `var` reads the environment. Only Windows reads a
/// variable (`LOCALAPPDATA`, when it is an absolute path): it is the user's own, the same in every process.
pub fn dirs(platform: Platform, home: &str, var: &dyn Fn(&str) -> Option<String>) -> Dirs {
    let home = trim(platform, home);
    let (data, logs, env, tools) = match platform {
        Platform::MacOs => (
            format!("{home}/Library/Application Support/Pi"),
            format!("{home}/Library/Logs/Pi"),
            "Env",
            "Tools",
        ),
        Platform::Windows => {
            let local = base(platform, var("LOCALAPPDATA"), || {
                format!("{home}\\AppData\\Local")
            });
            (
                format!("{local}\\Pi"),
                format!("{local}\\Pi\\Logs"),
                "Env",
                "Tools",
            )
        }
        Platform::Posix => {
            let [(_, data), (_, state)] = defaults(home);
            (format!("{data}/pi"), format!("{state}/pi"), "env", "tools")
        }
    };
    let separator = separator(platform);
    Dirs {
        data: format!("{data}{separator}{env}"),
        state: format!("{logs}{separator}{env}"),
        tools: format!("{data}{separator}{tools}"),
    }
}

/// pi-env's folders on this machine, for this user.
pub fn this_machine() -> Dirs {
    dirs(Platform::current(), &crate::sys::home(), &|name| {
        std::env::var(name).ok()
    })
}

/// Warnings for this machine's `XDG_*` variables pi-env does not follow (`ignored_variables`).
pub fn this_machine_warnings() -> Vec<String> {
    ignored_variables(Platform::current(), &crate::sys::home(), &|name| {
        std::env::var(name).ok()
    })
}

/// A warning for each `XDG_*` variable on `platform` that would move a folder of pi-env's away from where it is (an
/// absolute path other than its default): on POSIX systems but macOS, where the XDG base directories apply to every
/// other Pi tool. pi-env reads none, so a variable set in one shell but not another never splits its files.
pub fn ignored_variables(
    platform: Platform,
    home: &str,
    var: &dyn Fn(&str) -> Option<String>,
) -> Vec<String> {
    if platform != Platform::Posix {
        return Vec::new();
    }
    defaults(trim(platform, home))
        .into_iter()
        .filter_map(|(name, default)| {
            let value = base(platform, var(name), || default.clone());
            (value != default).then(|| {
                format!(
                    "{name} is {value}, but pi-env keeps its files below {default} whatever it says, so that every shell and service finds them"
                )
            })
        })
        .collect()
}

/// The XDG base directories of pi-env's data and state on POSIX systems but macOS, as their variables' defaults:
/// `~/.local/share` (`XDG_DATA_HOME`) and `~/.local/state` (`XDG_STATE_HOME`).
fn defaults(home: &str) -> [(&'static str, String); 2] {
    [
        ("XDG_DATA_HOME", format!("{home}/.local/share")),
        ("XDG_STATE_HOME", format!("{home}/.local/state")),
    ]
}

/// The variable's value when it is an absolute path (a trust boundary: the environment), without trailing
/// separators; else the default.
fn base(platform: Platform, value: Option<String>, default: impl FnOnce() -> String) -> String {
    match value {
        Some(value) if absolute(platform, &value) => trim(platform, &value).to_string(),
        _ => default(),
    }
}

/// Whether `path` is absolute, as Node's `path.posix.isAbsolute` and `path.win32.isAbsolute` decide (p4 uses them):
/// on Windows a leading separator or a drive letter, a colon and a separator.
fn absolute(platform: Platform, path: &str) -> bool {
    let bytes = path.as_bytes();
    match platform {
        Platform::Windows => {
            let separator = |byte: Option<&u8>| matches!(byte, Some(b'/' | b'\\'));
            separator(bytes.first())
                || (bytes.first().is_some_and(u8::is_ascii_alphabetic)
                    && bytes.get(1) == Some(&b':')
                    && separator(bytes.get(2)))
        }
        _ => bytes.first() == Some(&b'/'),
    }
}

/// `path` without trailing separators, so a joined name never follows two.
fn trim(platform: Platform, path: &str) -> &str {
    match platform {
        Platform::Windows => path.trim_end_matches(['/', '\\']),
        _ => path.trim_end_matches('/'),
    }
}

/// The separator `platform` joins path names with.
fn separator(platform: Platform) -> char {
    match platform {
        Platform::Windows => '\\',
        _ => '/',
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// The layout's shared fixture, which p4's and pi-env's TypeScript tests check too.
    const FIXTURE: &str = include_str!("../../docs/platform-paths.json");

    #[test]
    fn computes_every_case_of_the_shared_fixture() {
        let fixture: Value = serde_json::from_str(FIXTURE).unwrap();
        let cases = fixture["cases"].as_array().unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let platform = match case["platform"].as_str().unwrap() {
                "darwin" => Platform::MacOs,
                "win32" => Platform::Windows,
                _ => Platform::Posix,
            };
            let env = case["env"].as_object().unwrap();
            let var = |key: &str| env.get(key).and_then(Value::as_str).map(str::to_string);
            let expect = &case["expect"];
            let text = |value: &Value| value.as_str().unwrap().to_string();
            let expected = Dirs {
                data: text(&expect["env"]["data"]),
                state: text(&expect["env"]["state"]),
                tools: text(&expect["tools"]),
            };
            let home = case["home"].as_str().unwrap();
            assert_eq!(
                dirs(platform, home, &var),
                expected,
                "{}",
                text(&case["name"])
            );
        }
    }

    #[test]
    fn ignores_trailing_separators() {
        let windows = |key: &str| (key == "LOCALAPPDATA").then(|| "D:\\Local\\".to_string());
        let none = |_: &str| None;
        for (name, folder, expected) in [
            (
                "Windows: LOCALAPPDATA",
                dirs(Platform::Windows, "C:\\Users\\ada", &windows).data,
                "D:\\Local\\Pi\\Env",
            ),
            (
                "Linux: the home",
                dirs(Platform::Posix, "/home/ada/", &none).state,
                "/home/ada/.local/state/pi/env",
            ),
        ] {
            assert_eq!(folder, expected, "{name}");
        }
    }

    #[test]
    fn warns_of_each_xdg_variable_that_would_move_a_folder() {
        let env = |pairs: &'static [(&'static str, &'static str)]| {
            move |key: &str| {
                pairs
                    .iter()
                    .find(|(name, _)| *name == key)
                    .map(|(_, value)| value.to_string())
            }
        };
        let moved = env(&[
            ("XDG_DATA_HOME", "/srv/share/"),
            ("XDG_STATE_HOME", "/srv/state"),
        ]);
        let named: Vec<String> = ignored_variables(Platform::Posix, "/home/ada", &moved);
        assert_eq!(named.len(), 2, "{named:?}");
        assert!(named[0].starts_with(
            "XDG_DATA_HOME is /srv/share, but pi-env keeps its files below /home/ada/.local/share"
        ));
        assert!(named[1].starts_with("XDG_STATE_HOME is /srv/state, "));
        for (name, platform, var) in [
            (
                "the defaults themselves",
                Platform::Posix,
                env(&[
                    ("XDG_DATA_HOME", "/home/ada/.local/share/"),
                    ("XDG_STATE_HOME", "/home/ada/.local/state"),
                ]),
            ),
            (
                "relative and empty values, which the spec ignores",
                Platform::Posix,
                env(&[("XDG_DATA_HOME", "share"), ("XDG_STATE_HOME", "")]),
            ),
            ("macOS, which reads no variable", Platform::MacOs, moved),
        ] {
            assert!(
                ignored_variables(platform, "/home/ada", &var).is_empty(),
                "{name}"
            );
        }
    }
}
