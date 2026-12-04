// The window's recoveries (RecoveryBudget.cs): each is there once until a page is shown; the kinds count apart; a page
// shown gives every one back. How the window's models spend them across web views is PageModelTests'
// (`ASignInAgainSpentInOneWebViewStaysSpentInTheNext` and the tests around it).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class RecoveryBudgetTests
{
	[TestMethod]
	public void EachRecoveryIsThereOnceUntilAPageIsShown()
	{
		var budget = new RecoveryBudget();
		Recovery[] each =
		[
			new Recovery.LoadRefused(), new Recovery.PageProcessEnded(), new Recovery.PiGone(),
			new Recovery.BrowserEnded(),
		];
		foreach (var recovery in each) Assert.IsTrue(budget.Spend(recovery), $"{recovery} the first time");
		foreach (var recovery in each) Assert.IsFalse(budget.Spend(recovery), $"{recovery} again");
		budget.PageShown();
		foreach (var recovery in each) Assert.IsTrue(budget.Spend(recovery), $"{recovery} after a page was shown");
	}
}
