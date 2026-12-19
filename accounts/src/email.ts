// Outgoing email (verification and password-reset links, and the spaces' short notices), behind one
// small interface so the provider can change without touching the routes.
//
//   cloudflare      Cloudflare Email Sending through the Worker binding env.EMAIL (production default
//                   on Workers once the domain is onboarded). No API key needed.
//   cloudflare-api  Cloudflare Email Sending REST API (for the Node runtime): CF_ACCOUNT_ID + CF_EMAIL_API_TOKEN.
//   resend          Resend's HTTP API: RESEND_API_KEY. A fallback if Cloudflare Email Sending isn't available.
//   log             Development outbox: keeps the last messages in memory and prints them, links
//                   included, to the console. Never in production (it prints the secret links).
//   (none)          Production without a provider: messages are dropped with a warning (no content logged).
import type { Config, EnvVars } from './config.ts';

export interface EmailMessage {
  kind:
    | 'verify-email'
    | 'reset-password'
    | 'manager-request'
    | 'space-invite'
    | 'invite-request'
    | 'passkey-added'
    | 'club-flags'
    | 'player-email-confirm'
    | 'player-email-notice'
    | 'starter-named'
    | 'club-waiting'
    // 🌙 the end of the evening (2026-12-09): a Club's night results, a player's own night, the daily digest of changes
    // to a player's record - src/nights.ts, src/record-changes.ts
    | 'night-results'
    | 'night-player'
    | 'record-digest';
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The link inside the message; kept separately so the dev outbox / tests can read it. */
  link: string;
}

export interface EmailSender {
  readonly provider: string;
  send(message: EmailMessage): Promise<void>;
}

type FetchFn = typeof fetch;

/** The part of Cloudflare's send_email binding we use (see Cloudflare Email Service "Workers API"). */
export interface CloudflareEmailBinding {
  send(message: {
    from: string | { email: string; name: string };
    to: string | string[];
    subject: string;
    text?: string;
    html?: string;
  }): Promise<{ messageId: string }>;
}

export class OutboxSender implements EmailSender {
  readonly provider = 'log';
  readonly messages: EmailMessage[] = [];
  private readonly print: boolean;
  constructor(options: { print?: boolean } = {}) {
    this.print = options.print ?? true;
  }
  async send(message: EmailMessage): Promise<void> {
    this.messages.push(message);
    if (this.messages.length > 100) this.messages.shift();
    if (this.print) {
      // Development only: prints the link so it can be opened locally.
      console.log(`[accounts:dev-outbox] to=${message.to} subject="${message.subject}"\n  ${message.link}`);
    }
  }
  /** The newest message sent to `to` (optionally of one kind). */
  latest(to: string, kind?: EmailMessage['kind']): EmailMessage | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m && m.to === to.toLowerCase() && (!kind || m.kind === kind)) return m;
    }
    return undefined;
  }
}

export class DisabledSender implements EmailSender {
  readonly provider = 'none';
  async send(message: EmailMessage): Promise<void> {
    console.warn(`[accounts] no email provider configured; a "${message.kind}" email was not sent`);
  }
}

export class CloudflareBindingSender implements EmailSender {
  readonly provider = 'cloudflare';
  private readonly binding: CloudflareEmailBinding;
  private readonly from: { email: string; name: string };
  constructor(binding: CloudflareEmailBinding, from: { email: string; name: string }) {
    this.binding = binding;
    this.from = from;
  }
  async send(message: EmailMessage): Promise<void> {
    await this.binding.send({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}

async function failIfNotOk(provider: string, response: Response): Promise<void> {
  if (response.ok) return;
  // Provider error bodies don't contain our secrets, but keep the log short anyway.
  const body = (await response.text().catch(() => '')).slice(0, 300);
  throw new Error(`${provider} email API answered ${response.status}: ${body}`);
}

export class CloudflareApiSender implements EmailSender {
  readonly provider = 'cloudflare-api';
  private readonly accountId: string;
  private readonly token: string;
  private readonly from: { email: string; name: string };
  private readonly fetchFn: FetchFn;
  constructor(accountId: string, token: string, from: { email: string; name: string }, fetchFn: FetchFn = fetch) {
    this.accountId = accountId;
    this.token = token;
    this.from = from;
    this.fetchFn = fetchFn;
  }
  async send(message: EmailMessage): Promise<void> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.accountId)}/email/sending/send`;
    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: { address: this.from.email, name: this.from.name },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    await failIfNotOk('Cloudflare', response);
  }
}

export class ResendSender implements EmailSender {
  readonly provider = 'resend';
  private readonly apiKey: string;
  private readonly from: { email: string; name: string };
  private readonly fetchFn: FetchFn;
  constructor(apiKey: string, from: { email: string; name: string }, fetchFn: FetchFn = fetch) {
    this.apiKey = apiKey;
    this.from = from;
    this.fetchFn = fetchFn;
  }
  async send(message: EmailMessage): Promise<void> {
    const response = await this.fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: `${this.from.name} <${this.from.email}>`,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    await failIfNotOk('Resend', response);
  }
}

function env(envVars: EnvVars, name: string): string | null {
  const v = envVars[name];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** Picks the sender from EMAIL_PROVIDER, or from what is configured when it isn't set. */
export function selectEmailSender(
  envVars: EnvVars,
  config: Config,
  binding?: CloudflareEmailBinding | null,
  devOutbox?: OutboxSender,
): EmailSender {
  const from = { email: config.emailFrom, name: config.emailFromName };
  const wanted = env(envVars, 'EMAIL_PROVIDER')?.toLowerCase() ?? null;
  const accountId = env(envVars, 'CF_ACCOUNT_ID');
  const cfToken = env(envVars, 'CF_EMAIL_API_TOKEN');
  const resendKey = env(envVars, 'RESEND_API_KEY');

  const outbox = () => devOutbox ?? new OutboxSender();
  const choice = wanted ?? (config.dev ? 'log' : binding ? 'cloudflare' : accountId && cfToken ? 'cloudflare-api' : resendKey ? 'resend' : 'none');

  switch (choice) {
    case 'cloudflare':
      if (binding) return new CloudflareBindingSender(binding, from);
      break;
    case 'cloudflare-api':
      if (accountId && cfToken) return new CloudflareApiSender(accountId, cfToken, from);
      break;
    case 'resend':
      if (resendKey) return new ResendSender(resendKey, from);
      break;
    case 'log':
      if (config.dev) return outbox();
      console.error('[accounts] EMAIL_PROVIDER=log is only allowed in development; emails are disabled');
      return new DisabledSender();
    case 'none':
      return new DisabledSender();
  }
  console.error(`[accounts] EMAIL_PROVIDER "${choice}" is not configured completely; emails are disabled`);
  return new DisabledSender();
}

// ---------------------------------------------------------------------------------------------
// Messages

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/**
 * The app's logo - the little rooster - for an email's title (2026-12-16, the owner: "In the management emails, the
 * email title should have the little logo rooster"): the site's own icon, from the site the email's link goes to
 * (a picture in an email has to be fetched from somewhere; a mail app that shows no pictures shows the title alone).
 * No logo when the link isn't an https one (a development link, say): nothing fetched from anywhere else.
 */
function logoFor(link: string): string {
  let origin = '';
  try {
    const u = new URL(link);
    if (u.protocol === 'https:') origin = u.origin;
  } catch {
    origin = '';
  }
  if (!origin) return '';
  return `<td style="padding:0 12px 0 0;vertical-align:middle"><img src="${escapeHtml(origin)}/icons/icon-192.png" width="40" height="40" alt="" style="display:block;border:0;border-radius:50%"></td>`;
}

function layout(title: string, greeting: string, lines: string[], button: string, link: string, after: string): string {
  const paragraphs = lines.map((l) => `<p style="margin:0 0 16px">${escapeHtml(l)}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;border-collapse:collapse"><tr>${logoFor(link)}<td style="vertical-align:middle"><h1 style="font-size:20px;margin:0">${escapeHtml(title)}</h1></td></tr></table>
<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>${paragraphs}
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#0b6e4f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${escapeHtml(button)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#555">If the button doesn't work, copy this link into your browser:<br><span style="word-break:break-all">${escapeHtml(link)}</span></p>
<p style="margin:0;font-size:13px;color:#555">${escapeHtml(after)}</p>
</div></body></html>`;
}

// No name in the greeting: the name is whatever was typed at sign-up, and anyone can sign up with someone
// else's address - the name would be text of their choosing in an email from our domain to that address
// ("Hi URGENT: your card is billed $499 - call ...,"). Security review 2026-12-06.
const GREETING = 'Hi,';

export function verificationEmail(to: string, link: string): EmailMessage {
  const title = 'Confirm your email';
  const lines = [
    'Thanks for creating a Pool Master Counter account. Please confirm this is your email address - then you can sign in.',
  ];
  // (the page the link opens asks for a click before it confirms anything: a mail scanner opening the
  // link confirms nothing; confirming never signs in - whoever signed up may not be the address's owner)
  const after = "This link works for 7 days. If you didn't create this account, ignore this email.";
  return {
    kind: 'verify-email',
    to,
    subject: 'Confirm your email for Pool Master Counter',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nConfirm your email:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Confirm my email', link, after),
    link,
  };
}

export function passwordResetEmail(to: string, link: string): EmailMessage {
  const title = 'Reset your password';
  const lines = ['Someone (hopefully you) asked to reset the password of your Pool Master Counter account.'];
  const after =
    "This link works for 1 hour and only once. If you didn't ask for it, ignore this email - your password stays the same.";
  return {
    kind: 'reset-password',
    to,
    subject: 'Reset your Pool Master Counter password',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nChoose a new password:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Choose a new password', link, after),
    link,
  };
}

// The spaces' notices (the pages call a space a Club - the owner, 2026-12-07; it was "session"). On purpose they carry no token and no text a user typed (no
// session name, no requester or inviter name): anyone can create a session with any name and make these
// go out from our address, so a name could be a phishing line. They only say where to look.

/**
 * "Hello Zoe," - the recipient's OWN account name, only when the address already has a confirmed account (the name was
 * typed by whoever owns the address, never by a third party - 2026-12-09, the signed-in night test: "Greet by name");
 * otherwise "Hello,". The caller passes null for anyone else. What can't be in a greeting is taken out (control, bidi
 * and invisible characters), and it's cut at 60 characters.
 */
export function greeting(ownName: string | null | undefined): string {
  const name =
    typeof ownName === 'string'
      ? Array.from(
          ownName
            .normalize('NFC')
            .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '')
            .replace(/\s+/g, ' ')
            .trim(),
        )
          .slice(0, 60)
          .join('')
          .trim()
      : '';
  return name ? `Hello ${name},` : 'Hello,';
}

/** "Club № C-000042" - the Club's number, made by the server (never its name: anyone can name a Club anything). */
function clubNumber(serial: string | null): string {
  return serial ? `Club № ${serial}` : 'a Club';
}

/** A role in the server's own words (2026-12-09, the signed-in night test: "invitations say nothing: no role"). */
const ROLE_WORDS: Readonly<Record<'player' | 'starter' | 'manager', string>> = {
  player: "as a player: you'll follow its board, its games and its Leaderboard",
  starter: "as a 🎱 game starter: you'll start and score its games",
  manager: "as a manager: you'll help run it - its players, invitations and games",
};

/**
 * "A manager request is waiting" - and, since 2026-12-09, "a game starter request" (kind 'starter': a player asked to
 * start and score the Club's games; the owner hears of it, its managers may answer it too). Its Club's number, the role
 * asked for, the way to the management page; the recipient greeted by their own account name.
 */
export function managerRequestEmail(
  to: string,
  link: string,
  asSiteManager: boolean,
  o: { serial?: string | null; kind?: 'manager' | 'starter'; ownName?: string | null } = {},
): EmailMessage {
  const starter = o.kind === 'starter';
  const club = clubNumber(o.serial ?? null);
  const title = starter ? 'A game starter request is waiting' : 'A manager request is waiting';
  const wants = starter ? 'to become a 🎱 game starter: someone who starts and scores its games' : 'to become a manager';
  const lines = [
    asSiteManager
      ? `A member of ${club} on Pool Master Counter asked ${wants}. As a super manager, you can approve or deny it.`
      : `A member of your ${club} on Pool Master Counter asked ${wants}. You can approve or deny it${starter ? ' - so can its managers' : ''}.`,
    'Sign in and open the management page to see who it is: the request waits under "Waiting for an answer" on the Club\'s page.',
  ];
  const after = "If you don't recognise the request, deny it - nothing changes until someone approves it.";
  const hello = greeting(o.ownName);
  return {
    kind: 'manager-request',
    to,
    subject: `${title} (${club}) - Pool Master Counter`,
    text: `${hello}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, hello, lines, 'Open the management page', link, after),
    link,
  };
}

/**
 * "You're invited to a Club" (2026-12-09, the signed-in night test: every invitation read "Someone invited this email
 * address to a Club…", and "you are in the Club then" even for a manager, who must press Accept). Now: the Club's number,
 * the role in the server's words, who invited (their role there: "the owner of", "a manager of", a super manager - never
 * their name, which they typed themselves), and what to do - a player is in as soon as they sign in; a game starter or
 * a manager presses Accept on Manage Clubs. The recipient is greeted by their own account name when the address has a
 * confirmed account. Still no text a third party typed: no Club name, no inviter name (the anti-phishing rule above).
 */
export function spaceInviteEmail(
  to: string,
  link: string,
  o: { serial?: string | null; role?: 'player' | 'starter' | 'manager'; by?: 'owner' | 'manager' | 'super'; ownName?: string | null } = {},
): EmailMessage {
  const role = o.role ?? 'player';
  const club = clubNumber(o.serial ?? null);
  const title = `You're invited to ${club}`;
  const invited =
    o.by === 'owner' || o.by === 'manager'
      ? `${o.by === 'owner' ? 'The owner' : 'A manager'} of ${club} on Pool Master Counter (a pool scoreboard) invited this email address to join it, ${ROLE_WORDS[role]}.`
      : `${o.by === 'super' ? 'A super manager of Pool Master Counter' : 'Someone'} invited this email address to ${club} on Pool Master Counter (a pool scoreboard), ${ROLE_WORDS[role]}.`;
  const todo =
    role === 'player'
      ? "Sign in - or create an account - with this address and confirm it: you're in as soon as you sign in. Manage Clubs shows it, and you can leave it there."
      : 'Sign in - or create an account - with this address and confirm it, then press Accept under "Invitations for you" on Manage Clubs. Nothing changes until you accept.';
  const lines = [invited, todo];
  const after = "If you weren't expecting this, ignore this email: nothing happens unless you sign in with this address. This invitation works for 14 days.";
  const hello = greeting(o.ownName);
  return {
    kind: 'space-invite',
    to,
    subject: `${title} - Pool Master Counter`,
    text: `${hello}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, hello, lines, 'Open Manage Clubs', link, after),
    link,
  };
}

/**
 * "Add me to one of your sessions" (2026-12-07): to a session owner or manager, with a one-time link that opens
 * the request on /manage. No text from anyone else: who asks (their confirmed address), the player name they typed
 * and the session names are shown on the page, after signing in, never in the email. (Security review 2026-12-07,
 * finding 4: the requester's address was in it - an address is text its owner picks, e.g.
 * "refund-of-499.call-1-800-555-0199@billing-desk.example", and anyone can send this to any Club manager.)
 * Opening the link changes nothing (mail scanners open links): the manager signs in and clicks Add or Decline.
 */
export function inviteRequestEmail(to: string, link: string): EmailMessage {
  const title = 'A player asks to join your Club';
  const lines = [
    'Someone asks you to add them as a player to one of your Pool Master Counter Clubs.',
    'Open the link and sign in: you see who it is and the name they asked for, choose the Club, and add them in one click - or decline.',
  ];
  const after = "This link works for 14 days and only once. If you don't know who it is, decline or ignore this email: nothing changes unless you add them.";
  return {
    kind: 'invite-request',
    to,
    subject: 'A player asks to join your Club - Pool Master Counter',
    text: `Hi,\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, 'Hi,', lines, 'See the request', link, after),
    link,
  };
}

/**
 * 🔑 "A passkey was added to your account" (2026-12-08): a passkey keeps working after a password change or reset, so
 * one added by someone else - signed in as you, with your password - would be a way back in. This tells the
 * address's owner at once, and where to remove it. No name (the passkey's name is typed text) and no token: the link
 * is just the account page, which needs signing in.
 */
export function passkeyAddedEmail(to: string, link: string): EmailMessage {
  const title = 'A passkey was added to your account';
  const lines = [
    'A passkey was just added to your Pool Master Counter account. It signs in with Face ID, Touch ID, your device\'s PIN or a security key - no password.',
    "If you added it, there's nothing to do.",
  ];
  const after = "If you didn't add it, someone else may know your password: open your account page, remove the passkey, then change your password.";
  return {
    kind: 'passkey-added',
    to,
    subject: 'A passkey was added to your Pool Master Counter account',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nYour account page:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Open my account page', link, after),
    link,
  };
}

/**
 * 🔐 "Confirm this email for a player" (2026-12-09, the signed-in night test: a manager changed a player's email to his
 * own sock puppet's address and took over her history): a player's new email counts only once its owner opens this
 * link and confirms (verify-email?for=player). No text a user typed - no player name, no Club name, no manager -
 * only the Club's number (a serial the server makes): anyone can type any address as a player's.
 */
export function playerEmailConfirmEmail(to: string, link: string, serial: string | null): EmailMessage {
  const title = 'Confirm this email for a player';
  const lines = [
    `A manager of a Pool Master Counter Club${serial ? ` (№ ${serial})` : ''} entered this address as a player's email.`,
    "If it's yours and you play there, confirm it: the Club then reaches you at this address. Nothing changes until you confirm.",
  ];
  const after = "This link works for 3 days and only once. If you don't play in that Club, ignore this email: the address won't be used.";
  return {
    kind: 'player-email-confirm',
    to,
    subject: 'Confirm your email for a Pool Master Counter Club',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nConfirm this email:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Confirm this email', link, after),
    link,
  };
}

/**
 * 🔐 "Your player's email is being changed" - to the address a player had, when a manager changes or removes it
 * (2026-12-09): someone moving a player's email to an address of their own is told to its rightful owner first. No
 * token and no typed text (not the new address either): the Club's number only. `removed`: the email was taken away.
 */
export function playerEmailNoticeEmail(to: string, link: string, serial: string | null, removed: boolean): EmailMessage {
  const title = removed ? 'Your email was removed from a player' : "Your player's email is being changed";
  const club = `a Pool Master Counter Club${serial ? ` (№ ${serial})` : ''}`;
  const lines = removed
    ? [`A manager of ${club} removed this address from your player there.`]
    : [`A manager of ${club} asked to change your player's email from this address to another one.`, 'The new address counts only once its owner confirms it.'];
  const after = "If this isn't right, tell the Club's owner. If you don't play in that Club, ignore this email.";
  return {
    kind: 'player-email-notice',
    to,
    subject: removed ? 'Your email was removed from a player - Pool Master Counter' : "Your player's email is being changed - Pool Master Counter",
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nPool Master Counter:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Open Pool Master Counter', link, after),
    link,
  };
}

/** 🚩 The flags in the daily email's words (src/club-flags.ts; a code without words here is said as its code). */
const FLAG_WORDS: Readonly<Record<string, string>> = {
  no_contacts: 'no contact details',
  burst: 'many games an hour per table',
  one_winner: 'one player wins almost everything',
  isolated: 'nobody plays anywhere else',
  new_busy: 'new and very busy',
  backup_merged: 'a backup merged',
  voids_of_others: "games taken back by someone who didn't record them",
  identity_changes: 'players merged or contact details changed',
  starter_new_names: 'a game starter added more than 5 new names in one night',
  // (2026-12-09, the end of the evening: "🚩 This is wrong" on a line of "Changes to my record" - src/record-changes.ts)
  player_disputes: 'a player says a change to their record is wrong',
};

/**
 * 🚩 "New flags on Clubs" (2026-12-09, the signed-in night test - the owner: "email every super manager once a day when
 * a 🚩 flag is new"): to every super manager, at most once a day, the Clubs whose flags are new since the last one. A
 * Club only by its number (C-000123) and each flag in our own words - never a Club's name, a person's name or anything
 * else someone typed: anyone can make a Club called anything and make this go out. The link is just the admin page.
 */
export function clubFlagsEmail(to: string, link: string, clubs: Array<{ serial: string | null; flags: string[] }>): EmailMessage {
  const title = 'New 🚩 flags on Clubs';
  const shown = clubs.slice(0, 40);
  const lines = [
    clubs.length === 1 ? 'A Club has a new 🚩 flag since the last email:' : `${clubs.length} Clubs have new 🚩 flags since the last email:`,
    ...shown.map((c) => {
      const words = c.flags.map((f) => (Object.prototype.hasOwnProperty.call(FLAG_WORDS, f) ? FLAG_WORDS[f]! : f.replace(/[^a-z0-9_]/g, '')));
      return `Club № ${c.serial ?? '(no number)'}: ${words.join('; ')}.`;
    }),
    ...(clubs.length > shown.length ? [`And ${clubs.length - shown.length} more Clubs.`] : []),
    'Sign in and open 🛡 Site admin to see who is behind each flag, and mark the ones you looked at.',
  ];
  const after = 'You get this as a super manager of Pool Master Counter, at most once a day, only when a flag is new.';
  return {
    kind: 'club-flags',
    to,
    subject: 'New 🚩 flags on Pool Master Counter Clubs',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Open 🛡 Site admin', link, after),
    link,
  };
}

/**
 * 🎱 "A manager named a game starter in your Club" (2026-12-09, the signed-in night test: a manager could invite
 * sock-puppet game starters - who score the Club's games). To the Club's owner, each time a manager (not the owner, not
 * a super manager) invites someone as a game starter, makes a player one, or lets someone in as one. Only what we made:
 * the Club's number (C-000123, never its name - anyone can name a Club anything), the role and the management page;
 * who it is shows there, after signing in.
 */
export function starterNamedEmail(to: string, link: string, serial: string | null): EmailMessage {
  const title = 'A game starter was named in your Club';
  const club = serial ? `your Pool Master Counter Club № ${serial}` : 'one of your Pool Master Counter Clubs';
  const lines = [
    `A manager of ${club} named a 🎱 game starter: someone who starts and scores its games.`,
    'Sign in and open the management page to see who it is. As the owner, you can change their role or remove them there.',
  ];
  const after = "If you didn't expect it, check the Club's members and its activity on the management page.";
  return {
    kind: 'starter-named',
    to,
    subject: 'A game starter was named in your Club - Pool Master Counter',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Open the management page', link, after),
    link,
  };
}

/**
 * ⏳ "A new Club is waiting for your approval" (2026-12-09, the signed-in night test: nobody alerted the super admin). To
 * every super manager whose rights are on, once, when a Club is created whose games wait for approval
 * (NEW_CLUB_RATINGS "approval"). Its number only (never its name or its owner's - typed text), and the way to 🌐 All
 * Clubs on the management page, where it's approved or left out.
 */
export function clubWaitingEmail(to: string, link: string, serial: string | null): EmailMessage {
  const title = 'A new Club is waiting for your approval';
  const lines = [
    `A new Club${serial ? ` (№ ${serial})` : ''} was created on Pool Master Counter. Its games don't count for ratings until a super manager approves it.`,
    'Sign in and open All Clubs on the management page to see it, then approve it or leave it out of the ratings.',
  ];
  const after = 'Nothing counts for ratings until someone approves it.';
  return {
    kind: 'club-waiting',
    to,
    subject: 'A new Club is waiting for your approval - Pool Master Counter',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'Open All Clubs', link, after),
    link,
  };
}

// ---- 🌙 the end of the evening (2026-12-09, the signed-in night test: End night closed nothing and the server never
// emailed results - the owner's D1.2, D3.2, D4) ----
// Only numbers the server counted, the Club's number and links: never a Club's name, a player's or a manager's name,
// a reason someone typed - anyone can make a Club called anything, and these go to real players' addresses. The names
// are on the signed-in pages the links open.

/** A pool day as the sessions keep it ("2026-12-08") - or nothing when it isn't one (never anything typed). */
function dayText(day: string | null): string {
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}
function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What a player did in one night, as the server counted it (src/nights.ts nightPlayers). */
export interface NightNumbers {
  games: number;
  wins: number;
  losses: number;
  racesWon: number;
  ratingBefore: number | null;
  ratingAfter: number | null;
  bestStreak: number;
}

/** "7 games, 4 won - 3 lost, 1 race won, rating 412 → 431, best streak 3" */
export function nightNumbersText(n: NightNumbers): string {
  const parts = [`${plural(n.games, 'game', 'games')}, ${n.wins} won - ${n.losses} lost`];
  if (n.racesWon > 0) parts.push(plural(n.racesWon, 'race won', 'races won'));
  if (n.ratingBefore !== null && n.ratingAfter !== null) parts.push(`rating ${Math.round(n.ratingBefore)} → ${Math.round(n.ratingAfter)}`);
  if (n.bestStreak > 1) parts.push(`best streak ${n.bestStreak}`);
  return parts.join(', ');
}

/**
 * 📧 "Email the night's results" (D1.2): a Club's night, to its players who get it (🔔 report) - the night's own counts
 * and, for someone who played, theirs. The link opens the night on the management page (a member of the Club), or the
 * player's own last night on their account page.
 */
export function nightResultsEmail(
  to: string,
  link: string,
  night: { serial: string | null; day: string | null; games: number; players: number; mine: NightNumbers | null },
): EmailMessage {
  const club = `Club № ${night.serial ?? '(no number)'}`;
  const day = dayText(night.day);
  const title = `The night's results at ${club}`;
  const lines = [
    `The night${day ? ` of ${day}` : ''} at ${club} is in: ${plural(night.games, 'game', 'games')}, ${plural(night.players, 'player', 'players')}.`,
    ...(night.mine ? [`Your night: ${nightNumbersText(night.mine)}.`] : []),
    'Sign in to see every game and the standings.',
  ];
  const after = "You get this because you play in this Club and its results come by email: turn it off on your account page, or ask the Club's owner.";
  return {
    kind: 'night-results',
    to,
    subject: `The night's results at ${club} - Pool Master Counter`,
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nSee the results:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'See the results', link, after),
    link,
  };
}

/**
 * 🌙 "Your night at Club № C-000001" (D3.2): to a player linked to an account, once a night, when the Club's night ends
 * (🌙 Close the night, or the 5 a.m. boundary). Their numbers only; the opt-out on their account page.
 */
export function nightPlayerEmail(to: string, link: string, optOut: string, night: { serial: string | null; day: string | null } & NightNumbers): EmailMessage {
  const club = `Club № ${night.serial ?? '(no number)'}`;
  const day = dayText(night.day);
  const title = `Your night at ${club}`;
  const lines = [`Your night at ${club}${day ? ` (${day})` : ''}: ${nightNumbersText(night)}.`];
  const after = `We send this after each night you play. Turn it off on your account page: ${optOut}`;
  return {
    kind: 'night-player',
    to,
    subject: `Your night at ${club} - Pool Master Counter`,
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\nSee it:\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'See my night', link, after),
    link,
  };
}

/**
 * "Changes to your record" (D4): once a day at most, what changed on the player's record since the last one - counts in
 * our own words and the Clubs' numbers. Who did it, and "🚩 This is wrong", on the account page.
 */
export function recordDigestEmail(to: string, link: string, digest: { counts: string[]; serials: string[] }): EmailMessage {
  const title = 'Changes to your record';
  const clubs = digest.serials.slice(0, 20);
  const lines = [
    `Since the last email: ${digest.counts.join(', ')}${clubs.length ? ` - in ${clubs.length === 1 ? 'Club' : 'Clubs'} № ${clubs.join(', ')}` : ''}.`,
    "Sign in to see each change and who made it. If one isn't right, press 🚩 This is wrong.",
  ];
  const after = 'You get this at most once a day, only when something changed. Turn it off on your account page.';
  return {
    kind: 'record-digest',
    to,
    subject: 'Changes to your record - Pool Master Counter',
    text: `${GREETING}\n\n${lines.join('\n\n')}\n\n${link}\n\n${after}\n\nPool Master Counter`,
    html: layout(title, GREETING, lines, 'See the changes', link, after),
    link,
  };
}
