using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Driftlings.Levels;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/** One line of the checklist: how bad ("error", "warn", "info", "ok"), what to do, and where (tap to go there). */
public sealed record Check(string Level, string Text, Sel? Sel = null, string? Tool = null);

/**
 * Checklist (create/tools/checklist.ts): friendly sentences about the level (what stops it being
 * played, what's worth a look, how it plays left alone, whether your clear still holds). Tap one
 * to go to it.
 */
public sealed class ChecklistTool(Editor ed) : Tool(ed)
{
	public override string Id => "checklist";
	public override string Felt => "teal";
	public override Show Show => new(Pucks: true);

	public override string Help() => T("check.help");

	static readonly string[] RulesCodes = ["driftlings", "quota", "release", "par", "stars", "skill", "skill-count", "name", "perfect"];

	/** Everything worth knowing about the level now: validate(), the flow test, slopes, the clear. */
	public static List<Check> Checks(Editor ed)
	{
		var s = ed.Spec;
		var o = new List<Check>();
		foreach (var p in ed.Problems)
		{
			var (sel, tool) = Target(p);
			o.Add(new Check(p.Level, Problems.Text(p), sel, tool));
		}
		var edges = SP.Edges(s);
		for (var k = 0; k < edges.Count; k++)
			if (edges[k] is JsObject e && WorstSlope(s, e) > TooSteep) o.Add(new Check("warn", Ui.Words.T("check.steep", ("from", SP.From(e)), ("to", SP.To(e))), Sel.OfEdge(k), "shape"));
		var f = ed.FlowResult;
		if (f is { Ok: true })
			o.Add(new Check(f.Saved >= f.Quota ? "warn" : "info", Ui.Words.T(f.Saved >= f.Quota ? "check.tooEasy" : "check.leftAlone", ("n", f.Saved), ("total", f.Total), ("quota", f.Quota))));
		var clear = ed.Record.Clear;
		if (clear == null) o.Add(new Check("info", Ui.Words.T("check.noClear")));
		else if (ed.ClearValid()) o.Add(new Check("ok", Ui.Words.T("check.clearHolds", ("n", clear.Saved), ("total", clear.Total), ("score", Ui.Words.Num(clear.Score)))));
		else o.Add(new Check("warn", Ui.Words.T(f is { Ok: true, Clear.Passed: true } ? "check.changedStillWins" : "check.changed")));
		int Rank(string l) => l switch { "error" => 0, "warn" => 1, "info" => 2, _ => 3 };
		return [.. o.OrderBy(c => Rank(c.Level))];
	}

	static (Sel?, string?) Target(Problem p)
	{
		var t = p.Target;
		if (t == null)
		{
			if (p.Code.StartsWith("entrance") || p.Code.StartsWith("exit") || RulesCodes.Contains(p.Code)) return (null, "rules");
			return (null, null);
		}
		if (t.Node != null) return (Sel.OfNode(t.Node), "paths");
		if (t.Edge is { } e) return (Sel.OfEdge(e), p.Code.StartsWith("gate") || p.Code.Contains("power") || p.Code == "world-kind" ? "links" : "paths");
		if (t.Prop is { } pr) return (Sel.OfProp(pr), "dress");
		if (t.Beacon != null) return (Sel.OfBeacon(t.Beacon), "light");
		return (null, null);
	}

	/** Fly to and pick what a check is about. */
	public static void Go(Editor ed, Check c)
	{
		if (c.Tool != null && ed.ToolAllowed(c.Tool)) ed.SetTool(c.Tool);
		if (c.Sel == null) return;
		ed.Doc.Select(c.Sel);
		if (ed.WhereIs(c.Sel) is { } at) ed.FlyTo(at);
	}

	static readonly Dictionary<string, Color> Dots = new()
	{
		["error"] = new Color("#e0475f"), ["warn"] = new Color("#f0a020"), ["info"] = new Color("#58a8e0"), ["ok"] = new Color("#4e9a2c"),
	};

	public override void Panel(VBoxContainer box)
	{
		var list = Checks(Ed);
		int errors = list.Count(c => c.Level == "error"), warns = list.Count(c => c.Level == "warn");
		var head = errors > 0 ? T("check.toFix", ("n", errors)) : warns > 0 ? T("check.playable") : T("check.good");
		var sec = W.Section(head);
		foreach (var c in list)
		{
			var row = new Button { FocusMode = Control.FocusModeEnum.None, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, Disabled = c.Sel == null && c.Tool == null, MouseDefaultCursorShape = c.Sel != null || c.Tool != null ? Control.CursorShape.PointingHand : Control.CursorShape.Arrow };
			var strip = Ui.UiKit.Pill("cream", 40, 12, 6);
			foreach (var k in new[] { "normal", "hover", "pressed", "disabled" }) row.AddThemeStyleboxOverride(k, strip);
			var h = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
			h.SetAnchorsPreset(Control.LayoutPreset.FullRect);
			h.OffsetLeft = 12;
			h.OffsetRight = -10;
			h.AddThemeConstantOverride("separation", 10);
			var dot = new ColorRect { Color = Dots[c.Level], CustomMinimumSize = new Vector2(12, 12), SizeFlagsVertical = Control.SizeFlags.ShrinkCenter, MouseFilter = Control.MouseFilterEnum.Ignore };
			h.AddChild(dot);
			var words = Ui.UiKit.Rich(Ui.Words.Bb(c.Text), 14, Ui.UiKit.Ink2);
			words.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
			h.AddChild(words);
			row.AddChild(h);
			// (The row grows with its words.)
			words.Resized += () => row.CustomMinimumSize = new Vector2(0, MathF.Max(48, words.Size.Y + 16));
			var check = c;
			row.Pressed += () => Go(Ed, check);
			sec.AddChild(row);
		}
		box.AddChild(sec);
		if (errors == 0) box.AddChild(W.Actions(W.Pill(T("check.testNow"), "moss", () => Ed.Ui.Test(), "play")));
		else box.AddChild(W.Note(T("check.redLines"), true));
	}
}
