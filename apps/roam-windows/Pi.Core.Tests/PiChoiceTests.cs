// The Pi the app shows (PiChoice.cs): pi-roam's `--pi <name>` and `--dir <path>` (also with `=`), the last one given,
// pi-roam's refusals (both together, a name pi-roam refuses, no value or an empty one), other arguments left alone, no
// response file; paths full, their environment variables expanded; the data directory each names; and the arguments
// Restart to Update names the same Pi with again.
using System.Runtime.InteropServices;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PiChoiceTests
{
	const string Here = @"C:\Work";

	static PiChoice Of(params string[] arguments) => PiChoice.Of(["Pi.exe", .. arguments], Here);

	[TestMethod]
	public void PiRoamsOptionsNameAPiAsPiRoamTakesThem()
	{
		Assert.AreEqual(new PiChoice.Named("dev"), Of("--pi", "dev"));
		Assert.AreEqual(new PiChoice.Named("dev"), Of("--pi=dev"));
		Assert.AreEqual(new PiChoice.InDirectory(@"C:\Pis\dev"), Of("--dir", @"C:\Pis\dev"));
		Assert.AreEqual(new PiChoice.InDirectory(@"C:\Pis\dev"), Of(@"--dir=C:\Pis\dev"));
		Assert.AreEqual(new PiChoice.InDirectory(@"C:\Work\pi"), Of("--dir", "pi"), "relative to the working directory");
		Assert.AreEqual(new PiChoice.Named("two"), Of("--pi", "one", "--pi", "two"), "the last one given");
		Assert.AreEqual(new PiChoice.Named("dev"), Of("--pi", "Bad", "--pi", "dev"), "only the last one is checked");
		Assert.AreEqual(new PiChoice.DefaultPi(), Of());
	}

	[TestMethod]
	public void OtherArgumentsAreLeftAlone()
	{
		Assert.AreEqual(new PiChoice.Named("dev"), Of("--updated", "--pi", "dev"), "Windows' own");
		Assert.AreEqual(new PiChoice.DefaultPi(), Of("--PI", "dev"), "pi-roam's options are in lower case");
		Assert.AreEqual(new PiChoice.DefaultPi(), Of("-PiDataDirectory", @"C:\Pis\dev"), "the macOS app's spelling");
		Assert.AreEqual(new PiChoice.DefaultPi(), Of("@C:\args.rsp"), "no response file");
		Assert.AreEqual(new PiChoice.Named("dev"), Of("--pi", "dev", "extra"), "one value after each");
	}

	[TestMethod]
	public void WhatPiRoamRefusesIsRefused()
	{
		var together = new PiChoice.Refused("--pi and --dir can't be given together.");
		Assert.AreEqual(together, Of("--pi", "dev", "--dir", @"C:\Pis\dev"));
		Assert.AreEqual(together, Of("--dir", @"C:\Pis\dev", "--pi", "dev"));
		Assert.AreEqual(new PiChoice.Refused("No Pi can be named Dev."), Of("--pi", "Dev"), "upper case");
		Assert.IsInstanceOfType<PiChoice.Refused>(Of("--pi", "-dev"), "a name starting with -");
		Assert.IsInstanceOfType<PiChoice.Refused>(Of("--pi", new string('a', 33)), "longer than 32");
		Assert.IsInstanceOfType<PiChoice.Refused>(Of("--pi", "dev\n"), "a line break after it");
		var noName = new PiChoice.Refused("--pi needs a value.");
		var noPath = new PiChoice.Refused("--dir needs a value.");
		Assert.AreEqual(noName, Of("--pi"), "no value");
		Assert.IsInstanceOfType<PiChoice.Refused>(Of("--pi", "--dir", "x"), "another option where its value goes");
		Assert.AreEqual(noName, Of("--pi", "--pi", "dev"), "no value the first time");
		Assert.AreEqual(noPath, Of("--dir", ""), "an empty value");
		Assert.AreEqual(noPath, Of("--dir="), "an empty value after =");
	}

	[TestMethod]
	public void APathsEnvironmentVariablesAreExpanded()
	{
		Environment.SetEnvironmentVariable("PI_CHOICE_TEST", @"C:\Pis");
		Assert.AreEqual(new PiChoice.InDirectory(@"C:\Pis\dev"), Of("--dir", @"%PI_CHOICE_TEST%\dev"));
	}

	[TestMethod]
	public void EachChoiceHasItsDataDirectory()
	{
		const string pis = @"C:\Users\anna\AppData\Local\Pi\pis";
		Assert.AreEqual(@$"{pis}\dev", Of("--pi", "dev").DataDirectory(pis));
		Assert.AreEqual(@"C:\Pis\dev", Of("--dir", @"C:\Pis\dev").DataDirectory(pis));
		Assert.IsNull(Of().DataDirectory(pis), "the default Pi");
	}

	[TestMethod]
	public void ItsArgumentsChooseTheSamePiAgain()
	{
		foreach (var choice in new[] { Of("--pi", "dev"), Of("--dir", @"C:\My Pis\dev"), Of("--dir", @"C:\"), Of() })
		{
			var again = PiChoice.Of(["Pi.exe", "--updated", .. Split(choice.Arguments())], @"D:\Elsewhere");
			Assert.AreEqual(choice, again, choice.Arguments());
		}
	}

	/// <summary><paramref name="line"/> split into arguments by Windows (<c>CommandLineToArgvW</c>).</summary>
	static string[] Split(string line)
	{
		// The program first: its name is read by other rules than the arguments after it.
		nint argv = CommandLineToArgvW("Pi.exe " + line, out int count);
		try
		{
			return [
				.. Enumerable.Range(1, count - 1)
					.Select(at => Marshal.PtrToStringUni(Marshal.ReadIntPtr(argv, at * nint.Size))!),
			];
		}
		finally
		{
			LocalFree(argv);
		}
	}

	[DllImport("shell32.dll", CharSet = CharSet.Unicode)]
	static extern nint CommandLineToArgvW(string line, out int count);

	[DllImport("kernel32.dll")]
	static extern nint LocalFree(nint memory);
}
