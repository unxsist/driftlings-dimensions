using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Levels.Gen;
using Driftlings.Sim;

namespace Driftlings.Create;

/**
 * A level compiled loosely, for its island only (create/loose.ts): what compile() makes of the
 * paths and points (the very same shapes, through the rules' own shape and bake, so the island is
 * the one the level will have), but without checking the level first. The editor's island follows
 * every edit, even while the level is half-made (no home yet, a point not joined up); paths to
 * points that don't exist are left out.
 */
public static class Loose
{
	public static Compiled Compile(LevelSpec spec)
	{
		var nodesRaw = spec.NodesRaw;
		var nodeNames = new List<string>();
		foreach (var n in nodesRaw.Keys) if (nodesRaw[n] is JsObject) nodeNames.Add(n);
		var nodePos = nodeNames.Select(n =>
		{
			var o = (JsObject)nodesRaw[n]!;
			var (x, z) = Spec.XZ(o["at"]);
			return new V3(x, LevelSpec.BASE_Y + (o["h"]?.AsNumber ?? 0), z);
		}).ToArray();
		var geos = new List<EdgeGeo>();
		var edges = new List<PathEdge>();
		if (spec.Raw["edges"] is JsArray list)
			foreach (var v in list.Items)
			{
				if (v is not JsObject eo) continue;
				var e = new EdgeSpec(eo);
				int a = nodeNames.IndexOf(e.From), b = nodeNames.IndexOf(e.To);
				if (a < 0 || b < 0 || a == b) continue;
				var kind = e.Kind;
				var pe = Graph.BakeEdge(a, b, kind, Shape.Of(kind, nodePos[a], nodePos[b], Spec.ViaList(eo)), Compiler.ONE_WAY.Contains(kind));
				if (kind == EdgeKind.Tide) pe.Tide = Tide.Cycle(e.Tide, pe.Length);
				edges.Add(pe);
				geos.Add(new EdgeGeo
				{
					Kind = Compiler.GroundKind(kind), Link = kind, Name = e.Name ?? $"{e.From}-{e.To}", From = e.From, To = e.To,
					Pts = pe.Pts.Select(q => new V3(q.X / 1024.0, q.Y / 1024.0, q.Z / 1024.0)).ToArray(),
					Width = e.Width ?? LevelSpec.DEFAULT_WIDTH, Margin = e.Margin ?? LevelSpec.DEFAULT_MARGIN, Cave = e.Cave, Deck = e.Deck,
				});
			}
		var ent = Math.Max(0, nodeNames.FindIndex(n => JsValue.IsTruthy(((JsObject)nodesRaw[n]!)["entrance"])));
		// Out of the portal onto a plain path, as compile() does (any path while there's none yet).
		bool Touches(PathEdge e) => e.A == ent || e.B == ent;
		var walkIn = edges.FindIndex(e => Touches(e) && e.Kind == EdgeKind.Walk);
		var skills = new SkillBag();
		foreach (var (k, v) in spec.Skills.Entries)
			if (v is JsNumber nv && Names.TryParseSkill(k, out var sk)) skills[sk] = (int)nv.Value;
		var stars = spec.Raw["stars"] is JsArray sa ? sa.Items.Select(x => x?.AsNumber ?? 0).ToArray() : [0, 0];
		var level = new PathLevel
		{
			Id = spec.Id,
			Name = spec.Name,
			Nodes = nodeNames.Select((n, k) => new PathNode
			{
				Pos = new QVec(JsMath.RoundToInt(nodePos[k].X * 1024), JsMath.RoundToInt(nodePos[k].Y * 1024), JsMath.RoundToInt(nodePos[k].Z * 1024)),
				Exit = JsValue.IsTruthy(((JsObject)nodesRaw[n]!)["exit"]),
			}).ToArray(),
			Edges = [.. edges],
			EntranceNode = ent,
			EntranceEdge = Math.Max(0, walkIn >= 0 ? walkIn : edges.FindIndex(Touches)),
			Driftlings = (int)(spec.Raw["driftlings"]?.AsNumber ?? 10),
			SaveQuota = (int)(spec.Raw["quota"]?.AsNumber ?? 1),
			ReleaseInterval = JsMath.RoundToInt((spec.Raw["release"]?.AsNumber ?? 2) * PathSim.TPS),
			Skills = skills,
			TimeLimit = 600 * PathSim.TPS,
			ParTime = JsMath.RoundToInt((spec.Raw["par"]?.AsNumber ?? 60) * PathSim.TPS),
			Stars = stars,
		};
		return new Compiled { Spec = spec, Level = level, NodeNames = nodeNames, NodePos = nodePos, Edges = geos, LightNames = [] };
	}

	/** The island side of generate() for a level that may not compile yet. */
	public static Generated Generate(LevelSpec spec)
	{
		var compiled = Compile(spec);
		var terrain = new TerrainGen(compiled);
		return new Generated(spec, compiled, compiled.Level, terrain, terrain, DecorPlacer.PlaceDecor(compiled, terrain));
	}

	static JsArray A(params JsValue?[] v) => new(v);
	static JsValue B(bool b) => JsBool.Of(b);

	/** What of a level shapes its terrain (unchanged: the island needn't be baked again). */
	public static string TerrainKey(JsObject s)
	{
		var nodes = new JsArray();
		foreach (var (k, v) in Spec.Nodes(s).Entries)
			if (v is JsObject n) nodes.Add(A(new JsString(k), n["at"], n["h"], B(Spec.Flag(n, "void")), B(Spec.Flag(n, "entrance")), B(Spec.Flag(n, "exit"))));
		var edges = new JsArray();
		foreach (var v in Spec.Edges(s))
			if (v is JsObject e) edges.Add(A(e["from"], e["to"], new JsString(Spec.Kind(e)), e["via"] ?? new JsArray(), e["width"], e["margin"], B(Spec.Flag(e, "cave")), B(Spec.Flag(e, "deck"))));
		return JsonText.Write(A(nodes, edges, s["lands"] ?? new JsArray(), s["brooks"] ?? new JsArray()));
	}

	/** What of a level shapes its dressing, on top of the terrain. */
	public static string DressKey(JsObject s)
	{
		var lanterns = new JsArray();
		foreach (var (k, v) in Spec.Nodes(s).Entries) if (v is JsObject n) lanterns.Add(A(new JsString(k), B(Spec.Flag(n, "lantern"))));
		var lantern = Spec.Obj(s, "skills")?["lantern"]?.AsNumber is > 0;
		return JsonText.Write(A(s["id"], s["world"], s["decor"] ?? new JsObject(), lanterns, B(lantern)));
	}
}
