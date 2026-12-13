// The Pi the app shows (PiChoice.cs): the data directory after `-PiDataDirectory` on the command line, its environment
// variables expanded, the last one given twice, the argument's name in any case; the default Pi without it, or with no
// path after it.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PiChoiceTests
{
	[TestMethod]
	public void TheCommandLineChoosesTheDataDirectoryAfterItsArgument()
	{
		Assert.AreEqual(@"C:\Pis\dev", PiChoice.DataDirectory([@"C:\Apps\Pi.exe", "-PiDataDirectory", @"C:\Pis\dev"]));
		Assert.AreEqual(
			@"C:\Pis\two",
			PiChoice.DataDirectory(["Pi.exe", "-PiDataDirectory", @"C:\Pis\one", "-pidatadirectory", @"C:\Pis\two"]),
			"the last one given, its name in any case");
	}

	[TestMethod]
	public void ThePathsEnvironmentVariablesAreExpanded()
	{
		string path = Environment.GetEnvironmentVariable("PATH") ?? "";
		Assert.AreEqual($"{path}\\x", PiChoice.DataDirectory(["Pi.exe", "-PiDataDirectory", @"%PATH%\x"]));
	}

	[TestMethod]
	public void WithoutAChoiceTheAppShowsTheDefaultPi()
	{
		Assert.IsNull(PiChoice.DataDirectory(["Pi.exe"]));
		Assert.IsNull(PiChoice.DataDirectory(["Pi.exe", "-PiDataDirectory"]), "no path after it");
		Assert.IsNull(PiChoice.DataDirectory(["Pi.exe", "-PiDataDirectory", ""]), "an empty path");
		Assert.IsNull(PiChoice.DataDirectory(["Pi.exe", "--pi", "dev"]), "another argument");
	}
}
