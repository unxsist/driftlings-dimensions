/** Sending mail (only magic links so far). Any provider with an HTTP API fits behind this. */
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** A name for logs ("console", "resend"). */
  readonly label: string;
  send(mail: Mail): Promise<void>;
}

/** The local dev sink: prints the mail (and so the magic link) to the console. */
export function consoleMailer(log: (line: string) => void = console.log): Mailer {
  return {
    label: "console",
    async send(m) {
      log(`\n✉  to ${m.to}: ${m.subject}\n${m.text}\n`);
    },
  };
}

/** Mail kept in a list (tests read the links back out of it). */
export function memoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return {
    label: "memory",
    sent,
    async send(m) {
      sent.push(m);
    },
  };
}

/** Resend's HTTP API (https://resend.com): a free tier, and only `fetch` needed. */
export function resendMailer(apiKey: string, from: string, fetcher: typeof fetch = fetch): Mailer {
  return {
    label: "resend",
    async send(m) {
      const res = await fetcher("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      });
      if (!res.ok) throw new Error(`resend: ${res.status} ${await res.text().catch(() => "")}`);
    },
  };
}

/** The magic-link letter. */
export function magicLinkMail(to: string, link: string, minutes: number): Mail {
  const subject = "Your Driftlings sign-in link";
  const text = `Hello from the Driftlings!\n\nOpen this link to sign in (it works once, for ${minutes} minutes):\n${link}\n\nIf you didn't ask for it, you can ignore this mail.`;
  const safe = link.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = `<p>Hello from the Driftlings!</p><p><a href="${safe}">Sign in to Driftlings</a></p><p>The link works once, for ${minutes} minutes. If you didn't ask for it, you can ignore this mail.</p>`;
  return { to, subject, text, html };
}
