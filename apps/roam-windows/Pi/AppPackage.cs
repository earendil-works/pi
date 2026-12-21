// The MSIX package the app runs from (ERNDL-1387), or none: a development build runs unpackaged. From it come the
// app's variant (AppVariant in Pi.Core: Pi Roam for the public variant's package, else Pi Roam Dev; README,
// "Variants"), the app's data folder's name (the package's Name: `Earendil.PiRoamDev` or `Earendil.PiRoam`; the dev
// variant's unpackaged) and the updater (Updater.cs, only for a packaged app). The data folder is the real
// `%LocalAppData%\<name>`: the package's `win32App` runtime behaviour keeps the app's writes out of the package's
// private folder (ERNDL-1219, "What MSIX imposes"), so the data survives updates and an uninstall.
using System.Runtime.InteropServices;
using Pi.Core;
using Package = Windows.ApplicationModel.Package;

namespace Pi;

/// <summary>The package the app runs from, if any.</summary>
static partial class AppPackage
{
	/// <summary>The running package; null when the app runs unpackaged.</summary>
	public static Package? Current { get; } = Find();

	/// <summary>The app's variant, its package's (unpackaged, dev).</summary>
	public static AppVariant Variant { get; } = AppVariant.Running(Current?.Id.Name);

	/// <summary>
	/// The app's data folder, <c>%LocalAppData%\&lt;name&gt;</c>, the name the package's (or, unpackaged, the dev
	/// variant's).
	/// </summary>
	public static string DataFolder { get; } = Path.Combine(
		Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
		Current?.Id.Name ?? AppVariant.Dev.Name);

	/// <summary>
	/// The running package, asked of Windows first: <c>Package.Current</c> throws in a process without package
	/// identity (<c>GetCurrentPackageFullName</c> answers <c>APPMODEL_ERROR_NO_PACKAGE</c> there).
	/// </summary>
	static Package? Find()
	{
		uint length = 0;
		return GetCurrentPackageFullName(ref length, 0) == AppModelErrorNoPackage ? null : Package.Current;
	}

	const int AppModelErrorNoPackage = 15700;

	[LibraryImport("kernel32.dll")]
	private static partial int GetCurrentPackageFullName(ref uint length, nint name);
}
