/**
 * The few words the server writes into pages of its own (the share link's page, the email
 * sign-in page) in the visitor's language, picked from their browser's `Accept-Language`. The
 * game speaks the same four languages (apps/game/src/v2/i18n; its glossary is docs/i18n).
 * API errors stay English: the game says them in the player's words by their codes.
 */
export const PAGE_LANGS = ["en", "nl", "fr", "de"] as const;
export type PageLang = (typeof PAGE_LANGS)[number];

interface PageWords {
  /** A shared island's title line. */
  by: string;
  /** "A Driftlings island {world}.": `world` is a whole phrase ("in the Meadow"). */
  island: string;
  worlds: Record<string, string>;
  /** Where an island of an unknown world floats. */
  sky: string;
  gone: string;
  /** "Drifting over to {title}…", the title a link. */
  drifting: string;
  signInTitle: string;
  signIn: string;
}

const WORDS: Record<PageLang, PageWords> = {
  en: {
    by: "{title}, by {author}",
    island: "A Driftlings island {world}.",
    worlds: { meadow: "in the Meadow", crystal: "in the Crystal Caverns", cloud: "on the Cloud Sea", mushroom: "in the Mushroom Forest", cove: "in Coral Cove" },
    sky: "in the sky",
    gone: "This island has drifted away. There are plenty more to explore.",
    drifting: "Drifting over to {title}…",
    signInTitle: "Signing in to Driftlings",
    signIn: "Sign in to Driftlings",
  },
  nl: {
    by: "{title}, door {author}",
    island: "Een Driftlings-eiland {world}.",
    worlds: { meadow: "in de Weide", crystal: "in de Kristalgrotten", cloud: "op de Wolkenzee", mushroom: "in het Paddenstoelenbos", cove: "in de Koraalbaai" },
    sky: "in de lucht",
    gone: "Dit eiland is weggedreven. Er zijn er nog genoeg om te ontdekken.",
    drifting: "Op weg naar {title}…",
    signInTitle: "Inloggen bij Driftlings",
    signIn: "Inloggen bij Driftlings",
  },
  fr: {
    by: "{title}, par {author}",
    island: "Une île Driftlings {world}.",
    worlds: { meadow: "dans la Prairie", crystal: "dans les Grottes de cristal", cloud: "sur la Mer de nuages", mushroom: "dans la Forêt aux champignons", cove: "dans la Crique de corail" },
    sky: "dans le ciel",
    gone: "Cette île est partie à la dérive. Il en reste plein d'autres à explorer.",
    drifting: "En route vers {title}…",
    signInTitle: "Connexion à Driftlings",
    signIn: "Se connecter à Driftlings",
  },
  de: {
    by: "{title}, von {author}",
    island: "Eine Driftlings-Insel {world}.",
    worlds: { meadow: "auf der Wiese", crystal: "in den Kristallhöhlen", cloud: "über dem Wolkenmeer", mushroom: "im Pilzwald", cove: "in der Korallenbucht" },
    sky: "am Himmel",
    gone: "Diese Insel ist davongetrieben. Es gibt noch viele andere zu entdecken.",
    drifting: "Unterwegs zu {title} …",
    signInTitle: "Bei Driftlings anmelden",
    signIn: "Bei Driftlings anmelden",
  },
};

/**
 * The visitor's language from an `Accept-Language` header ("nl-NL,nl;q=0.9,en;q=0.8"): the
 * best-weighted one we speak, else English.
 */
export function pageLang(header: string | null | undefined): PageLang {
  const wanted = (header ?? "")
    .split(",")
    .map((part, i) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { code: tag.trim().slice(0, 2).toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1, i };
    })
    .filter((w) => w.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const w of wanted) if ((PAGE_LANGS as readonly string[]).includes(w.code)) return w.code as PageLang;
  return "en";
}

/** A page's words in a language, with `{name}`s filled. */
export function pageWords(lang: PageLang) {
  const w = WORDS[lang];
  const fill = (text: string, vars: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
  return {
    by: (title: string, author: string) => fill(w.by, { title, author }),
    island: (world: string) => fill(w.island, { world: w.worlds[world] ?? w.sky }),
    gone: w.gone,
    /** Split round the title, so the title can go in a link. */
    drifting: w.drifting.split("{title}") as [string, string],
    signInTitle: w.signInTitle,
    signIn: w.signIn,
  };
}
