using System;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Ui;

/**
 * The end of a level (apps/game/src/v2/hud/lanternHud.ts results, play/session.ts): a felt card
 * hanging from the beam with how many came home and how long it took, the stars, each line of the
 * score on its own felt strip, the total, and the way on: the galaxy, try again, the next level.
 * A campaign level's result is kept (Progress).
 */
public partial class ResultsCard : Node
{
	public event Action? Again, Levels;

	/** Its sprites built ahead (each is scaled on the CPU the first time), so the card comes up without a stall. */
	public static void Prepare()
	{
		UiKit.Nine("panel", new(92, 92), new(36, 36), new(18, 24));
		UiKit.Sign(24, 4);
		foreach (var c in new[] { "sage", "sky", "gold", "cream" }) UiKit.Pill(c, 54, 18, 6);
		foreach (var c in new[] { "sage", "sky", "lilac", "peach", "pink", "teal" }) UiKit.Sprite($"disc_{c}", 26f / 256f);
		foreach (var i in new[] { "map", "restart", "play", "book", "back" }) UiKit.Sprite($"icon_{i}", 30f / 256f);
		UiKit.Sprite("rope", 7f / 31f);
		UiKit.Sprite("eyelet", 16f / 92f);
		GD.Load<Texture2D>("res://ui/star_on.png");
		GD.Load<Texture2D>("res://ui/star_off.png");
	}

	/** Each score line's felt (results' strips). */
	static readonly string[] Dots = ["sage", "sky", "lilac", "peach", "pink", "teal"];

	/** `how`: a way to watch how (a loss in a level with lessons); `leave`: the way back's words, if not the galaxy. */
	public static ResultsCard Show(Node parent, Score3 score, PathLevel level, int ticks, Action? how = null, string? leave = null)
	{
		var r = new ResultsCard { Name = "Results" };
		parent.AddChild(r);
		var main = parent as Main;
		var key = main?.World.Name;
		var order = Driftlings.Levels.Campaign.CAMPAIGN3;
		var at = key != null ? Array.IndexOf(order, key) : -1;
		var campaign = at >= 0;
		// The level's own solution played (`--solve`), or someone's run watched, doesn't count.
		var counted = campaign && !Driftlings.Play.Watch.Solving && !Main.Args.ContainsKey("bot");
		var best = counted && Progress.Record(key!, new Progress.Best(score.Passed ? score.Stars : 0, score.Total, score.Saved));
		var title = score.Passed ? (score.Saved == level.Driftlings ? Words.T("results.everyone") : Words.T("results.complete")) : Words.T("results.notQuite");
		var c = Card.Open(r, title, 520);
		var secs = (int)Math.Ceiling(ticks / (double)PathSim.TPS);
		c.Line(Words.T("results.sub", ("n", score.Saved), ("total", level.Driftlings), ("time", Words.Clock(secs))), 16, UiKit.Ink2);
		var stars = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		stars.AddThemeConstantOverride("separation", 2);
		for (var i = 0; i < 3; i++)
		{
			var on = score.Passed && i < score.Stars;
			var size = i == 1 ? 92 : 72;
			var tex = GD.Load<Texture2D>(on ? "res://ui/star_on.png" : "res://ui/star_off.png");
			var st = new TextureRect { Texture = tex, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(size, size), SizeFlagsVertical = Control.SizeFlags.ShrinkEnd };
			stars.AddChild(st);
			// Each earned star lands in turn, popping a little past its size.
			if (on && !Settings.Current.Access.ReduceMotion)
			{
				st.Scale = Vector2.Zero;
				st.Resized += () => st.PivotOffset = st.Size / 2;
				var tw = st.CreateTween();
				tw.TweenInterval(0.3f + i * 0.25f);
				tw.TweenProperty(st, "scale", Vector2.One, 0.6f).SetTrans(Tween.TransitionType.Back).SetEase(Tween.EaseType.Out);
			}
		}
		c.Body.AddChild(stars);
		var k = 0;
		for (var li = 0; li < score.Lines.Length; li++)
		{
			var l = score.Lines[li];
			if (l.Points == 0 && li != 0) continue;
			var felt = Dots[k++ % Dots.Length];
			var strip = UiKit.Panel(UiKit.Pill(felt, 44, 16, 2));
			strip.SelfModulate = new Color(1, 1, 1, 0.55f);
			var row = new HBoxContainer();
			row.AddThemeConstantOverride("separation", 10);
			row.AddChild(UiKit.Picture($"disc_{felt}", 26));
			var name = UiKit.Text(Words.T($"score.{l.Code}", ("n", score.Saved)), 19, UiKit.InkStrong, "title", 600);
			name.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			row.AddChild(name);
			row.AddChild(UiKit.Text($"{(l.Points > 0 ? "+" : "")}{Words.Num(l.Points)}", 19, UiKit.InkStrong, "title", 600));
			strip.AddChild(row);
			strip.CustomMinimumSize = new Vector2(400, 0);
			strip.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
			c.Body.AddChild(strip);
		}
		var total = UiKit.Text(Words.Num(score.Total) + (best ? "  " : ""), 44, UiKit.InkStrong, "title", 600);
		total.HorizontalAlignment = HorizontalAlignment.Center;
		c.Body.AddChild(total);
		if (best) c.Line(Words.T("results.best"), 15, UiKit.Ok);
		// (Three stars, and everyone home, the card shows already: no words for them.)
		var note = !score.Passed ? Words.T("results.needed", ("n", level.SaveQuota)) : score.Stars < 3 ? Words.T("results.threeAt", ("score", Words.Num(level.Stars[1]))) : "";
		if (note != "") c.Line(note, 15, UiKit.Ink2);
		if (main != null) Play.Ranking.Fill(c, main, score, ticks);
		c.Button(leave ?? Words.T("results.galaxy"), "sage", leave != null ? "back" : "map", () => r.Levels?.Invoke());
		if (how != null) c.Button(Words.T("how.watch"), "cream", "book", how);
		c.Button(Words.T("results.retry"), "sky", "restart", () => r.Again?.Invoke(), !(score.Passed && at >= 0 && at + 1 < order.Length));
		if (score.Passed && campaign && at + 1 < order.Length && main != null)
		{
			var next = order[at + 1];
			var row2 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
			// (On a row of its own just over the others, the way on.)
			var actions = c.Actions;
			actions.GetParent().AddChild(row2);
			actions.GetParent().MoveChild(row2, actions.GetIndex());
			c.Button(Words.T("results.next"), "gold", "play", () => main.Go(next), true, row2);
			c.OnKey(Key.Enter, () => main.Go(next));
		}
		else c.OnKey(Key.Enter, () => r.Again?.Invoke());
		c.Closed += () => { if (IsInstanceValid(r)) r.QueueFree(); };
		return r;
	}
}
