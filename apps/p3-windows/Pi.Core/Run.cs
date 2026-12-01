// The app's rule for work it starts and nobody awaits (a web view's start, a sign-in): a failure ends the app, through
// WinUI's unhandled exception (logged by the app: `Pi/App.xaml.cs`), rather than leaving a covered window that says
// nothing.
namespace Pi.Core;

/// <summary>Work the app starts and nobody awaits.</summary>
public static class Run
{
	/// <summary>Runs <paramref name="task"/> to its end; a failure ends the app.</summary>
	public static async void Unawaited(Task task) => await task;
}
