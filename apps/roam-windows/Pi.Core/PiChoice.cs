// The Pi the app shows, named on its command line as pi-roam names it (`apps/roam/src/bin.ts`): `--pi <name>` (the Pi of
// that name, `%LOCALAPPDATA%\Pi\pis\<name>`; Pi Roam's `isPiName`), `--dir <path>` (the Pi kept in that one directory),
// or neither: the default Pi (`%LOCALAPPDATA%\Pi\pis\default`). The macOS app chooses a Pi by its data directory too
// (PiChoice.swift: the default Pi, or a directory); there it is the launch argument `-PiDataDirectory`, a user default.
//
// The last one given wins, as in pi-roam. Where pi-roam refuses a command line, so does the app, saying why in a
// sentence of its own (PiWindow shows it): `--pi` and `--dir` together, a name pi-roam refuses, an option with no value
// or an empty one. Other arguments are left alone, unlike pi-roam: Windows starts the app with its own (`--updated`,
// Updater.cs). System.CommandLine parses (`--pi dev`, `--pi=dev`); no `@file` is read as a response file.
//
// A path's environment variables are expanded (`%LOCALAPPDATA%\Pi\pis\dev` from PowerShell, which leaves them as
// written), as the macOS app expands a `~`; a relative one is taken from the working directory, as pi-roam takes it.
//
// The packaged app (MSIX) gets no command line from Start or the taskbar; its variant's app execution alias
// (Package/variants.conf, AppVariant) starts it with one: `pi-roam-dev-app --pi dev`, `pi-roam-app --pi dev`. Restart
// to Update starts it again with the same choice (Arguments).
//
// TODO: decide whether a choice outlives one launch (the macOS app's `defaults write … PiDataDirectory`: a stored
// setting).
using System.CommandLine;
using System.CommandLine.Parsing;
using System.Text.RegularExpressions;

namespace Pi.Core;

/// <summary>The Pi the app shows: the default Pi, a named Pi, a Pi in a directory, or a command line refused.</summary>
public abstract partial record PiChoice
{
	/// <summary>The default Pi: no <c>--pi</c> or <c>--dir</c>.</summary>
	public sealed record DefaultPi : PiChoice;

	/// <summary>The Pi named <paramref name="Name"/>: <c>--pi &lt;name&gt;</c>.</summary>
	public sealed record Named(string Name) : PiChoice;

	/// <summary>The Pi kept in the directory <paramref name="Path"/>, a full path: <c>--dir &lt;path&gt;</c>.</summary>
	public sealed record InDirectory(string Path) : PiChoice;

	/// <summary>A command line pi-roam would refuse, and why, as a sentence a person reads.</summary>
	public sealed record Refused(string Reason) : PiChoice;

	/// <summary>How to name a Pi on the command line of the app, <paramref name="variant"/>, after a refusal.</summary>
	public static string Usage(AppVariant variant) => $"Start {variant.DisplayName} with --pi <name> or --dir <path>.";

	/// <summary>
	/// The Pi the command line <paramref name="arguments"/> (the program first, as <c>Environment.GetCommandLineArgs</c>
	/// gives it) chooses, relative paths taken from <paramref name="workingDirectory"/>.
	/// </summary>
	public static PiChoice Of(IReadOnlyList<string> arguments, string workingDirectory)
	{
		var pi = Repeatable("--pi");
		var dir = Repeatable("--dir");
		pi.Validators.Add(result => Check(result, name => IsPiName(name) ? null : $"No Pi can be named {name}."));
		dir.Validators.Add(result => Check(result, _ => null));
		var command = new Command("Pi") { Options = { pi, dir }, TreatUnmatchedTokensAsErrors = false };
		command.Validators.Add(result =>
		{
			if (result.GetResult(pi) is not null && result.GetResult(dir) is not null)
				result.AddError("--pi and --dir can't be given together.");
		});
		var parsed = command.Parse([.. arguments.Skip(1)], new ParserConfiguration { ResponseFileTokenReplacer = null });
		// Every error is a validator's own: the arity takes any count, unknown tokens and response files are off.
		if (parsed.Errors.Count > 0) return new Refused(parsed.Errors[0].Message);
		if (parsed.GetValue(pi) is [.., var name]) return new Named(name);
		if (parsed.GetValue(dir) is not [.., var directory]) return new DefaultPi();
		return new InDirectory(
			System.IO.Path.GetFullPath(Environment.ExpandEnvironmentVariables(directory), workingDirectory));
	}

	/// <summary>
	/// The option <paramref name="name"/>, at most one value after each time it is given (pi-roam: the last one wins).
	/// Any count is taken, so a missing value is <see cref="Check"/>'s to say, in its words.
	/// </summary>
	static Option<string[]> Repeatable(string name) =>
		new(name) { Arity = ArgumentArity.ZeroOrMore, AllowMultipleArgumentsPerToken = false };

	/// <summary>
	/// Refuses the option <paramref name="result"/> when a time it is given has no value or an empty one, else when
	/// <paramref name="refusal"/> names a reason for its last value.
	/// </summary>
	static void Check(OptionResult result, Func<string, string?> refusal)
	{
		if (result.Tokens.Count < result.IdentifierTokenCount || result.Tokens.Any(token => token.Value.Length == 0))
			result.AddError($"{result.Option.Name} needs a value.");
		else if (result.Tokens is [.., { Value: var last }] && refusal(last) is { } reason) result.AddError(reason);
	}

	/// <summary>Whether <paramref name="name"/> can name a Pi, as Pi Roam's <c>isPiName</c>.</summary>
	static bool IsPiName(string name) => PiName().IsMatch(name);

	[GeneratedRegex(@"^[a-z0-9][a-z0-9_-]{0,31}\z")]
	private static partial Regex PiName();

	/// <summary>
	/// The data directory of the chosen Pi, the Pis' folder <paramref name="pis"/> (<c>%LOCALAPPDATA%\Pi\pis</c>)
	/// holding the named ones; none for the default Pi or a refused command line.
	/// </summary>
	public string? DataDirectory(string pis) => this switch
	{
		Named named => System.IO.Path.Combine(pis, named.Name),
		InDirectory directory => directory.Path,
		_ => null,
	};

	/// <summary>
	/// The command line's arguments that choose this Pi again, as one string Windows splits as
	/// <c>CommandLineToArgvW</c> does (Restart to Update's restart); empty for the default Pi.
	/// </summary>
	public string Arguments() => this switch
	{
		Named named => "--pi " + named.Name,
		InDirectory directory => "--dir " + Quoted(directory.Path),
		_ => "",
	};

	/// <summary>
	/// <paramref name="path"/> in double quotes, its trailing backslashes doubled, so the closing quote stays one
	/// (<c>"C:\\"</c> for <c>C:\</c>): a Windows path holds no double quote.
	/// </summary>
	static string Quoted(string path)
	{
		int trailing = path.Length - path.TrimEnd('\\').Length;
		return "\"" + path + new string('\\', trailing) + "\"";
	}
}
