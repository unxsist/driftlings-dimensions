using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.Levels;

namespace Driftlings.Create;

/**
 * A level problem in the player's language (create/problems.ts): validate()'s message filled from
 * its params with the language's words (English: the rules' own PROBLEM_TEXT). The server's word
 * check has words of its own; anything else unknown keeps the English it came with.
 */
public static class Problems
{
	static string _for = "";
	static Dictionary<string, string> _words = [];

	static IReadOnlyDictionary<string, string> Words
	{
		get
		{
			if (_for == Ui.Words.Locale && _words.Count > 0) return _words;
			_for = Ui.Words.Locale;
			_words = new Dictionary<string, string>(Validator.PROBLEM_TEXT);
			foreach (var (k, v) in Ui.Words.ProblemTexts) _words[k] = v;
			return _words;
		}
	}

	public static string Text(string code, string? msg, JsObject? prms, string english)
	{
		if (code == "words") return Ui.Words.T("create.kinder");
		if (msg == null || !Validator.PROBLEM_TEXT.ContainsKey(msg)) return english;
		return Validator.ProblemWords(Words, msg, prms);
	}

	public static string Text(Problem p) => Text(p.Code, p.Msg, p.Params, p.Text);
}
