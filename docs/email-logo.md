# The rooster beside the app's emails in the inbox list

The owner, 2026-12-16: "I need it in the list of emails on the left like a marketing logo."

That picture - the round one a mail app shows beside each message in its list - is **not part of the email**. Each
mail provider takes it from what the *sending domain* (`poolmastercounter.com`, the `EMAIL_FROM` of
`accounts/wrangler.jsonc`) has registered with it. Nothing in the message's HTML can put it there; the logo inside the
message (beside its title, `accounts/src/email.ts`) is a different thing.

What the repository provides:

| File | Served at | For |
|---|---|---|
| `icons/bimi-logo.svg` | `https://poolmastercounter.com/icons/bimi-logo.svg` | BIMI (Gmail, Yahoo, Fastmail, Apple Mail's BIMI): SVG Tiny PS, square, checked by `tests/unit/bimi-logo.test.js` |
| `icons/brand-logo-1024.png` | `https://poolmastercounter.com/icons/brand-logo-1024.png` | Apple's Branded Mail and anywhere that wants a picture: 1024 x 1024 |

What only the domain's owner can do, by provider:

## 1. First, for all of them: DMARC

Every route below needs the domain's mail to pass DMARC, signed with DKIM (Cloudflare Email Sending does the
signing). In Cloudflare's DNS for `poolmastercounter.com`, the TXT record `_dmarc` has to enforce:

```
_dmarc.poolmastercounter.com   TXT   v=DMARC1; p=quarantine; pct=100; rua=mailto:<an address you read>
```

`p=quarantine` or `p=reject` - not `p=none`. If the record is `p=none` today, read a week of its reports first: once
it enforces, mail that fails the check goes to spam.

## 2. Apple Mail (iPhone, iPad, Mac) - free

Apple's **Branded Mail**, in Apple Business Connect (businessconnect.apple.com): register the business, add the
domain (Apple gives a DNS record to prove it's yours - 14 days to add it), upload the logo
(`icons/brand-logo-1024.png`), wait for Apple's review (up to 7 business days). The logo has to be yours. No
trademark or certificate asked.

## 3. Yahoo, AOL, Fastmail and others - free

One more DNS record, pointing at the SVG:

```
default._bimi.poolmastercounter.com   TXT   v=BIMI1; l=https://poolmastercounter.com/icons/bimi-logo.svg;
```

## 4. Gmail

Gmail shows a BIMI logo only with a certificate for it, named in the same record (`a=https://…/the-certificate.pem`):

- a **VMC** (Verified Mark Certificate): the logo must be a registered trademark; Gmail adds its blue checkmark;
- or a **CMC** (Common Mark Certificate): no trademark, but the logo must have been in public use for 12 months; no
  checkmark.

Both are bought from a certificate authority (DigiCert, Entrust...) and cost on the order of a thousand dollars a
year - check their current prices. Without one, Gmail shows the sender's initial.

A free alternative people use for Gmail only: make a Google account *with the sending address itself*
(`no-reply@poolmastercounter.com` - it has to be able to receive Google's confirmation email, e.g. through Cloudflare
Email Routing) and give that account the rooster as its profile picture; Gmail shows a sender's Google profile
picture. It isn't BIMI and Google doesn't promise it.

Sources: Google's "Add a brand logo to email with BIMI" (support.google.com/a/answer/10911320), Apple's Branded Mail
guide (support.apple.com/guide/apple-business-connect/abcb761b19d2/web), DigiCert's BIMI guide for VMC and CMC.
