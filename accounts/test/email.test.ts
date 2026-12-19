import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig, turnstileHostnames } from '../src/config.ts';
import {
  CloudflareApiSender,
  CloudflareBindingSender,
  OutboxSender,
  passwordResetEmail,
  selectEmailSender,
  verificationEmail,
  type CloudflareEmailBinding,
} from '../src/email.ts';
import { createTurnstileVerifier, SITEVERIFY_TIMEOUT_MS } from '../src/turnstile.ts';
import { GOOD_PASSWORD, Harness } from './helpers.ts';

const binding: CloudflareEmailBinding = { send: async () => ({ messageId: 'x' }) };

describe('choosing the email sender', () => {
  const prod = loadConfig({});
  const dev = loadConfig({ ENVIRONMENT: 'development' });

  it('uses the dev outbox in development', () => {
    assert.equal(selectEmailSender({}, dev, binding).provider, 'log');
  });
  it('uses the Cloudflare binding in production when it is there', () => {
    assert.equal(selectEmailSender({}, prod, binding).provider, 'cloudflare');
  });
  it('uses the Cloudflare REST API with an account id and token', () => {
    assert.equal(selectEmailSender({ CF_ACCOUNT_ID: 'acc', CF_EMAIL_API_TOKEN: 'tok' }, prod).provider, 'cloudflare-api');
  });
  it('uses Resend with an API key', () => {
    assert.equal(selectEmailSender({ RESEND_API_KEY: 're_x' }, prod).provider, 'resend');
  });
  it('is disabled in production with nothing configured, or when asked for the log outbox', () => {
    assert.equal(selectEmailSender({}, prod).provider, 'none');
    assert.equal(selectEmailSender({ EMAIL_PROVIDER: 'log' }, prod).provider, 'none');
  });
  it('honours EMAIL_PROVIDER', () => {
    assert.equal(selectEmailSender({ EMAIL_PROVIDER: 'cloudflare' }, dev, binding).provider, 'cloudflare');
  });
});

describe('senders', () => {
  it('Cloudflare binding: from, to, subject, text and html', async () => {
    let sent: any = null;
    const sender = new CloudflareBindingSender(
      { send: async (m) => ((sent = m), { messageId: '1' }) },
      { email: 'no-reply@poolmastercounter.com', name: 'Pool Master Counter' },
    );
    await sender.send(verificationEmail('a@example.com', 'https://poolmastercounter.com/verify-email?token=t'));
    assert.deepEqual(sent.from, { email: 'no-reply@poolmastercounter.com', name: 'Pool Master Counter' });
    assert.equal(sent.to, 'a@example.com');
    assert.match(sent.subject, /Confirm your email/);
    assert.match(sent.text, /verify-email\?token=t/);
    assert.match(sent.html, /verify-email\?token=t/);
  });

  it('Cloudflare REST API: endpoint, bearer token and body', async () => {
    let call: { url: string; init: RequestInit } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      call = { url, init };
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as unknown as typeof fetch;
    const sender = new CloudflareApiSender('acc123', 'tok', { email: 'no-reply@poolmastercounter.com', name: 'PMC' }, fakeFetch);
    await sender.send(passwordResetEmail('b@example.com', 'https://poolmastercounter.com/reset-password?token=t'));
    assert.ok(call);
    const { url, init } = call as { url: string; init: RequestInit };
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/acc123/email/sending/send');
    assert.equal((init.headers as Record<string, string>).authorization, 'Bearer tok');
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.from, { address: 'no-reply@poolmastercounter.com', name: 'PMC' });
    assert.equal(body.to, 'b@example.com');
    assert.match(body.text, /reset-password\?token=t/);
  });

  it('Cloudflare REST API: a failed answer throws', async () => {
    const fakeFetch = (async () => new Response('{"success":false}', { status: 401 })) as unknown as typeof fetch;
    const sender = new CloudflareApiSender('acc', 'bad', { email: 'x@poolmastercounter.com', name: 'PMC' }, fakeFetch);
    await assert.rejects(sender.send(passwordResetEmail('b@example.com', 'https://x/reset-password?token=t')), /401/);
  });

  it('dev outbox keeps messages and finds the latest per address', async () => {
    const outbox = new OutboxSender({ print: false });
    await outbox.send(verificationEmail('c@example.com', 'https://x/verify-email?token=1'));
    await outbox.send(verificationEmail('c@example.com', 'https://x/verify-email?token=2'));
    assert.equal(outbox.latest('C@example.com', 'verify-email')?.link, 'https://x/verify-email?token=2');
  });
});

describe('message content', () => {
  it('escapes the link in HTML', () => {
    const m = verificationEmail('x@example.com', 'https://poolmastercounter.com/verify-email?token=abc&x="<script>');
    assert.ok(!m.html.includes('<script>'));
    assert.match(m.html, /&#60;script&#62;/);
  });

  // Security review 2026-12-06: anyone can sign up with someone else's address, and the name typed at
  // sign-up went into the greeting - text of the sender's choosing, from our domain, to any address.
  // (2026-12-16, the owner: "the email title should have the little logo rooster")
  it('puts the rooster logo beside the title, from the site the link goes to', () => {
    const m = verificationEmail('a@example.com', 'https://poolmastercounter.com/verify-email?token=abc');
    assert.match(m.html, /<img src="https:\/\/poolmastercounter\.com\/icons\/icon-192\.png" width="40" height="40" alt=""/);
    assert.match(m.html, /<img [^>]*><\/td><td[^>]*><h1[^>]*>Confirm your email<\/h1>/);
    assert.equal((m.html.match(/<img /g) ?? []).length, 1);
    assert.doesNotMatch(m.text, /icon-192/);
  });
  it('leaves the logo out when the link is not an https one, and never fetches from another site than the link\'s', () => {
    assert.doesNotMatch(verificationEmail('a@example.com', 'http://localhost:4901/verify-email?token=abc').html, /<img /);
    const odd = passwordResetEmail('a@example.com', 'https://example.org/reset-password?token="><script>');
    assert.match(odd.html, /<img src="https:\/\/example\.org\/icons\/icon-192\.png"/);
    assert.doesNotMatch(odd.html, /<script>/);
  });
  it('never puts the name typed at sign-up into the confirmation or reset email', async () => {
    const h = new Harness();
    try {
      const lure = 'URGENT your card is billed 499 today - cancel at pmc-refunds.example';
      await h.signup('target@example.com', GOOD_PASSWORD, lure);
      await h.client().post('/email/resend', { email: 'target@example.com' });
      await h.client().post('/password/forgot', { email: 'target@example.com' });
      await h.settle();
      const sent = h.outbox.messages.filter((m) => m.to === 'target@example.com');
      assert.deepEqual(sent.map((m) => m.kind).sort(), ['reset-password', 'verify-email', 'verify-email']);
      for (const m of sent) {
        for (const part of [m.subject, m.text, m.html]) {
          assert.ok(!part.includes('pmc-refunds') && !part.includes('URGENT'), `${m.kind} carries the typed name`);
        }
        assert.match(m.text, /^Hi,\n/);
      }
    } finally {
      h.close();
    }
  });
  it('says how long links last', () => {
    assert.match(verificationEmail('x@example.com', 'l').text, /7 days/);
    assert.match(verificationEmail('x@example.com', 'l').text, /If you didn't create this account, ignore this email\./);
    assert.match(passwordResetEmail('x@example.com', 'l').text, /1 hour/);
  });
});

describe('Turnstile siteverify', () => {
  it('posts secret, response and remoteip, and reads success', async () => {
    let form: FormData | null = null;
    let target = '';
    const fakeFetch = (async (url: string, init: RequestInit) => {
      target = url;
      form = init.body as FormData;
      return new Response(JSON.stringify({ success: form.get('response') === 'ok' }), { status: 200 });
    }) as unknown as typeof fetch;
    const verify = createTurnstileVerifier('the-secret', fakeFetch);
    assert.equal(await verify('ok', '192.0.2.1'), true);
    assert.equal(target, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const sent = form as unknown as FormData;
    assert.equal(sent.get('secret'), 'the-secret');
    assert.equal(sent.get('remoteip'), '192.0.2.1');
    assert.equal(await verify('nope', null), false);
  });

  // Security review 2026-12-06: siteverify says where the check was solved; a token solved on another
  // site with our site key (a copy of our page, a widened hostname list) must not count.
  it('accepts only a check solved on our own site (siteverify hostname), in production', async () => {
    const answering = (answer: Record<string, unknown>) =>
      (async () => new Response(JSON.stringify(answer), { status: 200 })) as unknown as typeof fetch;
    const hosts = turnstileHostnames(loadConfig({}));
    assert.deepEqual(hosts, ['poolmastercounter.com']);
    const ours = createTurnstileVerifier('s', answering({ success: true, hostname: 'poolmastercounter.com' }), 1000, hosts);
    assert.equal(await ours('tok', null), true);
    const cased = createTurnstileVerifier('s', answering({ success: true, hostname: 'PoolMasterCounter.com' }), 1000, hosts);
    assert.equal(await cased('tok', null), true);
    const elsewhere = createTurnstileVerifier('s', answering({ success: true, hostname: 'evil.example' }), 1000, hosts);
    assert.equal(await elsewhere('tok', null), false);
    const unsaid = createTurnstileVerifier('s', answering({ success: true }), 1000, hosts);
    assert.equal(await unsaid('tok', null), false);
    // development (Cloudflare's test keys answer "example.com"): any site
    assert.deepEqual(turnstileHostnames(loadConfig({ ENVIRONMENT: 'development' })), []);
    const dev = createTurnstileVerifier('s', answering({ success: true, hostname: 'example.com' }), 1000, []);
    assert.equal(await dev('tok', null), true);
    assert.deepEqual(turnstileHostnames(loadConfig({ ALLOWED_ORIGINS: 'https://poolmastercounter.com, https://www.poolmastercounter.com' })), [
      'poolmastercounter.com',
      'www.poolmastercounter.com',
    ]);
  });

  it('fails closed on network errors, bad status or empty tokens', async () => {
    const throwing = createTurnstileVerifier('s', (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch);
    const original = console.error;
    console.error = () => {};
    try {
      assert.equal(await throwing('tok', null), false);
    } finally {
      console.error = original;
    }
    const bad = createTurnstileVerifier('s', (async () => new Response('', { status: 500 })) as unknown as typeof fetch);
    assert.equal(await bad('tok', null), false);
    assert.equal(await bad('', null), false);
  });

  it('gives up (fails closed) when siteverify does not answer in time', async () => {
    // Like fetch: never answers, but rejects when its signal fires.
    const hanging = ((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
    assert.equal(SITEVERIFY_TIMEOUT_MS, 10_000);
    const verify = createTurnstileVerifier('s', hanging, 30);
    const original = console.error;
    console.error = () => {};
    try {
      const started = Date.now();
      assert.equal(await verify('tok', null), false);
      assert.ok(Date.now() - started < 2000);
    } finally {
      console.error = original;
    }
  });
});
