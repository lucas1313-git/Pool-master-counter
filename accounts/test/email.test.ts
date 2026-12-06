import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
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
    await sender.send(verificationEmail('a@example.com', 'Al', 'https://poolmastercounter.com/verify-email?token=t'));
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
    await sender.send(passwordResetEmail('b@example.com', null, 'https://poolmastercounter.com/reset-password?token=t'));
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
    await assert.rejects(sender.send(passwordResetEmail('b@example.com', null, 'https://x/reset-password?token=t')), /401/);
  });

  it('dev outbox keeps messages and finds the latest per address', async () => {
    const outbox = new OutboxSender({ print: false });
    await outbox.send(verificationEmail('c@example.com', null, 'https://x/verify-email?token=1'));
    await outbox.send(verificationEmail('c@example.com', null, 'https://x/verify-email?token=2'));
    assert.equal(outbox.latest('C@example.com', 'verify-email')?.link, 'https://x/verify-email?token=2');
  });
});

describe('message content', () => {
  it('escapes the name in HTML', () => {
    const m = verificationEmail('x@example.com', '<script>alert(1)</script>', 'https://poolmastercounter.com/verify-email?token=abc');
    assert.ok(!m.html.includes('<script>'));
    assert.match(m.html, /&#60;script&#62;/);
  });
  it('says how long links last', () => {
    assert.match(verificationEmail('x@example.com', null, 'l').text, /7 days/);
    assert.match(verificationEmail('x@example.com', null, 'l').text, /If you didn't create this account, ignore this email\./);
    assert.match(passwordResetEmail('x@example.com', null, 'l').text, /1 hour/);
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
