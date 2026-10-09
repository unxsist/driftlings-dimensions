using System;
using Driftlings.Js;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Sky (create/tools/sky.ts): the time of day, where the sun stands, and the air (fireflies, haze,
 * drifting motes), all live as you slide. Half way on the air sliders is the world's own amount.
 * Never grows the island again.
 */
public sealed class SkyTool(Editor ed) : Tool(ed)
{
	public override string Id => "sky";
	public override string Felt => "butter";
	public override Show Show => new(Paths: 0.3f);

	public override string Help() => T("sky.help");

	void Set(string k, double v, bool live)
	{
		void F(JsObject s)
		{
			SP.Obj(s, "weather", true)!.Set(k, Math.Round(v * 1000) / 1000);
		}
		if (live) Ed.Doc.Live(F);
		else Ed.Doc.Edit(F);
	}

	static string Compass(double deg) => $"{T("sky.compass").Split('|')[(int)Math.Round(deg / 45) % 8]} ({Math.Round(deg)}°)";

	public override void Panel(VBoxContainer box)
	{
		var w = SP.Obj(S, "weather");
		var tod = w?["tod"]?.AsNumber ?? Ed.Shell.Theme.Tod;
		var sunAz = w?["sunAz"]?.AsNumber ?? Math.Round((0.3 * 180 / Math.PI + 360) % 360);
		string Pct(double v) => Math.Abs(v - 0.5) < 0.02 ? T("sky.own") : Ui.Words.Pct(v * 2);
		VBoxContainer Slide(string k, string label, double value, double min, double max, Func<double, string> fmt, (string, string)? ends = null) =>
			W.Slider(label, value, min, max, max > 1 ? 1 : 0.01, fmt, v => Set(k, v, true), _ => Ed.Doc.End(), ends);
		box.AddChild(W.Section(T("sky.timeOfDay"),
			Slide("tod", T("sky.time"), tod, 0, 1, v => T(v < 0.12 ? "sky.dusk" : v < 0.3 ? "sky.evening" : v < 0.55 ? "sky.golden" : v < 0.8 ? "sky.afternoon" : "sky.noon"), (T("sky.dusk"), T("sky.noon"))),
			Slide("sunAz", T("sky.sunFrom"), sunAz, 0, 359, Compass)));
		box.AddChild(W.Section(T("sky.air"),
			Slide("fireflies", T("sky.fireflies"), w?["fireflies"]?.AsNumber ?? 0.5, 0, 1, Pct, (T("sky.none"), T("sky.twice"))),
			Slide("haze", T("sky.haze"), w?["haze"]?.AsNumber ?? 0.5, 0, 1, Pct, (T("sky.clear"), T("sky.misty"))),
			Slide("motes", T("sky.motes"), w?["motes"]?.AsNumber ?? 0.5, 0, 1, Pct, (T("sky.none"), T("sky.plenty"))),
			W.Note(T("sky.halfWay"), true)));
		box.AddChild(W.Actions(W.Pill(T("sky.reset"), "stone", () => Ed.Doc.Edit(s => s.Remove("weather")))));
	}
}
