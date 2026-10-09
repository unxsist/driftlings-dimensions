using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;

namespace Driftlings.World;

/**
 * Kit parts put together and put in place (apps/game/src/v2/world/kitCatalog.ts assemblePart,
 * placedProps.ts, kitMovers.ts): parts made of pieces that share a pivot (a windmill and its sails
 * on the hub, a house and its glowing windows), the props a level places by hand, and the pieces
 * that move (rotors, bells, vanes, chimes, balloons).
 */
public static class Props
{
	/** How a moving piece moves: spin turns steadily, swing is a pendulum, vane wanders with the wind, bob floats. */
	public enum Move { Spin, Swing, Vane, Bob }
	public sealed record Motion(Move Kind, Vector3.Axis Axis, float Speed, float Amp = 0.1f);
	sealed record Piece(string Part, string? Hub = null, bool Glow = false, Motion? Move = null);

	static Motion M(Move k, Vector3.Axis a, float speed, float amp = 0.1f) => new(k, a, speed, amp);

	static readonly Dictionary<string, Piece[]> With = new()
	{
		["windmill_body"] = [new("windmill_blades", "windmill_hub", Move: M(Move.Spin, Vector3.Axis.Z, 0.6f / (MathF.PI * 2)))],
		["cottage"] = [new("cottage_window")],
		["mushroom_house_a"] = [new("mushroom_house_a_window")],
		["mushroom_house_b"] = [new("mushroom_house_b_window")],
		["mushroom_house_c"] = [new("mushroom_house_c_window")],
		["lighthouse"] = [new("lighthouse_window")],
		["beach_hut"] = [new("beach_hut_window")],
		["beach_hut_b"] = [new("beach_hut_b_window")],
		["lantern_string_frame"] = [new("lantern_string_bulbs")],
		["crystal_pool"] = [new("crystal_pool_glow", Glow: true)],
		["light_fall"] = [new("light_fall_glow", Glow: true)],
		["campfire_kettle"] = [new("campfire_kettle_glow", Glow: true)],
		["dwarf_door"] = [new("dwarf_door_window", Glow: true)],
		["frog"] = [new("frog_sac")],
		// The Cloud Sea's moving pieces.
		["bell_tower"] = [new("bell_tower_bell", "bell_hub", Move: M(Move.Swing, Vector3.Axis.X, 1.5f, 0.14f))],
		["turbine"] = [new("turbine_rotor", "turbine_hub", Move: M(Move.Spin, Vector3.Axis.Z, 0.22f))],
		["weather_vane"] = [new("weather_vane_arrow", "vane_hub", Move: M(Move.Vane, Vector3.Axis.Y, 0.25f, 0.35f))],
		["chime_post"] = [new("chime_post_chimes", "chime_hub", Move: M(Move.Swing, Vector3.Axis.Z, 1.3f, 0.09f))],
		["airship"] = [new("airship_prop", "airship_hub", Move: M(Move.Spin, Vector3.Axis.X, 1.6f))],
		["balloon_tether"] = [new("balloon", "tether_hub", Move: M(Move.Bob, Vector3.Axis.Y, 0.7f, 0.18f))],
	};

	/** The moving pieces placed so far (the level's Decor moves them). */
	public static readonly StringName MotionMeta = "motion";

	/** A fresh copy of a kit part with its pieces put on (null if the kit or part isn't there). */
	public static Node3D? Assemble(string kit, string name)
	{
		if (Kits.Part(kit, name) is not { } o) return null;
		if (!With.TryGetValue(name, out var pieces)) return o;
		var parts = Kits.Load(kit);
		foreach (var w in pieces)
		{
			if (Kits.Part(kit, w.Part) is not { } piece) continue;
			if (w.Hub != null && parts.TryGetValue(w.Hub, out var hub)) piece.Position = hub.Position;
			if (w.Glow) NoShadows(piece);
			if (w.Move != null) piece.SetMeta(MotionMeta, w.Move.Kind.ToString() + "|" + (int)w.Move.Axis + "|" + w.Move.Speed + "|" + w.Move.Amp);
			o.AddChild(piece);
		}
		return o;
	}

	/** A part and everything under it casts no shadows (it only glows). */
	public static void NoShadows(Node n)
	{
		if (n is GeometryInstance3D g) g.CastShadow = GeometryInstance3D.ShadowCastingSetting.Off;
		foreach (var c in n.GetChildren()) NoShadows(c);
	}

	static readonly string[] KitNames = ["meadow", "crystal", "caverns", "cloud", "mushroom", "items", "clutter", "cove"];

	/** The kit a prop names: "props_meadow" (the Blender script's name) or "meadow". */
	public static string? KitOf(string name)
	{
		var k = name.StartsWith("props_") ? name[6..] : name;
		return Array.IndexOf(KitNames, k) >= 0 ? k : null;
	}

	/** One placed prop: its part, where and how. */
	public sealed record Placed(string Kit, string Part, float X, float Z, float Y, float Rot, float Scale);

	/** The level's own props (LevelSpec v2 `props`). */
	public static List<Placed> OfLevel(JsObject raw)
	{
		var list = new List<Placed>();
		if (raw["props"] is not JsArray a) return list;
		foreach (var v in a.Items)
		{
			if (v is not JsObject p || p["at"] is not JsArray at) continue;
			list.Add(new(
				p["kit"]?.AsString ?? "meadow",
				p["part"]?.AsString ?? "",
				(float)(at.Items[0]?.AsNumber ?? 0), (float)(at.Items[1]?.AsNumber ?? 0),
				(float)(p["y"]?.AsNumber ?? 0), (float)(p["rot"]?.AsNumber ?? 0), (float)(p["scale"]?.AsNumber ?? 1)));
		}
		return list;
	}

	/** Put the level's props on the island; parts that don't exist are skipped with a warning. */
	public static Node3D Place(IReadOnlyList<Placed> props, Func<float, float, float> heightAt, Action<string, Node3D>? onPlace = null)
	{
		var g = new Node3D { Name = "Props" };
		foreach (var p in props)
		{
			var kit = KitOf(p.Kit);
			if (kit == null || Assemble(kit, p.Part) is not { } o)
			{
				GD.PushWarning($"[props] no part \"{p.Part}\" in kit \"{p.Kit}\"");
				continue;
			}
			o.Position = new Vector3(p.X, heightAt(p.X, p.Z) + p.Y, p.Z);
			o.Rotation = new Vector3(0, p.Rot * MathF.PI / 180, 0);
			o.Scale = Vector3.One * p.Scale;
			g.AddChild(o);
			onPlace?.Invoke(p.Part, o);
			// Coral Cove's lighthouse: its lamp lit, its beams sweeping round.
			if (p.Part == "lighthouse" && Lighthouse.For(o) is { } lamp) g.AddChild(lamp);
		}
		return g;
	}

	/** Every moving piece under a root, ready to move (call `Movers.Step` each frame). */
	public sealed class Movers
	{
		readonly List<(Node3D o, Move kind, Vector3.Axis axis, float speed, float amp, float rest, float phase)> _all = [];
		float _t;

		public Movers(Node root)
		{
			void Walk(Node n)
			{
				if (n is Node3D o && o.HasMeta(MotionMeta))
				{
					var f = ((string)o.GetMeta(MotionMeta)).Split('|');
					var kind = Enum.Parse<Move>(f[0]);
					var axis = (Vector3.Axis)int.Parse(f[1]);
					var speed = float.Parse(f[2], System.Globalization.CultureInfo.InvariantCulture);
					var amp = float.Parse(f[3], System.Globalization.CultureInfo.InvariantCulture);
					var rest = kind == Move.Bob ? o.Position.Y : o.Rotation[(int)axis];
					var at = o.GlobalPosition;
					var phase = MathF.Abs(at.X * 1.7f + at.Z * 2.3f) % 6.283f;
					if (phase == 0) phase = _all.Count * 1.3f;
					_all.Add((o, kind, axis, speed, amp, rest, phase));
				}
				foreach (var c in n.GetChildren()) Walk(c);
			}
			Walk(root);
		}

		public void Step(float dt)
		{
			if (_all.Count == 0) return;
			_t += dt;
			foreach (var m in _all)
			{
				var s = _t * m.speed + m.phase;
				var r = m.o.Rotation;
				switch (m.kind)
				{
					case Move.Spin: r[(int)m.axis] += dt * m.speed * MathF.PI * 2; break;
					case Move.Swing: r[(int)m.axis] = m.rest + MathF.Sin(s) * m.amp + MathF.Sin(s * 2.7f) * m.amp * 0.25f; break;
					case Move.Vane: r[(int)m.axis] = m.rest + MathF.Sin(s) * m.amp + MathF.Sin(s * 0.37f) * m.amp * 1.6f; break;
					default:
						var p = m.o.Position;
						p.Y = m.rest + MathF.Sin(s) * m.amp;
						m.o.Position = p;
						continue;
				}
				m.o.Rotation = r;
			}
		}
	}
}
