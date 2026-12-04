// Why the app ends on a rule of its own (a budget spent: the page's process or a web view done again before a page was
// shown), as an error the crash log can say in words: its message is the app's own and never carries an address or an
// owner link, unlike an error WebView2 or .NET made.
namespace Pi.Core;

/// <summary>The app ends on a rule of its own, for the reason <paramref name="message"/> says.</summary>
public sealed class AppEndException(string message) : Exception(message);
