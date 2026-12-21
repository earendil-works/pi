// The app's variant (README, "Variants"): dev, which every local build is, or public, the stable channel's release.
// Both are defined once, in Package/variants.conf, which this assembly embeds (Pi.Core.csproj) and reads as pack.ps1
// reads it. One build serves both: the running app knows its own by its package's Name (Pi/AppPackage.cs), and every
// other package, the test packages and an unpackaged development build is dev, as every local build is. The app names
// itself by its variant's display name wherever it says its own name (the window's title, its dialogs; "Pi Roam Dev"
// in the dev app) and shows its variant's window icon.
namespace Pi.Core;

/// <summary>
/// A variant of the app: its package's <paramref name="Name"/>, its <paramref name="DisplayName"/>, its app execution
/// <paramref name="Alias"/> (without <c>.exe</c>) and its window <paramref name="Icon"/> (a file of the app's
/// <c>Assets</c>), as variants.conf defines them.
/// </summary>
public sealed record AppVariant(string Name, string DisplayName, string Alias, string Icon)
{
	/// <summary>The dev variant: Pi Roam Dev.</summary>
	public static AppVariant Dev { get; }

	/// <summary>The public variant: Pi Roam.</summary>
	public static AppVariant Public { get; }

	/// <summary>Both variants, dev first.</summary>
	public static IReadOnlyList<AppVariant> All => [Dev, Public];

	static AppVariant()
	{
		using var stream = typeof(AppVariant).Assembly.GetManifestResourceStream("variants.conf")!;
		using var reader = new StreamReader(stream);
		var lines = reader.ReadToEnd().Split('\n').Select(line => line.TrimEnd('\r')).ToList();
		Dev = Read(lines, "dev");
		Public = Read(lines, "public");
	}

	/// <summary>
	/// The variant of the app running from the package named <paramref name="packageName"/>: public for the public
	/// variant's Name, else dev; dev too when the app runs unpackaged (<c>null</c>).
	/// </summary>
	public static AppVariant Running(string? packageName) => packageName == Public.Name ? Public : Dev;

	/// <summary>The variant <paramref name="variant"/> as the conf's <paramref name="lines"/> define it.</summary>
	static AppVariant Read(List<string> lines, string variant) => new(
		Value(lines, "NAME", variant),
		Value(lines, "DISPLAY_NAME", variant),
		Value(lines, "ALIAS", variant),
		Value(lines, "ICON", variant));

	/// <summary>
	/// The value of <c>PI_&lt;key&gt;_&lt;variant&gt; = value</c> among <paramref name="lines"/>: a build without it
	/// fails at the app's start, and the tests catch it first.
	/// </summary>
	static string Value(List<string> lines, string key, string variant)
	{
		string prefix = $"PI_{key}_{variant} = ";
		return lines.Single(line => line.StartsWith(prefix, StringComparison.Ordinal))[prefix.Length..];
	}
}
