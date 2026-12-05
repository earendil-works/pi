// The crash log's line (CrashLine.cs): an error's type, HRESULT and where it was thrown, never its message (which may
// quote an owner link or a sign-in); the app's own reasons (AppEndException) in their words; an error never thrown says
// so.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class CrashLineTests
{
	static readonly DateTimeOffset At = new(2026, 12, 2, 18, 0, 0, TimeSpan.Zero);

	[TestMethod]
	public void AnErrorsMessageNeverReachesTheLine()
	{
		// Opus, review round 6: nothing pinned it; the message is where an address the app loaded shows up.
		InvalidOperationException error;
		try
		{
			throw new InvalidOperationException("failed to load https://pi.example/_p4/sign-in/owner/#zq7tokenzq7");
		}
		catch (InvalidOperationException thrown)
		{
			error = thrown;
		}
		string line = CrashLine.Of(error, At);
		// A marker of the link's own: the frame's file path may hold any common word (Astra, the fixes' review).
		Assert.IsFalse(line.Contains("zq7"), line);
		StringAssert.StartsWith(
			line, "2026-12-02T18:00:00.0000000+00:00 System.InvalidOperationException 0x80131509 at ");
		StringAssert.Contains(line, nameof(AnErrorsMessageNeverReachesTheLine));
	}

	[TestMethod]
	public void TheAppsOwnReasonIsInItsWords()
	{
		string line = CrashLine.Of(new AppEndException("the page's process ended again before a page was shown"), At);
		StringAssert.EndsWith(
			line, "Pi.Core.AppEndException 0x80131500 the page's process ended again before a page was shown");
	}

	[TestMethod]
	public void AnErrorNeverThrownHasNoStack()
	{
		var line = CrashLine.Of(new TimeoutException("https://pi.example/_p4/sign-in/owner/#secret"), At);
		StringAssert.EndsWith(line, "System.TimeoutException 0x80131505 no stack");
	}
}
