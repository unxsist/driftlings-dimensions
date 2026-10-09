using System;
using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Rules (create/tools/rules.ts): what the level is and asks. Its name and a line about it, its
 * world, how many Driftlings and how many must get home, how fast they come, which skills you get
 * (a badge each, with − and +), par time and the scores for stars (suggested from your kept clear),
 * and which points are the way in and home.
 */
public sealed class RulesTool(Editor ed) : Tool(ed)
{
	public static readonly (string id, string felt)[] Worlds = [("meadow", "sage"), ("crystal", "lilac"), ("cloud", "sky"), ("mushroom", "pink"), ("cove", "teal")];

	public override string Id => "rules";
	public override string Felt => "cream";
	public override Show Show => new(Pucks: true, Paths: 0.8f);

	public override string Help() => T("rules.help");

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		box.AddChild(W.Section(T("rules.island"),
			W.Field(T("create.name"), SP.Str(s, "name"), Validator.CAPS.name, v => Ed.Doc.Edit(sp =>
			{
				if (v.Trim() != "") sp.Set("name", v.Trim());
			})),
			W.Field(T("rules.about"), SP.Obj(s, "meta")?["about"]?.AsString ?? "", Validator.CAPS.about, v => Ed.Doc.Edit(sp => SP.Obj(sp, "meta", true)!.Set("about", v)), 3, T("rules.aboutPlaceholder")),
			W.Field(T("rules.hint"), s["hint"]?.AsString ?? "", Validator.CAPS.hint, v => Ed.Doc.Edit(sp =>
			{
				if (v.Trim() != "") sp.Set("hint", v);
				else sp.Remove("hint");
			}), 2)));

		var worlds = new HFlowContainer();
		worlds.AddThemeConstantOverride("h_separation", 8);
		worlds.AddThemeConstantOverride("v_separation", 8);
		foreach (var (id, felt) in Worlds)
		{
			var on = SP.Str(s, "world") == id;
			var b = new TextureButton
			{
				TextureNormal = Ui.UiKit.Sprite($"disc_{felt}", (on ? 96f : 84f) / 256f),
				IgnoreTextureSize = true,
				StretchMode = TextureButton.StretchModeEnum.KeepAspectCentered,
				CustomMinimumSize = new Vector2(on ? 96 : 84, on ? 96 : 84),
				TooltipText = Ui.Words.T($"world.{id}.name"),
				MouseDefaultCursorShape = Control.CursorShape.PointingHand,
			};
			var tag = Ui.UiKit.Panel(Ui.UiKit.Tag());
			tag.MouseFilter = Control.MouseFilterEnum.Ignore;
			var l = Ui.UiKit.Text(Ui.Words.T($"world.{id}.disc"), 12, Ui.UiKit.InkStrong, "title", 600);
			l.HorizontalAlignment = HorizontalAlignment.Center;
			l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			l.CustomMinimumSize = new Vector2(64, 0);
			tag.AddChild(l);
			tag.SetAnchorsPreset(Control.LayoutPreset.Center);
			tag.GrowHorizontal = tag.GrowVertical = Control.GrowDirection.Both;
			b.AddChild(tag);
			if (!on) b.Modulate = new Color(1, 1, 1, 0.85f);
			b.Pressed += () =>
			{
				if (SP.Str(S, "world") == id) return;
				Ed.Doc.Edit(sp => sp.Set("world", id));
				Ed.Toast(T("rules.worldToast", ("world", Ui.Words.T($"world.{id}.plain"))), "ok");
			};
			worlds.AddChild(b);
		}
		box.AddChild(W.Section(T("rules.world"), worlds));

		var driftlings = SP.Num(s, "driftlings", 10);
		box.AddChild(W.Section(T("rules.driftlings"),
			W.Stepper(T("rules.driftlings"), driftlings, 1, Validator.CAPS.driftlings, v => Ed.Doc.Edit(sp =>
			{
				sp.Set("driftlings", v);
				sp.Set("quota", Math.Min(SP.Num(sp, "quota"), v));
				if (sp["perfect"]?.AsNumber is { } pf) sp.Set("perfect", Math.Min(Math.Max(pf, SP.Num(sp, "quota")), v));
			}), sub: T("rules.driftlingsSub")),
			W.Stepper(T("rules.quota"), SP.Num(s, "quota", 1), 1, driftlings, v => Ed.Doc.Edit(sp => sp.Set("quota", v)), sub: T("rules.quotaSub")),
			W.Slider(T("rules.release"), SP.Num(s, "release", 2), Validator.CAPS.release0, 6, 0.1, v => T("create.secs", ("s", Ui.Words.Num(v, 1))), v => Ed.Doc.Live(sp => sp.Set("release", Math.Round(v * 10) / 10)), _ => Ed.Doc.End(), (T("rules.rush"), T("rules.oneByOne")))));

		var grid = new GridContainer { Columns = 2, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		grid.AddThemeConstantOverride("h_separation", 8);
		grid.AddThemeConstantOverride("v_separation", 6);
		var skills = SP.Obj(s, "skills");
		foreach (var sk in Names.Skills)
		{
			var n = (int)(skills?[sk]?.AsNumber ?? 0);
			var row = new HBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
			row.AddThemeConstantOverride("separation", 2);
			var badge = Ui.UiKit.Disc(Ui.Hud.Felt.GetValueOrDefault(sk, "peach"), sk, 46);
			badge.TooltipText = T($"rules.skill.{sk}");
			badge.Pressed += () => Skill(sk, 1);
			if (n == 0) badge.Modulate = new Color(1, 1, 1, 0.5f);
			row.AddChild(badge);
			var words = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
			words.AddThemeConstantOverride("separation", -4);
			words.AddChild(Ui.UiKit.Text(Ui.Words.T($"skill.{sk}.name"), 13, Ui.UiKit.InkStrong, "title", 600));
			words.AddChild(Ui.UiKit.Text($"× {n}", 15, n > 0 ? Ui.UiKit.Ink : Ui.UiKit.InkSoft, "title", 600));
			row.AddChild(words);
			var minus = Ui.UiKit.Disc("stone", "minus", 36);
			minus.TooltipText = T("rules.oneFewer", ("skill", Ui.Words.T($"skill.{sk}.name")));
			minus.Pressed += () => Skill(sk, -1);
			var plus = Ui.UiKit.Disc("stone", "plus", 36);
			plus.TooltipText = T("rules.oneMore", ("skill", Ui.Words.T($"skill.{sk}.name")));
			plus.Pressed += () => Skill(sk, 1);
			row.AddChild(minus);
			row.AddChild(plus);
			grid.AddChild(row);
		}
		box.AddChild(W.Section(T("rules.skills"), W.Note(T("rules.skillsNote"), true), grid));

		var stars = s["stars"] as JsArray;
		double two = stars?[0]?.AsNumber ?? 0, three = stars?[1]?.AsNumber ?? 0;
		var starSec = W.Section(T("rules.timeStars"),
			W.Slider(T("rules.par"), SP.Num(s, "par", 60), Validator.CAPS.par, 600, 5, v => Ui.Words.Clock(v), v => Ed.Doc.Live(sp => sp.Set("par", v)), _ => Ed.Doc.End()),
			W.Stepper(T("rules.score", ("stars", "★★")), two, 0, 999999, v => Ed.Doc.Edit(sp => sp.Set("stars", new JsArray().Add(v).Add(Math.Max(v, three)))), 250, v => Ui.Words.Num(v)),
			W.Stepper(T("rules.score", ("stars", "★★★")), three, 0, 999999, v => Ed.Doc.Edit(sp => sp.Set("stars", new JsArray().Add(Math.Min(v, two)).Add(v))), 250, v => Ui.Words.Num(v)));
		if (Ed.Record.Clear is { } clear && Ed.ClearValid())
		{
			double t2 = Math.Round(clear.Score * 0.7 / 50) * 50, t3 = Math.Round(clear.Score * 0.9 / 50) * 50;
			starSec.AddChild(W.Note(T("rules.suggest", ("score", clear.Score), ("p70", Ui.Words.Pct(0.7)), ("p90", Ui.Words.Pct(0.9)), ("two", t2), ("three", t3))));
			starSec.AddChild(W.Actions(W.Pill(T("rules.useThese"), "gold", () => Ed.Doc.Edit(sp => sp.Set("stars", new JsArray().Add(t2).Add(t3))))));
		}
		else starSec.AddChild(W.Note(T("rules.keepClear"), true));
		box.AddChild(starSec);

		var pts = new List<(string, string)> { ("", T("rules.pickPoint")) };
		string ent = "", home = "";
		foreach (var (name, v) in SP.Nodes(s).Entries)
		{
			if (v is not JsObject o || SP.Flag(o, "void")) continue;
			pts.Add((name, name));
			if (SP.Flag(o, "entrance") && ent == "") ent = name;
			if (SP.Flag(o, "exit") && home == "") home = name;
		}
		box.AddChild(W.Section(T("rules.wayInHome"),
			W.Choose(T("rules.wayIn"), ent, pts, v =>
			{
				if (v != "") Inspect.SetRole(Ed, v, "entrance");
			}, T("rules.wayInSub")),
			W.Choose(T("create.home"), home, pts, v =>
			{
				if (v != "") Inspect.SetRole(Ed, v, "exit");
			}, T("rules.homeSub"))));
	}

	void Skill(string sk, int d) => Ed.Doc.Edit(s =>
	{
		var skills = SP.Obj(s, "skills", true)!;
		var n = Math.Clamp((int)(skills[sk]?.AsNumber ?? 0) + d, 0, Validator.CAPS.skill);
		if (n > 0) skills.Set(sk, n);
		else skills.Remove(sk);
	});
}
