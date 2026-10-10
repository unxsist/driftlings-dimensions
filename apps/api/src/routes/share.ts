import { Hono } from "hono";
import type { AppEnv } from "../context";
import { normaliseCode } from "../crypto";
import { esc } from "../http";
import { levelByCode, thumbUrl } from "../levelStore";
import { pageLang, pageWords, type PageLang } from "../i18n";

/**
 * `GET /l/:code`: the share link. A tiny page with OpenGraph and Twitter tags (so the link
 * unfurls with the island's title, author and picture in chats), which sends people on to the
 * island's page on the website.
 * Its few words are in the visitor's language (`Accept-Language`; a chat app's unfurler, which
 * sends none, gets English).
 */
export const share = new Hono<AppEnv>();

function page(o: { lang: PageLang; title: string; description: string; image: string | null; url: string; go: string }): string {
  const [before, after] = pageWords(o.lang).drifting;
  const image = o.image
    ? `<meta property="og:image" content="${esc(o.image)}">\n<meta name="twitter:image" content="${esc(o.image)}">\n<meta name="twitter:card" content="summary_large_image">`
    : `<meta name="twitter:card" content="summary">`;
  return `<!doctype html>
<html lang="${o.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Driftlings: Dimensions">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.description)}">
<meta property="og:url" content="${esc(o.url)}">
<meta name="twitter:title" content="${esc(o.title)}">
<meta name="twitter:description" content="${esc(o.description)}">
${image}
<meta http-equiv="refresh" content="0; url=${esc(o.go)}">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 18px/1.4 system-ui, sans-serif; background: #f6e3d6; color: #4a3328; }
  a { color: #6b3fa0; }
  @media (prefers-color-scheme: dark) { body { background: #2b1d2e; color: #f3e2d4; } a { color: #c9a8ff; } }
</style>
</head>
<body>
<p>${esc(before)}<a href="${esc(o.go)}">${esc(o.title)}</a>${esc(after)}</p>
<script>location.replace(${JSON.stringify(o.go).replace(/</g, "\\u003c")});</script>
</body>
</html>
`;
}

share.get("/l/:code", async (c) => {
  const ctx = c.get("ctx");
  const { appUrl, publicUrl } = ctx.config;
  const code = normaliseCode(c.req.param("code"));
  const row = code ? await levelByCode(ctx, code) : undefined;
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Vary", "Accept-Language");
  const lang = pageLang(c.req.header("accept-language"));
  const words = pageWords(lang);
  if (!row || row.status !== "live" || row.author_banned) {
    const html = page({ lang, title: "Driftlings: Dimensions", description: words.gone, image: null, url: `${publicUrl}/l/${encodeURIComponent(c.req.param("code"))}`, go: `${appUrl}/` });
    return c.html(html, 404);
  }
  const thumb = thumbUrl(row.thumb_key);
  const about = row.about ? ` ${row.about}` : "";
  c.header("Cache-Control", "public, max-age=300");
  return c.html(
    page({
      lang,
      title: words.by(row.title, row.author_name),
      description: `${words.island(row.world)}${about}`,
      image: thumb ? `${publicUrl}${thumb}` : null,
      url: `${publicUrl}/l/${row.code}`,
      // (The game is a download now: the island's page on the website, with its code to look up.)
      go: `${appUrl}/island?code=${row.code}`,
    }),
  );
});
