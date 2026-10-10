using System;
using Godot;
using Environment = Godot.Environment;

namespace Driftlings.World;

/**
 * What stays when the island changes (apps/game/src/v2/world/shell.ts): the sky, the sun and the
 * sky's light, the haze and the tone mapping. Light values are the web build's, in Godot's units:
 * three.js divides a light's intensity by π where Godot doesn't, so energies here are ÷ π.
 */
public partial class WorldShell : Node3D
{
	public WorldTheme Theme { get; private set; } = WorldTheme.Meadow;
	public DirectionalLight3D Sun { get; private set; } = null!;
	public WorldEnvironment Env { get; private set; } = null!;
	/** The game's own post passes: tilt-shift and the grade. */
	public Gfx.PostChain Post { get; private set; } = null!;
	ShaderMaterial _sky = null!;
	Vector3 _center;
	float _sunAz = 0.3f;
	/** The level's weather amounts (0 … 1, ½ the world's own; unset: the world's own). */
	public float HazeShare { get; private set; } = 1;
	public float FireflyShare { get; private set; } = 1;
	public float MoteShare { get; private set; } = 1;
	/** The player's haze setting (× the grade). */
	float _hazeSetting = Ui.Settings.Current.Graphics.Haze * Gfx.Quality.GradeHaze;
	public Vector3 SunDir { get; private set; }
	/** How much day it is (0 … 1). */
	public float Day { get; private set; } = 1;

	/** A weather amount (0 … 1, unset ½) as a share of the world's own: ½ is 1, 1 is twice. */
	static float Share(double? v) => v is { } x ? (float)x * 2 : 1;

	/**
	 * `weather`: the level's own sky and air (LevelSpec `weather`): its sun's direction (degrees)
	 * and how much haze, fireflies and motes (world/shell.ts).
	 */
	public static WorldShell Build(Node parent, WorldTheme theme, Vector3 size, float tod, Js.JsObject? weather = null)
	{
		var s = new WorldShell { Name = "Shell", Theme = theme };
		if (weather?["sunAz"]?.AsNumber is { } az) s._sunAz = (float)(az * Math.PI / 180);
		s.HazeShare = Share(weather?["haze"]?.AsNumber);
		s.FireflyShare = Share(weather?["fireflies"]?.AsNumber);
		s.MoteShare = Share(weather?["motes"]?.AsNumber);
		parent.AddChild(s);
		s._center = new Vector3(size.X / 2, 12, size.Z / 2);
		theme.Apply();
		s._sky = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/sky.gdshader") };
		var env = new Environment
		{
			BackgroundMode = Environment.BGMode.Sky,
			Sky = new Sky { SkyMaterial = s._sky, ProcessMode = Sky.ProcessModeEnum.Realtime, RadianceSize = Sky.RadianceSizeEnum.Size256 },
			AmbientLightSource = Environment.AmbientSource.Sky,
			AmbientLightSkyContribution = 1,
			AmbientLightEnergy = 1,
			ReflectedLightSource = Environment.ReflectionSource.Sky,
			// The post chain tone maps (three's AgX, with the exposure): Godot's stays out of it.
			TonemapMode = Environment.ToneMapper.Linear,
			TonemapExposure = 1,
			SsaoEnabled = true,
			SsaoRadius = 1.2f,
			SsaoIntensity = 1.6f,
			SsaoPower = 1.5f,
			GlowEnabled = false,
			GlowNormalized = false,
			GlowIntensity = 0.75f,
			GlowStrength = 1.0f,
			GlowBloom = 0.0f,
			GlowBlendMode = Environment.GlowBlendModeEnum.Additive,
			GlowHdrThreshold = 0.85f,
			GlowHdrScale = 1.0f,
			FogEnabled = true,
			FogMode = Environment.FogModeEnum.Depth,
			FogDepthBegin = 140,
			FogDepthEnd = 520,
			FogDepthCurve = 1,
			FogSkyAffect = 0,
			FogHeightDensity = 0,
		};
		// three's soft bloom (strength 0.75, radius 0.6): five mips weighted mix(f, 1.2 − f, 0.6)
		// for f = 1, 0.8 … 0.2, i.e. 0.52 … 0.68; Godot's first five glow levels take those weights.
		float[] bloomMips = [0.52f, 0.56f, 0.6f, 0.64f, 0.68f, 0, 0];
		for (var i = 0; i < 7; i++) env.SetGlowLevel(i, bloomMips[i]);
		// The Compatibility renderer (OpenGL) has no compositor effects: Godot's own AgX and glow
		// stand in for the post chain there, and it has no SSAO.
		if (Main.Args.ContainsKey("godotglow") || RenderingServer.GetCurrentRenderingMethod() == "gl_compatibility")
		{
			env.GlowEnabled = true;
			env.TonemapMode = Environment.ToneMapper.Agx;
			env.TonemapExposure = 1.071f;
		}
		s.Post = new Gfx.PostChain { Bloom = !Main.Args.ContainsKey("noglow") };
		s.Env = new WorldEnvironment { Environment = env, Compositor = new Compositor { CompositorEffects = [s.Post] } };
		s.AddChild(s.Env);

		s.Sun = new DirectionalLight3D
		{
			Name = "Sun",
			ShadowEnabled = true,
			DirectionalShadowMode = DirectionalLight3D.ShadowMode.Parallel2Splits,
			DirectionalShadowMaxDistance = 140,
			ShadowBias = 0.03f,
			ShadowNormalBias = 1.0f,
			ShadowBlur = 1.5f,
		};
		s.AddChild(s.Sun);
		s.SetTimeOfDay(tod);
		return s;
	}

	/**
	 * The level's weather changed (Create's Sky tool): its sun's direction and its shares of haze,
	 * fireflies and motes, live (unset: the world's own); then the time of day again.
	 */
	public void SetWeather(Js.JsObject? weather, float tod)
	{
		_sunAz = weather?["sunAz"]?.AsNumber is { } az ? (float)(az * Math.PI / 180) : 0.3f;
		HazeShare = Share(weather?["haze"]?.AsNumber);
		FireflyShare = Share(weather?["fireflies"]?.AsNumber);
		MoteShare = Share(weather?["motes"]?.AsNumber);
		SetTimeOfDay(tod);
	}

	/** The haze (world/shell.ts): the world's own × the grade's, as the range fog's strength. */
	public void SetHaze(float k)
	{
		_hazeSetting = k;
		Env.Environment.FogDensity = Math.Clamp(Haze, 0, 1);
	}

	/** The haze as it stands: the world's own × the level's share × the player's setting. */
	public float Haze => 0.85f * Theme.Haze * HazeShare * _hazeSetting;

	/** The time of day it was last set to. */
	public float Tod { get; private set; }

	/** The time of day (0 dusk … 1 noon): the sun's height, the sky's tones, the light. */
	public void SetTimeOfDay(float t)
	{
		Tod = t;
		var th = Theme;
		var el = -0.06f + t * 0.9f;
		// A night world is lit by its moon, high up from where the moon hangs, not by a sun under
		// the horizon; the sky shows no sun halo.
		if (th.Night) el = th.MoonEl;
		var d = new Vector3(MathF.Sin(_sunAz) * MathF.Cos(el), MathF.Sin(el), MathF.Cos(_sunAz) * MathF.Cos(el)).Normalized();
		SunDir = d;
		_sky.SetShaderParameter("sun_glow", th.Night ? 0f : 1f);
		_sky.SetShaderParameter("night", th.Night ? 1f : 0f);
		_sky.SetShaderParameter("moon_dir", new Vector3(MathF.Sin(_sunAz), 0.45f, MathF.Cos(_sunAz)).Normalized());
		var k = Math.Clamp((t - 0.05f) / 0.5f, 0, 1);
		Day = k;
		Color L(string h) => WorldTheme.Lin(h);
		Vector3 V(Color c) => new(c.R, c.G, c.B);
		_sky.SetShaderParameter("sun_dir", d);
		_sky.SetShaderParameter("zenith", V(L(th.Dusk.Zen).Lerp(L(th.Day.Zen), k)));
		_sky.SetShaderParameter("mid", V(L(th.Dusk.Mid).Lerp(L(th.Day.Mid), k)));
		_sky.SetShaderParameter("horizon", V(L(th.Dusk.Hor).Lerp(L(th.Day.Hor), k)));
		// Under an open sky the air goes to dusk with the light: violet-rose haze (a cave or a night
		// keeps its own colours).
		var f = th.OpenSky ? 1 - Mathf.SmoothStep(0.15f, 0.6f, k) : 0;
		Color Dusk(string day, string toward, float mixK, float dim)
		{
			var c = L(day).Lerp(L(toward), mixK * f);
			var m = 1 - (1 - dim) * f;
			return new Color(c.R * m, c.G * m, c.B * m);
		}
		var fog = Dusk(th.Colors["fog"], th.Dusk.Mid, 0.6f, 0.72f);
		RenderingServer.GlobalShaderParameterSet("fog", V(fog));
		RenderingServer.GlobalShaderParameterSet("cloud_lit", V(Dusk(th.Colors["cloud_lit"], th.Dusk.Hor, 0.55f, 0.85f)));
		RenderingServer.GlobalShaderParameterSet("cloud_bright", V(Dusk(th.Colors["cloud_bright"], th.Dusk.Hor, 0.35f, 0.92f)));
		RenderingServer.GlobalShaderParameterSet("cloud_shade", V(Dusk(th.Colors["cloud_shade"], th.Dusk.Zen, 0.55f, 0.7f)));
		_sky.SetShaderParameter("below", V(Dusk(th.Below, th.Dusk.Mid, 0.65f, 0.62f)));
		Env.Environment.FogLightColor = fog.LinearToSrgb();

		// The sun: three's intensity ÷ π.
		Sun.LightEnergy = (0.4f + 5.1f * k) * th.SunK / MathF.PI;
		Sun.LightColor = new Color(th.SunColor);
		Sun.Position = _center + d * 60;
		Sun.LookAt(_center, Math.Abs(d.Y) > 0.99f ? Vector3.Forward : Vector3.Up);
		// The hemisphere light, into the sky's radiance pass.
		var hemiK = (0.35f + 0.45f * k) * th.HemiK / MathF.PI;
		// (At night the sky light is the world's own moonlit one, not the dusk's grey-violet.)
		var hemiSky = L(th.Night ? th.HemiSky : "#8a7ab8").Lerp(L(th.HemiSky), k);
		_sky.SetShaderParameter("hemi_sky", V(hemiSky) * hemiK);
		_sky.SetShaderParameter("hemi_ground", V(L(th.HemiGround)) * hemiK);
		SetHaze(_hazeSetting);
		// The world's own bloom (a night world's lights stand out against the dark: less of it).
		Post.BloomStrength = Ui.Settings.Current.Graphics.Bloom * th.BloomK;
		Post.BloomThreshold = th.BloomThreshold;
	}
}
