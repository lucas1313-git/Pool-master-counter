# Shared sessions API ("spaces") - the contract

The backend for the **online database** mode of the full version. The owner, 2026-12-06: *"in the
full version, I would like the option to be using the DB or the local (default)…"*

This document is what the app-side storage switch, the management pages (`/manage`, `/admin`) and
the security pass build from. The code is in [`accounts/`](../accounts/): `src/spaces.ts` (routes),
`src/space-store.ts` (SQL), `migrations/0002_spaces.sql` (schema). Tests: `accounts/test/space-*.test.ts`,
`accounts/test/spaces.test.ts`, and the space round trip in `accounts/test/workers-smoke.ts`.

**Clubs part 2** (2026-12-07; migration `0006_clubs.sql`) - serial numbers, players, rosters, sessions, games, the one
rating, the Club Leaderboard, histories, imports, super managers - has its own contract:
[docs/clubs-api.md](clubs-api.md). It changed four things here, marked below: a **hand-over waits for the new
owner's acceptance** (`POST /spaces/:id/transfer` answers `202`), an **emailed manager invitation waits for a click**
(only player invitations join by themselves), **a deleted Club counts against whoever created it**, and the **site
manager** is now a **super manager** - the ADMIN_EMAILS account or one named by another (`/me` says `superManager`, and
still `siteManager`).

## Words

| The owner and the pages say | The code, schema and API paths say | What it is |
|---|---|---|
| **Club** (until 2026-12-07: "session") | **space** (`/spaces`, table `spaces`) | A named, shared dataset: one group's players, games and history, e.g. "Tuesday 8-Ball at Joe's". The owner, 2026-12-07: *"let's rename Database session created by manager into the term "Club""* - every page and email says Club (球會 in Cantonese); the scoreboard's "📋 Current Session" (a night of play) keeps its name. (`sessions` in the database and the `pmc_session` cookie are *sign-in* sessions - a different thing.) |
| session manager / owner | `owner` | Exactly one per space: its creator, or whoever it was handed to |
| sub-manager | `manager` | Named by the owner, or a request approved by the owner or a site manager |
| player | `player` | Was given access: reads the space's data, can't change it |
| site manager = **super manager** (2026-12-07) | site manager (`ADMIN_EMAILS` + table `super_managers`) | lucas1313@gmail.com (the env var `ADMIN_EMAILS`, comma-separated), and since Clubs part 2 the accounts another super manager names (`/admin/super-managers`, [clubs-api.md](clubs-api.md#super-managers)). Sees and does everything on every space. The account needs a confirmed address **and its password set once with "Forgot password"** (the reset proves whoever chose the password reads the mailbox - see [the security review](security-review-2026-12-06-spaces.md), finding 1) - named ones too; until then `/admin` answers `403 forbidden` with a message saying so, to that account only |

## Ground rules for every client

- **Same origin, cookie auth.** Everything is under `/api/account`, on the site's own origin
  (`https://poolmastercounter.com/api/account/...`). Sign in with `POST /api/account/login` (see
  `accounts/README.md`); the HttpOnly cookie `pmc_session` does the rest. Send
  `credentials: "same-origin"`. There are no CORS headers: other sites can't call this API.
- **Confirmed email only.** Every endpoint here needs a signed-in user with a confirmed address (the
  same rule as `/me`). No session → `401 not_signed_in`; a session of an unconfirmed address →
  `403 email_not_verified`, and that session is ended.
- **Every state-changing request** (`POST`) must:
  - carry an `Origin` from `ALLOWED_ORIGINS` (browsers do this) → else `403 origin_not_allowed`;
  - carry `Content-Type: application/json` → else `415 unsupported_media_type`;
  - have a JSON **object** body; send `{}` when there is nothing to say;
  - contain **only the fields listed** for that endpoint. Any other field (a `role`, an `ownerId`, a
    `spaceId`, `__proto__`...) is refused with `400 invalid_input` and `field` naming it - never
    silently ignored.
- **Body size**: 16 KB, except `docs/get` (64 KB) and `docs/write` (8 MiB) → else `413 payload_too_large`.
- **Errors** always look like `{ "error": "<code>", "message": "<plain English>", "field"?: "...",
  "retryAfter"?: <seconds>, ...details }`. `429` also sends a `Retry-After` header. Show `message`, or
  your own translation keyed on `error`.
- **404 means "not for you".** A space you aren't a member of answers `404 not_found` exactly as one
  that doesn't exist (same body). So do unknown requests, invitations, members.
  **403 `forbidden`** means you are a member but your role doesn't allow that.
- **Times** are Unix milliseconds. **Ids**: space ids are 24 characters `[A-Za-z0-9_-]`; user, request
  and invitation ids are lower-case UUIDs.
- **Names are untrusted text.** Session names, player names, user names, emails, email hints, and
  every document value were typed or written by *other people*. The server validates their length and
  characters but stores them as given and never escapes them. **Clients must render them as text**
  (`textContent`, `createTextNode`, attribute setters) - never `innerHTML`, never into a URL or a
  `style` without encoding, never as a selector. Document values written by another manager are input
  to the app like an imported file: check their shape before using them, and don't merge parsed objects
  into app state with `Object.assign` / spread without guarding `__proto__` / `constructor` keys.

## Who may do what

✅ allowed, ❌ `403 forbidden`, 🚫 `404 not_found` (not a member, or the space is deleted).
"Site manager" means a site manager who isn't a member; one who is a member has their role's rights *and*
the site manager's. Signed out: `401` everywhere; unconfirmed address: `403 email_not_verified` everywhere.

| Action | Owner | Manager | Player | Signed-in non-member | Site manager |
|---|---|---|---|---|---|
| Create a space (`POST /spaces`) - by the rules there (2026-12-09: an admin of a counted Club someone else made, one waiting at a time) | rules | rules | rules | rules | ✅ |
| See the space (`GET /spaces/:id`) | ✅ full | ✅ full | ✅ limited | 🚫 | ✅ full |
| Read documents (changes, get) | ✅ | ✅ | ✅ | 🚫 | ✅ |
| Read **managers-only** documents (keys starting `private:`) | ✅ | ✅ | never listed; `get` → `missing` | 🚫 | ✅ |
| Write / delete documents | ✅ | ✅ | ❌ | 🚫 | ✅ |
| See members, requests, invitations, invite code | ✅ | ✅ | ❌ (not in the view) | 🚫 | ✅ |
| Regenerate the invite code | ✅ | ✅ | ❌ | 🚫 | ✅ |
| 🚪 New members by code need approval (`join-approval`); 🔔 mark who came in as seen (`joins/seen`) | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Join with the invite code (`POST /spaces/join`) - a player at once | `200` (as it is) | `200` | `200` | ✅ | ✅ |
| Approve / deny a **join** request (only ones made before 2026-12-07) | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Add someone who asked by email (`invite-requests/accept`) - only the manager it was emailed to, into a space they own or manage | ✅ | ✅ | ❌ | 🚫 | (not as site manager) |
| Approve / deny a **manager** request | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Invite a **player** by email; revoke a player invitation | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Invite a **manager** by email; revoke a manager invitation | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Remove a **player** | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Remove a **manager** | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Make a member manager / player (`members/:id/role`) | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Link a member to a roster player name | ✅ | ✅ | ❌ | 🚫 | ✅ |
| See the space's audit trail | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Rename | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Transfer ownership: offer / cancel the offer (2026-12-07: the new owner accepts) | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Accept / decline a hand-over offered to me (only the member offered it) | - | ✅ | ✅ | 🚫 | 🚫 |
| Delete (soft) | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Restore a deleted space | 🚫 | 🚫 | 🚫 | 🚫 | ✅ (`/admin`) |
| Ask to be a manager (`request-manager`) - a player or a 🎱 game starter (2026-12-09) | `409` | `409` | ✅ | (use `join` with `as: "manager"`) | 🚫 (use `join`) |
| Ask to be a 🎱 game starter (`request-manager` `{ kind: "starter" }`, 2026-12-09) - a player | `409` | `409` | ✅ | 🚫 | 🚫 |
| Approve / deny a **game starter** request | ✅ | ✅ (the owner is emailed) | ❌ | 🚫 | ✅ |
| Leave | `409 owner_must_transfer` | ✅ | ✅ | 🚫 | 🚫 |
| `/admin/*` | ❌ | ❌ | ❌ | ❌ | ✅ |

🎱 **Game starters** (role `starter`, 2026-12-08) sit between a manager and a player: they read like a player
(never a `private:` document) and score the Club's games; of the documents they write **only the board's two**
(2026-12-09, the signed-in night test - see "A game starter's documents" under Sync); they don't manage members,
invitations or the code. A manager may name one (an invitation as one, a player made one, a join request approved as
one) - the Club's **owner is emailed each time** (see "Requests, invitations and the emails").

Always, for everyone (site managers included):

- **Nobody answers their own request** (`403 cannot_decide_own_request`).
- **Nobody changes their own role**; the owner's role changes only by a transfer; the owner can't be
  removed (`403 forbidden`).
- Roles, owners and space ids never come from a request body. Space ids come from the path and are
  checked against the signed-in user's membership in the database on every request; every write that
  depends on a role checks it again in its own SQL, so a demotion or removal landing at the same moment
  can't be stepped around.

## Objects

**Space summary** (in `GET /spaces`):
`{ id, name, serial, role, playerName, memberCount, seq, sizeBytes, docCount, createdAt, updatedAt, joinedAt }` -
`joinedAt` (2026-12-09): when I came in (a role changed later keeps it) - the pages' one-time "🎉 You joined" card;
`playerName` is the roster name linked to *me* (or `null`); `serial`: the Club's permanent number, `C-000123`
(Clubs part 2).

**Space view** (`GET /spaces/:id` and most answers that change a space):

```json
{
  "id": "Qm9vX3RoZSBjdWUgYmFsbDE", "name": "Tuesday 8-Ball at Joe's",
  "serial": "C-000042",       // the Club's permanent number (Clubs part 2)
  "role": "owner",            // my role; null for a site manager who isn't a member
  "siteManager": false,       // am I a site (= super) manager
  "superManager": false,      // the same, under its new name
  "createdAt": 1796558400000, "updatedAt": 1796558400000,
  "seq": 42,                  // the space's change counter (see "Sync")
  "sizeBytes": 183020, "docCount": 97, "quotaBytes": 52428800, "memberCount": 7,
  "gameCount": 312,           // its recorded games (Clubs part 2)
  "me": { "userId": "…", "role": "owner", "playerName": "Luc",
          "handoverOffered": false,     // a hand-over offered to me waits for my answer
          // (a member's, 2026-12-09: my own requests waiting here - "Your request is waiting - Take back…" after a
          // reload; and whether I'm on its player list - "ask a manager" when I'm not)
          "requests": [ { "id", "kind": "manager" | "starter" | "join", "createdAt" } ],
          "onRoster": true },

  // owner, managers and site managers only:
  "handover": null,           // the offer waiting: { toUserId, offeredBy, createdAt, expiresAt }
  "inviteCode": "7K2QD-M9XWT-H4FZB-0PAJC",
  "members":  [ { "userId", "email", "name", "role", "playerName", "joinedAt" } ],
  "requests": [ { "id", "kind": "join" | "manager", "status": "pending", "createdAt",
                  "user": { "id", "email", "name" }, "canDecide": true } ],
  "invites":  [ { "id", "emailHint": "l***@example.com", "role": "player" | "manager",
                  "status": "pending", "invitedBy": "<userId>", "createdAt", "expiresAt",
                  "playerName": "Cora" | null } ]   // the roster name they'll be linked to (2026-12-07)
}
```

No answer about a space carries anyone's **phone number** (members, requests, invitations, the activity, the
site manager's lists): only the person's own `GET /me` and the site manager's `GET /admin/accounts/:userId` have
it (2026-12-07).

(`deletedAt` / `purgeAt` appear only on a deleted space, seen through `/admin`.) Members are listed
owner first, then managers, then players. `canDecide` says whether *I* may answer that request.

**My request**: `{ id, kind, status, spaceName, createdAt, decidedAt }` - `status` is `pending`,
`approved`, `denied`, `cancelled` or `superseded` (made moot: e.g. a join request when an invitation
was accepted or a manager request approved). A requester never sees the space id before being a member.

**My invitation**: `{ id, role, spaceName, createdAt, expiresAt }` (14 days).

**Audit event**: `{ id, at, spaceId, type, actor: { userId, email, name } | null, viaSiteManager,
target: { userId, email, name } | null, detail }` - `type` is one of `space_created`, `space_renamed`,
`space_deleted`, `space_restored`, `space_purged`, `invite_code_regenerated`, `owner_transferred`
(`detail: "previous:<userId>"`), `member_role_changed` (`detail: "player->manager"`), `member_removed`,
`member_left`, `member_joined` (with the invite code, `detail: "code"`), `request_created`, `request_approved`,
`request_denied`, `request_cancelled` (`detail`: `join`/`manager`), `invite_created`, `invite_revoked`,
`invite_accepted` (also when an invitation became a membership by itself), `invite_declined` (`detail`: the
role), `player_linked`, `player_unlinked`, `invite_request_created` / `invite_request_declined` /
`invite_request_cancelled` (no space: `spaceId` null - in `/admin/events` only), `invite_request_accepted`
(the space it went to; `detail`: `linked` / `not_linked`). No names, emails, phone numbers, codes or tokens
are kept in it. Clubs part 2 adds `targetPlayerId` and more types (hand-overs, players, merges, voids, imports, super
managers - see [clubs-api.md](clubs-api.md#audit-trail)); `owner_transferred` is now recorded when the new owner
accepts (actor: the new owner).

**Document**: `{ key, version, seq, deleted, updatedAt, value }` (see "Sync").

## Endpoints

All paths are under `/api/account`. "Body" lists every field allowed. Statuses in **bold** are the
success answers. `400 invalid_input` (with `field`), `401`, `403 email_not_verified`, `413`, `415`,
`429` and `500` can come from any endpoint and aren't repeated.

### My spaces, requests and invitations

| Method and path | Body | Answers |
|---|---|---|
| `POST /spaces` | `{ name }` (1-80 characters after trimming; no control, bidi-override or invisible characters; emoji fine) | **`201 { space }`** (view; I'm the owner; empty; a fresh invite code; the next serial number). `409 limit_reached` (I own `SPACES_PER_USER` spaces - the deleted ones **I created** count until purged (2026-12-07: not the ones I was handed) - or I'm in 200 spaces). `403 cannot_create_club` - who may create one (2026-12-09, the signed-in night test): a super manager always; never an account a super manager set **🚫 No new Clubs** on; otherwise `CLUB_CREATION=anyone`, or the owner or a manager of a live Club **whose games ✅ count** (`ratingsMode` `counted`) **and that someone else created** (`spaces.created_by` - a Club handed over to me counts; one I made myself, or one ⏳ waiting or 🚫 left out, gives nothing). `409 club_waiting` - a new Club that would wait for approval (`NEW_CLUB_RATINGS=approval`, not a super manager) while I already own one that waits: **one Club waiting per account** (checked again in the insert; an import kept as a new Club too). A Club made waiting: **every super manager is emailed once** (its №, a link to `/manage#allCard` - 🌐 All Clubs; never its name) |
| `GET /spaces` | | **`200 { siteManager, canCreateClub, spaces: [summary] }`** - the spaces I'm a member of (not deleted), oldest first. Email invitations to my confirmed address become memberships first (see "Invite by email"). A space I own or manage also has **`newJoins`** (2026-12-09): how many came in by its code, or asked, in the last 7 days that I haven't marked seen (🔔 - see the view's `joinNotices`) |
| `POST /spaces/join` | `{ inviteCode, as?: "player" \| "manager" }` (code in any case, with or without dashes/spaces; `O`→`0`, `I`/`L`→`1`) | **`200 { space: summary, role }`** - I'm a player at once (2026-12-07); the same answer when I'm in it already, whatever my role. `as: "manager"`: a player at once too, plus a manager request: **`202 { space, role, request: { id, kind, status, spaceName, createdAt } }`** (the same pending request again if there was one). `404 not_found` (`field: "inviteCode"`: no live space has that code - typos, old or regenerated codes and deleted spaces alike; the same body - and the same for someone **removed** from that space since its code was last made: a new code, an invitation or an emailed request a manager adds lets them in again; security review 2026-12-07). `409 already_member` (as manager: already manager/owner). `409 limit_reached` (the space has 500 members, I'm in 200 spaces, or - as manager - 200 requests wait). My pending join request there, if one was made before, is closed (`superseded`). 🚪 **A space whose new members by code need approval** (`joinApproval`, 2026-12-09): someone not in it yet gets **`202 { waiting: true, request: { id, kind: "join", status: "pending", spaceName, createdAt } }`** instead - no `space` (they aren't in it), whatever `as` says (the same pending request again if there was one); its owner and managers approve or deny it as any join request; someone removed since the code was made gets the same `404` as a wrong code |
| `GET /spaces/requests` | | **`200 { requests: [my request] }`** - my 50 newest |
| `POST /spaces/requests/:requestId/cancel` | `{}` | **`200 { request: { id, kind, status: "cancelled" } }`**. `404` (not mine, or not pending) |
| `POST /spaces/invite-requests` | `{ managerEmail, playerName }` (a manager's address; the name I'd like on the scoreboard, 1-80 characters) | **`202 { ok: true, message: "If that email belongs to a Club manager, they'll get your request." }`** - always, whether the address is a manager's, an account's that manages nothing, or nobody's. `400 invalid_input` (`field`), `429 rate_limited` (see "Request an invitation") |
| `GET /spaces/invite-requests` | | **`200 { inviteRequests: [ { id, emailHint, playerName, status, createdAt, expiresAt, decidedAt, spaceName } ] }`** - the ones I sent, 50 newest; `status` `pending` / `accepted` / `declined` / `cancelled` / `expired`; `spaceName` only once accepted |
| `POST /spaces/invite-requests/:requestId/cancel` | `{}` | **`200 { inviteRequest: { id, status: "cancelled" } }`** - its link stops working. `404` (not mine, or not pending) |
| `POST /spaces/invite-requests/view` | `{ token }` (from the emailed link) | **`200 { request: { id, requesterEmail, playerName, createdAt, expiresAt }, spaces: [ { id, name, role, requesterIsMember } ] }`** - the spaces I own or manage. Changes nothing. `404 not_found` for anything else (unknown, used, declined, expired, or sent to someone else - one body) |
| `POST /spaces/invite-requests/accept` | `{ token, spaceId }` | **`200 { ok: true, spaceId, member: { userId, role, playerName }, linked }`** - the requester is a player of that space (someone in it already keeps their role), linked to the name they asked for unless another member has it (`linked: false`). Once. `404` (the token as above; a space I'm not in), `403 forbidden` (I'm only a player there), `409 limit_reached`, `409 conflict` (answered or my role changed a moment ago) |
| `POST /spaces/invite-requests/decline` | `{ token }` | **`200 { ok: true }`** - its link stops working. `404` as above |
| `GET /spaces/invites` | | **`200 { invites: [my invitation] }`** - pending, unexpired invitations for my confirmed address that wait for me: every **manager** invitation (2026-12-07: they wait for Accept), and player invitations for a space I left, or whose invitation I declined, before - the other player invitations became memberships by themselves |
| `GET /spaces/handovers` | | **`200 { handovers: [ { spaceId, spaceName, serial, fromUserId, createdAt, expiresAt } ] }`** - hand-overs offered to me that wait for my answer (2026-12-07) |
| `POST /spaces/invites/:inviteId/accept` | `{}` | **`200 { ok: true, spaceId, role }`** - I'm a member now (a player invited as manager is upgraded; never downgraded). `404` (not for my address, expired, revoked, answered, space deleted). `409 limit_reached` (space full: 500 members; or I'm in 200 spaces) |
| `POST /spaces/invites/:inviteId/decline` | `{}` | **`200 { ok: true }`**. `404` |

### One space

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `GET /spaces/:id` | members, site managers | | **`200 { space }`** (view). `404` |
| `POST /spaces/:id/rename` | owner | `{ name }` | **`200 { space }`**. `403`, `404`, `409 conflict` (changed meanwhile - reload) |
| `POST /spaces/:id/invite-code` | owner, managers | `{}` | **`200 { inviteCode }`** - the old code stops working at once. `403`, `404` |
| `POST /spaces/:id/join-approval` | owner, managers | `{ on: true \| false }` | **`200 { joinApproval }`** - 🚪 "New members by code need approval" (2026-12-09, the signed-in night test: a posted code let anyone in). Off by default (in at once, as before); on: `POST /spaces/join` with the code makes a join request. Audited `join_approval_changed` (detail `on` / `off`). `400` (`on` not a boolean), `403`, `404` |
| `POST /spaces/:id/joins/seen` | owner, managers | `{}` | **`200 { ok: true }`** - 🔔 I've seen who came in by the code, or asked: my `joinNotices` and `newJoins` start again from now (each owner and manager has their own mark; a super manager who isn't a member has nothing to keep). `403`, `404` |
| `POST /spaces/:id/transfer` | owner | `{ userId }` (a manager or player of this space) | **`202 { handover: { toUserId, offeredBy, createdAt, expiresAt }, space }`** - since 2026-12-07 an **offer** (security review 2026-12-07, finding 6): nothing changes until the target accepts; a new offer replaces the last; 14 days. `404` (not a member), `409 conflict` (already the owner, or changed meanwhile), `409 limit_reached` (the target's allowance is full), `403` |
| `POST /spaces/:id/transfer/accept` | the member offered it | `{}` | **`200 { space }`** - they're the owner, the old owner a manager (checked in one transaction: the offer still valid, its maker still the owner, the target still a manager or player, their allowance not full). `404` (no valid offer for me), `409 limit_reached` |
| `POST /spaces/:id/transfer/decline` | the member offered it | `{}` | **`200 { ok: true }`**. `404` |
| `POST /spaces/:id/transfer/cancel` | owner | `{}` | **`200 { ok: true }`**. `404` (no offer) |
| `POST /spaces/:id/leave` | managers, players | `{}` | **`204`** - my pending requests in this space are closed (`superseded`); a manager's own invitations still waiting there are revoked. `409 owner_must_transfer`. `404` |
| `POST /spaces/:id/delete` | owner | `{}` | **`200 { ok: true, deletedAt, purgeAt }`** - hidden from everyone at once; purged after 30 days (until then a site manager can restore it). `403`, `404` |
| `GET /spaces/:id/events?before=&limit=` | owner, managers | | **`200 { events: [event], before }`** - newest first, `limit` 1-100 (default 50); pass `before` back for the next page (`null` at the end). `403`, `404` |
| `POST /spaces/:id/request-manager` | players, 🎱 game starters | `{ kind?: "manager" \| "starter" }` | **`202 { request }`** (as `join`'s; `kind` as asked). `"manager"` (the default): a player or a game starter asks to be a manager - the owner answers; `"starter"` (2026-12-09, migration 0019): a player asks to be a 🎱 game starter - the owner or a manager answers (a manager's approval emails the owner, as every game starter a manager names); the owner is emailed when it's made (not the super managers). `409 already_member` (manager/owner; a game starter asking to be one), `409 limit_reached`, `404`. Approving a manager request closes the same person's game-starter request (`superseded`) |
| `POST /spaces/:id/requests/:requestId/approve` | join: owner, managers; manager: owner | `{}` (a join request: `{ role?: "player" \| "starter" }`; by a manager, a game starter: the owner is emailed) | **`200 { request: { id, kind, status: "approved" } }`** - the person is a player (join) or a manager (manager request; an existing player is upgraded). `404` (no such request in this space), `409 not_pending` (already answered - e.g. by someone else a moment ago), `403 forbidden` (a manager answering a manager request), `403 cannot_decide_own_request`, `409 limit_reached` (space full, or they're in 200 spaces) |
| `POST /spaces/:id/requests/:requestId/deny` | same | `{}` | **`200 { request: { id, kind, status: "denied" } }`**. Same errors |
| `POST /spaces/:id/members/:userId/role` | to or from manager: owner; between 🎱 game starter and player: managers too | `{ role: "manager" \| "starter" \| "player" }` | **`200 { member: { userId, role } }`** - a player made a game starter by a manager: the owner is emailed (2026-12-09). A manager made a player: the invitations they sent there and that still wait are revoked. `403` (not the owner; my own role; the owner's role), `404` (not a member) |
| `POST /spaces/:id/members/:userId/remove` | players: owner, managers; managers: owner | `{}` | **`204`** - their pending requests in this space are closed (`superseded`): an old "make me a manager" can't bring them back; so are the invitations waiting for their address there, and - a manager - the ones they sent (revoked); and the invite code they knew no longer lets them in (`POST /spaces/join` → `404`) until it's regenerated (security review 2026-12-07). `403` (myself - use leave; the owner; a manager removing a manager), `404`, `409 conflict` (their role changed meanwhile) |
| `POST /spaces/:id/members/:userId/player` | owner, managers | `{ playerName: "<1-80 characters>" \| null }` | **`200 { member: { userId, playerName } }`** - links the member to a roster name in this space's data (`null` unlinks). One name per member, one member per name (case-insensitive): `409 conflict` (`field: "playerName"`). `404`. **🔤 2026-12-09**: a name not on the roster that looks like another active player's there - `409 name_lookalike` (`like`); a new name with a word mixing Latin with Cyrillic or Greek letters - `400 invalid_input` (`reason: "mixed_scripts"`); each recorded as `name_lookalike_refused` ([clubs-api.md](clubs-api.md)) |
| `POST /spaces/:id/invites` | player and 🎱 game starter invitations: owner, managers; manager invitations: owner | `{ email, role?: "player" \| "starter" \| "manager", playerName? }` | **`202 { invite }`** (a game starter invited by a manager: the owner is emailed - 2026-12-09) - **the same answer whether or not the address has an account or is already a member**. An email goes to the address (at most 3 a day to one address; past that silently none). Inviting the same address again renews the pending invitation (a manager can't turn the owner's manager invitation into a player one; renewing without `playerName` keeps the one it had). `playerName` (1-80 characters, the same rules as a roster link): the invitee is linked to it once in. `403`, `409 limit_reached` (200 waiting) |
| `POST /spaces/:id/invites/:inviteId/revoke` | as above, by the invitation's role | `{}` | **`200 { ok: true }`**. `404`, `409 not_pending`, `403` |
| `GET /spaces/:id/docs/changes?since=&limit=&values=` | members | | see "Sync" |
| `POST /spaces/:id/docs/get` | members | `{ keys: [ ...1-100 keys ] }` | see "Sync" |
| `POST /spaces/:id/docs/write` | owner, managers; 🎱 game starters: the board's two documents only | `{ ops: [ ...1-100 ops ] }` | see "Sync" |

### Site managers (`/admin`)

Signed-in users who aren't site managers get `403 forbidden`. (The account whose confirmed address is
in `ADMIN_EMAILS` but hasn't set its password with "Forgot password" yet gets the same `403 forbidden`,
with a `message` telling it to do that once - show the message on `/admin`.) Site managers answer requests, change
roles, remove members, transfer and delete **through the space endpoints above** (they may do all of it
on every space; the audit trail marks it `viaSiteManager`). The admin endpoints add the cross-space lists,
deleted spaces and restoring:

| Method and path | Answers |
|---|---|
| `GET /admin/spaces?q=&deleted=any\|only\|none&limit=&cursor=` | **`200 { spaces: [ { id, name, serial, gameCount, ratingsMode, ratingsChangedBy, ratingsChangedAt, ratingsChangedTo, deletedReason, graveyardCount, flags, reviewedFlags, flagDetails, owner: { userId, email, name } \| null, memberCount, managerCount, seq, sizeBytes, docCount, createdAt, updatedAt, deletedAt, purgeAt } ], cursor }`** - newest first. `q` (≤ 64 characters) matches the name, the owner's email or the serial (`C-000123`, `c123`, `123`). `limit` 1-100 (default 50). Pass `cursor` back for the next page (`null` at the end). The 🛡 guard's fields (`ratingsMode` and who changed it last, the 🪦 Graveyard's, the 🚩 flags): [clubs-api.md](clubs-api.md#the-guard-made-up-clubs-and-the--flags) |
| `GET /admin/spaces/:id` | **`200 { space }`** - the full view plus `owner` and `deletedAt`, deleted or not. `404` |
| `POST /admin/spaces/:id/restore` `{}` | **`200 { space }`**. `409 conflict` (not deleted), `404` (unknown or already purged) |
| `GET /admin/requests?limit=&cursor=` | **`200 { requests: [ { id, kind: "manager", status: "pending", createdAt, space: { id, name }, user: { id, email, name, currentRole } } ], cursor }`** - every pending manager request, oldest first. Approve/deny with `POST /spaces/:spaceId/requests/:id/approve` / `deny` |
| `GET /admin/managers?q=&limit=&cursor=` | **`200 { managers: [ { space: { id, name }, user: { id, email, name }, role: "owner" \| "manager", since } ], cursor }`** - every owner and manager of a live space, by email |
| `GET /admin/accounts?q=&limit=&cursor=` | **`200 { accounts: [ { userId, email, name, emailVerified, disabled, siteManager, superManager, createdAt, ownedSpaces, memberships, noNewClubs, countedClubs } ], cursor }`** (`noNewClubs`: 🚫 "No new Clubs" is on; `countedClubs`: the live Clubs it owns that count - what Disable would set ⏳) - accounts whose email contains `q`, by email (`superManager` = `siteManager`: the ADMIN_EMAILS rule or named, with the reset proof). Never a password hash or a token |
| `GET /admin/super-managers`, `POST /admin/super-managers`, `POST /admin/super-managers/:userId/remove`, `/admin/ratings/*` | Clubs part 2: see [clubs-api.md](clubs-api.md#super-managers) |
| `GET /admin/accounts/:userId` | **`200 { account: {...as above, phone, noNewClubs}, spaces: [ { id, name, role, deletedAt } ], rosterOnly: [ { id, name, serial, playerName, active, deletedAt } ] }`** - `rosterOnly` (2026-12-09): the Clubs where the account's linked player is on the roster without the account being a member ("plays in, not a member"). `404` |
| `POST /admin/accounts/:userId/disable` `{}` | **`200 { userId, disabled: true, clubsWaiting, ratingsPending }`** - 🚫 (2026-12-09, the signed-in night test: accounts couldn't be disabled) every session of theirs ends (and every reset link), and sign-in answers them as a wrong password does - password (`401 invalid_credentials`), passkey (`401 passkey_failed`), a reset link (`400 invalid_token`; "Forgot password" sends nothing) - so it tells nobody the account is disabled; every live Club they own that ✅ counts goes ⏳ `pending` (each audited `space_ratings_changed` `counted->pending`; 🚫 left-out ones stay as they are); audited `account_disabled` (no space, target the account, detail: how many Clubs went ⏳). Again on a disabled account: `200`, nothing more. `403 cannot_disable` (yourself; a super manager - ADMIN_EMAILS or named: remove them as one first), `404` |
| `POST /admin/accounts/:userId/enable` `{}` | **`200 { userId, disabled: false }`** - they can sign in again; their Clubs **stay ⏳** until a super manager approves each one (`POST /admin/spaces/:id/ratings`). Audited `account_enabled`. `404` |
| `POST /admin/accounts/:userId/no-new-clubs` `{ on: true \| false }` | **`200 { userId, noNewClubs }`** - 🚫 "No new Clubs": creating one (`POST /spaces`, an import kept as a new Club) answers them `403 cannot_create_club`, whatever else they are. Audited `account_no_new_clubs` / `account_new_clubs_allowed`. `400` (`on` not a boolean), `404` |
| `GET /admin/events?spaceId=&before=&limit=` | **`200 { events, before }`** - the audit trail of one space, or of all |

A bad `cursor`, `limit`, `q` or `deleted` → `400 invalid_input`.

## Requests, invitations and the emails

✉️ **What the invitation and request emails say** (2026-12-09, the signed-in night test: "invitations say nothing: no
Club, no role, no inviter"): still no text a third party typed (the anti-phishing rule in `src/email.ts` - no Club name,
no inviter's or requester's name), but the Club's number (`Club № C-000001`), the role in the server's own words ("as a
🎱 game starter: you'll start and score its games"), who invited by their role there ("The owner of Club № …", "A manager
of Club № …", "A super manager of Pool Master Counter") and what to do: a player is in as soon as they sign in; a game
starter or a manager presses Accept under "Invitations for you" on Manage Clubs. Each is greeted by their **own** account
name ("Hello Kim,") only when the address has a confirmed account - the name was typed by whoever owns the address; else
"Hello,". A request email says the role asked for (manager / 🎱 game starter).

- **Join with the code - at once** (2026-12-07, the owner: *"with an invite code, someone should be able to
  join right away"*). The owner or a manager shows the invite code (`space.inviteCode`, e.g.
  `7K2QD-M9XWT-H4FZB-0PAJC`: 20 Crockford base-32 characters, 100 random bits, shown as 23 with the dashes) -
  read out at the table (keep it out of addresses and analytics). Whoever types it (signed in, confirmed)
  is a **player** straight away: they read the space's data (never its `private:` documents, its members,
  requests or code). **Anyone with the code can join** - the pages say so; regenerate it to shut out a
  leaked one (the insert checks the code is still the space's, so a code replaced a moment ago lets nobody
  in; the people already in stay). Every code tried counts against the limits, and a wrong, old or deleted
  space's code all answer the same `404`. **A removal sticks** (security review 2026-12-07): someone removed
  from the space since its code was last made gets that same `404` with the code they knew (it used to let them
  only ask again) - a new code, an invitation or an emailed request a manager adds lets them back in, after which
  the old removal no longer counts (read from the audit trail: `member_removed`, `invite_code_regenerated`,
  `invite_accepted` / `invite_request_accepted` / `request_approved`, by event order). Removing someone also
  revokes the invitations waiting for their address there, and an invitation only works while whoever sent it
  still owns or manages the space (removed, made a player or leaving: theirs are revoked; a hand-over keeps the
  old owner a manager). **Join requests made before** (kind `join`, pending): left as they
  are and still answerable on `/manage` (no migration touches them); someone who joins with the code
  meanwhile has theirs closed (`superseded`).
- **Request an invitation** (2026-12-07, the owner: *"a button to request an invitation from the manager,
  with an input for his email, and the name of the new player. the email should have a direct link for the
  manager to click, that would add this player to the session. the same email should not be sendable more
  than 3 times so we avoid DOS and spam attack"*): `POST /spaces/invite-requests { managerEmail, playerName }`.
  - **The same answer, the same work, for every address**: the limits are counted and a row is stored
    (a hash of the address, its hint, the name, the hash of a fresh 32-byte token) before the answer,
    whatever the address is; the account is looked up only after the answer (`afterAnswer`, started on the
    next turn of the event loop). If it's a confirmed, enabled account that owns or manages a live space
    (and not the requester), the row is addressed to it and it gets an email with the link
    `https://poolmastercounter.com/manage?request=<token>` and **no text from anyone**: not who asks, no player
    name, no Club name - the page says who it is, after signing in (security review 2026-12-07: the requester's
    address was in it, and an address is text its owner picks).
  - **The link**: opening it changes nothing (mail scanners open links). `/manage` takes the token out of the
    address bar before anything loads (as reset-password does), keeps it in `sessionStorage` for that tab
    (signed out: to sign in with `?next=/manage` - the token never in an address), and shows "<email> asks to
    join as “<name>”" (text only), a picker of the manager's spaces (pre-picked when there's one), **Add to
    Club** and **Decline**, through `POST invite-requests/view | accept | decline { token }` (the token in the
    body, never a URL). Only the manager it was addressed to, signed in, gets anything but one `404`; accept
    checks their role in the chosen space in the same SQL that marks the request used (once, unexpired). The
    request's id is the requester's alone (their list, cancel); a manager answers by the token only.
  - **Limits** (all checked before the answer, the same for every address, `429 rate_limited`): at most **3
    ever** from one person to one address (`space_invite_request_pairs` - counted for any address, never
    cleaned up), 10 a day to one address from everyone together, 10 a day per requester, 30 a day per IP (an
    IPv6 by its /64) and 100 per IPv6 /48. A limit that refuses doesn't count the ones after it (someone at
    their 3 for an address doesn't use up that address's day). The row lasts 14 days; decided or expired ones
    are cleaned up 30 days later (the pair counts stay).
- **Invite by email - joins by itself**. `POST /spaces/:id/invites { email, role?, playerName? }`. The answer
  never tells whether an account exists (or is a member). The invitation is stored against a hash of the
  address. Since 2026-12-07 (the owner: a manager *"should be able to add directly players from the contact
  list"*) a **player** invitation **becomes a membership by itself** (a **manager** invitation waits in
  `GET /spaces/invites` for its Accept - Clubs part 2, the security review's finding 6) when a user whose **confirmed** address matches signs in
  (`/login`, a password reset) or lists their spaces (`GET /spaces`, `GET /spaces/invites`) - linked to its
  `playerName` when it names one that's free - except for a space they left, or whose invitation they
  declined, before (that one waits in `GET /spaces/invites` to be accepted or declined), or past the member
  limits. `/manage`'s **➕ Add players** (2026-12-07, the owner: "As a club manager i need to be able to add
  players to the club, either from the contact list, even if they don't have email or phone number, or just
  type their name in the add player") puts players on the Club's list - the `players` of its scoreboard state
  document (`poolMasterCounter.state.v2`) - from a typed name or from the space's managers-only contacts document
  (`private:poolMasterCounter.contacts.v1`, name → `{ email, phone, … }`; every contact is listed, text only,
  with or without an email or a phone). One `docs/write` on the versions just read (`docs/get`): the state with
  the new `{ id, name, voice, playing: false, teamId: null, balls: 0 }` entries appended (nothing else touched),
  the day added in `poolMasterCounter.playerAdded.v1`, the name out of `poolMasterCounter.removedPlayers.v1` and
  `poolMasterCounter.graveyardPlayers.v1`; a `409` is read again and retried (3 times). A scoreboard open in the
  Club merges it like another device's change. A ticked contact with an email who isn't a member or invited yet
  also gets one invitation with their name as `playerName`. The email (generic, same rules: no names, no token)
  links to `/manage`. Invitations last 14 days. **With Clubs part 2** (merged 2026-12-07, the owner: "i need to be
  able to add players to a club without having their email or phone numbers"): ➕ Add players sits under Players
  and each player goes on the Club's **roster** first (`POST /spaces/:id/players`, a name alone is enough - email
  and phone optional; the candidates asked first, docs/clubs-api.md), then on the scoreboard's list as above. Ticked
  contacts go the same way one by one: the same email and phone - that player; someone who may already play in the
  manager's Clubs - asked about one at a time afterwards; an email or phone the server won't take - left out, the
  rest kept.
- **🚪 New members by code need approval** (2026-12-09, the signed-in night test: a posted invite code let anyone in).
  Off by default. The owner or a manager ticks it under the invite code on `/manage` (`POST /spaces/:id/join-approval`);
  then whoever types the code makes a **join request** (`202 { waiting: true, request }`) that waits under "Waiting for
  an answer", approved (as a player or a 🎱 game starter) or denied as any other. The insert itself checks the setting,
  so one switched on a moment ago lets nobody in at once.
- **🔔 Who came in by the code** (the same day): the owner and managers see, in the space view (`joinNotices: [ { userId,
  email, name, how: "joined" | "asked", at } ]` - newest first, 50 at most, never their own) and as `newJoins` in
  `GET /spaces`, everyone who joined with the code (`member_joined` "code") or asked (`request_created` "join") in the
  last 7 days, until they mark it seen (`POST /spaces/:id/joins/seen`): 🆕 on the Club's row and beside Members on
  `/manage`, the list at the top of Members, ✓ Seen. **No email** for it.
- **🎱 A manager names a game starter** (2026-12-09, the signed-in night test: a manager could invite sock-puppet game
  starters): the Club's owner gets a short email each time - an invitation as a game starter, a player made one, a join
  request approved as one - with **only the Club's № (C-000123), the role and a link to `/manage`** (no names, no Club
  name). The owner or a super manager naming one sends nothing. At most 20 a day per Club; past that the change is made
  without the email.
- **⏳ A Club waiting for approval**: every super manager whose rights are on (and every ADMIN_EMAILS address, as for
  manager requests) gets one email when it's made - its №, a link to `/manage#allCard` (🌐 All Clubs), no name. At most
  30 a day per super manager.
- **Become a manager.** A player (`POST /spaces/:id/request-manager`) or anyone with the code
  (`POST /spaces/join` with `as: "manager"`) asks; the owner or a site manager answers. The owner and
  every site manager get a short email - **no token, no names, no session name** (anyone can make up
  a session name, so it never goes into our emails), just "a manager request is waiting" and a link to
  `https://poolmastercounter.com/manage` (owner) or `/admin` (site managers). At most 5 a day per
  person asking, 10 per space, 30 per site manager; past that the request is still made, without email.
- **Pages**: `/manage` (my Clubs; join with a code; request an invitation and the ones I sent; a manager's
  link; per Club: members, requests, invitations, invite code, ➕ contacts, roster links, audit trail; my own
  pending requests and invitations) and `/admin` (all Clubs with search and the deleted ones, pending manager
  requests, all managers, account lookup - with the phone number -, audit trail).

## Sync: the documents of a space

The app keeps everything in localStorage keys plus IndexedDB. In database mode each of those becomes
one **document** of the space: a key and a JSON value.

### Keys

- **1-200 characters of `A-Z a-z 0-9 . _ : -`.** The app's localStorage keys fit as they are
  (`poolMasterCounter.state.v2`, `pmc-room-plan`...). A key outside that alphabet: encode it, e.g.
  `b64:` + base64url of its UTF-8 (base64url's alphabet fits), keeping the result ≤ 200.
- Suggested mapping: a localStorage key → the same key; an IndexedDB value → `idb:<database>:<name>`
  (e.g. `idb:pmc-big:gameLogs` - the current generation's value, without the `@<generation>` suffix).
- **Keys that look like credentials are refused** (`400 invalid_input`, `field: "ops[i].key"`): any key
  containing `apikey` / `api_key` / `api-key` / `api.key`, `secret`, `token`, `password`, `passwd` or
  `credential` (any case). Everything in a space is readable by every player in it, so **API keys,
  OAuth tokens and client secrets stay on the device**: today `poolMasterCounter.anthropicApiKey.v1`,
  `poolMasterCounter.challongeClientSecret.v1`, `poolMasterCounter.challongeToken.v2`,
  `poolMasterCounter.driveApiKey.v1`, `poolMasterCounter.driveBrowserToken.v1`. The app should skip
  these itself (and anything else device-only: `poolMasterCounter.challongeClientId.v1`,
  `poolMasterCounter.driveBrowserClientId.v1`, the account flash key...). What players mustn't read
  goes under the managers-only prefix (below).
- **Managers-only documents: keys starting `private:`** (2026-12-06, the owner: contacts and camera
  samples *"stored online but readable ONLY by the session's owner, managers and site managers"*). The
  owner, managers and site managers read and write them like any other document. **A player never
  gets one**: `docs/changes` leaves them out entirely - no value, no key, no tombstone, with or without
  `values` - and their change numbers are simply gaps in the `seq` the player sees (the cursor still
  ends at the space's counter: nothing missed, nothing repeated); `docs/get` answers a `private:` key
  asked for by a player in **`missing`**, exactly as a key never written, whether it exists, was
  deleted or never was (it isn't even looked up). A big value's parts (`<key>:part:<gen>:<i>`) start
  with their key, so they're managers-only too. It follows the role on every request: a player made a
  manager reads them from the next request; a manager made a player stops. The app keeps
  `private:poolMasterCounter.contacts.v1` and `private:idb:pmc-big:resetSnapshots` (Recover Data
  copies: deleted players' game logs) there - and kept `private:idb:pmc-big:cameraEnrollments` (the
  camera's player samples) until player recognition was removed on 2026-12-10: no longer written or
  read; a session's old copy stays until deleted.
  What a player can still tell: the space's `seq`, `sizeBytes` and `docCount` count these documents
  too - that there's data they can't read, never which keys or what's in them.
- **JavaScript's reserved names are refused too** (same answer): a key containing `__proto__`, or one
  that is exactly `constructor` or `prototype` (any case). Even so, keep received documents in a `Map`
  (or `Object.create(null)`), never `cache[doc.key] = doc.value` on a plain object.

### Values

- Any JSON value. For a localStorage key, send the stored **string** as a JSON string
  (`"value": "<exactly what localStorage held>"`) - it comes back byte for byte; don't parse and
  re-serialise. For IndexedDB, the structured value as JSON.
- **At most 1,500,000 bytes** as UTF-8 JSON text (`JSON.stringify(value)`) → else `413
  payload_too_large` with `field: "ops[i].value"`. Bigger values are split into parts (below).
- **Nested at most 1000 levels deep** (the database's JSON limit), and **at most 500,000 objects and
  arrays in one write body** (a Worker's memory) → else `400 invalid_input` with `field: "ops"`, checked
  before the body is parsed. A localStorage value sent as a JSON string counts as no object at all.
- The server never looks inside a value and never renders it. It does check it is JSON.

### Versions and the change counter

- Every document has a **`version`**: 1 when created, +1 on every write and on deletion.
- Every space has a **change counter `seq`**. Each document written gets the next number as its
  `seq` (unique in the space, always increasing; numbers can be skipped). It is the polling cursor.
- A deleted document stays as a **tombstone** (`deleted: true`, `value: null`, its version moved on)
  for 30 days, so other devices hear about the deletion. Writing the key again later continues its
  version (a tombstone at version 4 → the new document is version 5).

### `POST /spaces/:id/docs/write` - all or nothing

```json
{ "ops": [
  { "key": "poolMasterCounter.state.v2", "baseVersion": 7, "value": "{\"players\":[...]}" },
  { "key": "pmc-room-plan", "baseVersion": 0, "value": { "w": 4.2 } },
  { "key": "poolMasterCounter.oldThing.v1", "baseVersion": 3, "delete": true }
] }
```

- 1-100 ops, each key once; an op is `{ key, baseVersion, value }` or `{ key, baseVersion, delete: true }`.
- **`baseVersion`** is the version you last read for that key. `0` means "I believe it doesn't exist"
  - it matches a key never written *and* a deleted one (tombstone). A tombstone's own version matches too.
- **The batch is all or nothing** (one transaction). If *any* op's `baseVersion` doesn't match, *nothing*
  is written and the answer lists *every* mismatch:
  - **`200 { seq, docs: [ { key, version, seq, deleted } ] }`** - in the order sent; `seq` is the
    space's counter after the batch. Deleting a key that doesn't exist (or is already deleted) with
    `baseVersion: 0` is accepted and changes nothing (its `version` / `seq` come back as they are).
  - **`409 { error: "conflict", message, conflicts: [ { key, version, seq, deleted, updatedAt, value } ] }`**
    - the current state of each mismatched key, with its value (or `valueOmitted: true` instead of
    `value` past about 4 MB of values - fetch those with `docs/get`). Merge or choose, then write again
    with the returned `version` as `baseVersion`.
  - `413 quota_exceeded { quotaBytes, sizeBytes, adding }` - the space would pass its quota (deleting
    frees room, in the same batch too). `409 limit_reached` - 20,000 live documents. `507 storage_full` -
    the whole online database is at its cap (tell the site manager). `503 busy` (+ `Retry-After: 1`) -
    should practically never happen; retry once after a second. `403` - players can't write.
- 🎱 **A game starter's documents** (2026-12-09, the signed-in night test: a game starter overwrote the Club's shared
  stats, ratings and history): a game starter writes **only** `poolMasterCounter.state.v2` (the board) and
  `poolMasterCounter.playerAdded.v1` (the day each player was first added) - what their board saves while it runs a
  night. (🎱 Since 2026-12-09, each virtual table's board too: Table 2's on are `poolMasterCounter.state.v2.t2` to
  `.t50` - docs/clubs-api.md "Tables" -, checked as the board is.) Anything else in the batch - the stats (`idb:pmc-big:playerStats`), ratings, rated games, 🪦 graveyard and
  removed players, the report archive, histories, any other key, a `private:` one - is **`403 forbidden`** and nothing
  is written (checked again in the write's SQL: a manager made a game starter while the batch was on its way lands
  none of it). Their two documents go **whole** and **as the app saves them**: a JSON string holding an object (the
  localStorage text) - the board with `players` (each an `id`, string or number, and a `name` of at most 200
  characters; at most 5,000), `currentGame` (an object), `gameHistory` (a list of games or summary lines - `ts`,
  `winnerNames`, `opponentNames`, `tags` text lists, `winnerIds` ids, `raceTeams` a list), `playerWins` (numbers) and,
  when there, `teamWins` / `teamMvpWins` (numbers), `queue` (a list), `rotation` (an object), `gamesPlayedCount` (a
  number); the days added: name (≤ 200 characters) → an ISO time (≤ 40). Else **`400 invalid_input`** (`field:
  "ops[i].value"`). At most **1,000,000 bytes** for the board (a real night's is tens of kilobytes) and **200,000** for
  the days added → else **`413 payload_too_large`** (`field`) - so never in parts: a part of theirs (`<key>:part:…`)
  may only be deleted (an older big board's), never written (`403`). Deleting the board itself: `403`. A game starter's
  device sends nothing else (js/cloud-sync.js: the rest stays on the device, never refused, the Club's value coming
  over it when the Club's changes).
- Why all or nothing: a value and its parts, or several keys the app saves together
  (`withStorageRollback`), land together or not at all, and a reader never sees half a save.
- Writes from several devices to *different* keys never get in each other's way; only a real
  conflict (the same key changed since you read it) is refused.

### `GET /spaces/:id/docs/changes?since=<seq>&limit=<n>&values=1|0`

The documents written after change number `since`, oldest change first, deletions included.

- `since` default 0 (everything); `limit` 1-500 (default 100; up to 2000 with `values=0`);
  `values=0` leaves the values out (keys, versions, seq only - cheap for comparing).
- **`200 { seq, next, more, resync, docs: [ { key, version, seq, deleted, updatedAt, value } ] }`**
  - `seq`: the space's counter now; `next`: pass it as `since` next time; `more: true`: call again
    straight away with `since=next`; values stop after about 6 MB per answer (always at least one
    document), so a page can be shorter than `limit` with `more: true`.
  - **`resync: true`** (with no documents): deletions this device may have missed were forgotten
    (your `since` is older than 30-day-old tombstones), or `since` isn't from this space. Read
    everything again from `since=0`; afterwards, local keys that didn't come back were deleted.
- A document written again between two pages may come back twice (newer the second time); keep the
  higher `version`.

### `POST /spaces/:id/docs/get` `{ keys: [...] }`

- **`200 { seq, docs: [ document ], missing: [keys], omitted: [keys] }`** - `docs` in the order asked
  (deleted ones included, `deleted: true`); `missing`: never written (and, for a player, every
  `private:` key asked for); `omitted`: not sent because the answer reached about 6 MB of values -
  ask for those again.

### Polling

- Keep, per space, the last `next` you processed (and each key's `version`). Poll
  `docs/changes?since=<next>` - every 5-10 s while a scoreboard is open and visible, less when hidden;
  stop polling a space you left (it answers 404). An answer with no documents is cheap.
- Apply each document: `deleted` → remove the local key; else set it (if its `version` is higher than
  yours). Your own writes come back too: skip those whose version you already have.
- On `429`, wait `retryAfter` seconds. Reads: 900 per 5 minutes per user (3,000 per IP); writes: 300
  batches per 5 minutes per user (1,000 per IP). Debounce writes (e.g. one batch per 2 s at most).
- `GET /spaces` gives every space's `seq`: one call tells which spaces changed.

### Values bigger than 1.5 MB: parts

The recommended convention (the server sees ordinary documents):

1. `text = JSON.stringify(value)`. Split `text` into chunks of **at most 400,000 UTF-16 code units**,
   never between the two halves of a surrogate pair (if a chunk would end on a high surrogate
   `\uD800-\uDBFF`, end it one earlier). Each chunk's JSON is then at most ~1.2 MB.
2. Pick a new generation id `gen` (8+ random characters of `A-Z a-z 0-9`).
3. Write each chunk `i` as the document **`<key>:part:<gen>:<i>`** (a JSON string), and the base key
   as the **manifest** `{ "$pmcParts": { "v": 1, "gen": "<gen>", "count": N, "length": <text.length> } }`.
   Keep base keys of big values ≤ 160 characters so the part keys fit in 200.
4. If parts and manifest fit in one batch (≤ 100 ops, ≤ 8 MiB body), write them together - atomic.
   Otherwise write the parts first (in as many batches as needed; a new `gen` touches nothing readers
   use), then the manifest last.
5. Then delete the previous generation's parts (`delete: true` with their versions). Each deleted part
   stays a tombstone for 30 days and counts against the quota (twice its key + 256 bytes): a 6 MB
   value re-split into 15 parts every 2 seconds of a 4-hour night leaves ~100,000 tombstones, ~40 MB.
   Write a new generation only when the value changed, and debounce big values far more than small ones.
6. Reading: get the manifest; if it has `$pmcParts`, `docs/get` its parts (ask again for `omitted`
   ones), join in order, check the length, `JSON.parse`. If a part is missing (a writer replaced the
   generation meanwhile), read the manifest again.

### The first upload: switching a device to the online database

Someone in local mode (the default) who switches to the database brings **all** their local data -
everything in localStorage and IndexedDB, imported data included (except the device-only keys above):

1. Sign in (confirmed email). `GET /spaces`: pick a space to join or create one -
   `POST /spaces { name }` makes an **empty** space and its owner.
2. To upload into it: `GET /spaces/:id/docs/changes?since=0&values=0&limit=2000` (page with `next`
   while `more`) gives every key already there with its version - nothing, for a new space.
3. Build ops from the local data: keys not there → `baseVersion: 0`; keys there → decide (keep the
   server's, or overwrite with its `version` as `baseVersion`). Split big values into parts.
4. Send batches of **≤ 100 ops and ≤ ~6 MB** of values each (the body limit is 8 MiB; leave room for
   JSON escaping). Write parts before their manifests.
5. **Resuming / retrying**: if an answer is lost (network), send the same batch again. A `409` whose
   `conflicts` carry exactly the values you sent means that batch had landed: take the versions and go
   on. Or list keys again (`values=0`) and send only what's missing.
6. Then remember the space's `next` (from a `changes` call) as the starting cursor and start polling.
   The quota (50 MB by default) is per space; `GET /spaces/:id` shows `sizeBytes` / `quotaBytes`.

A player can only read: their device downloads (`changes?since=0`), never uploads.

## Limits

| What | Limit |
|---|---|
| Session name, player name | 1-80 characters (trimmed, inner spaces collapsed; no control, bidi-override or invisible characters except emoji joiners) |
| Spaces one user may own | `SPACES_PER_USER` (20): the live ones I own + the deleted ones I created, until purged (30 days) |
| Spaces one user may be in | 200 |
| Members per space | 500 |
| Pending requests / invitations per space | 200 / 200 |
| Data per space | `SPACE_QUOTA_BYTES` (50 MiB) - each document counts its value's UTF-8 bytes + twice its key + 256 (what the row and its indexes really take on disk; a deletion keeps the key and the 256) |
| All spaces together | `SPACES_TOTAL_BYTES` (8 GiB; D1 stops at 10 GB) → `507 storage_full` |
| Documents per space | 20,000 live |
| A document's value | 1,500,000 bytes of JSON |
| A write batch | 1-100 ops, body ≤ 8 MiB, ≤ 500,000 objects and arrays, values nested ≤ 1000 deep |
| A get | 1-100 keys, answer ≤ ~6 MB of values (rest `omitted`) |
| A changes page | `limit` ≤ 500 (2000 without values), ≤ ~6 MB of values |
| Admin / events pages | `limit` ≤ 100 |
| Invite code | 20 characters, 100 random bits |
| Invitation; invitation request (its link) | 14 days; 14 days, once |
| Deleted space | purged 30 days after deletion |
| Tombstone | forgotten 30 days after the deletion (→ `resync`) |

Rate limits (per user unless said; `429` + `Retry-After`):

| What | Limit |
|---|---|
| Create a space | 10 a day (50 per IP) |
| Joining with a code / manager requests (every code tried counts) | 30 an hour (100 per IP, 400 per IPv6 /48) |
| Invitation requests ("add me", by a manager's email) | 3 ever per requester and address; 10 a day per address (everyone together); 10 a day per requester; 30 a day per IP, 100 per IPv6 /48 - the same answer for every address |
| Invitations by email | 50 a day (200 per IP); emails to one address: 3 a day (silently) |
| Answering, roles, removals, renames, codes, links, leave, accept/decline | 120 per 10 minutes |
| Document write batches | 300 per 5 minutes (1,000 per IP) |
| Reads (spaces, changes, get, events, my requests/invitations) | 900 per 5 minutes (3,000 per IP) |
| `/admin` | 600 per 10 minutes |

## Error codes

| Status | `error` | Meaning |
|---|---|---|
| 400 | `invalid_input` | A field is missing, malformed, too long, or not allowed here (`field` names it) |
| 401 | `not_signed_in` | No (valid) session |
| 403 | `email_not_verified` | The session's address isn't confirmed (session ended) |
| 403 | `origin_not_allowed` | Not from one of our pages |
| 403 | `forbidden` | A member whose role doesn't allow it; or not a site manager (`/admin`) |
| 403 | `cannot_decide_own_request` | Someone else has to answer your own request |
| 403 | `cannot_create_club` | Not allowed to create a Club (not an admin of a counted Club someone else made, or 🚫 No new Clubs) |
| 403 | `cannot_disable` | `/admin`: yourself, or a super manager, can't be disabled |
| 409 | `club_waiting` | A Club of yours is still ⏳ waiting for approval: one at a time |
| 404 | `not_found` | Not there, or not for you (the same answer either way) |
| 409 | `conflict` | Documents changed since read (`conflicts`), or the state changed meanwhile - reload |
| 409 | `already_member` | Already in the space / already a manager |
| 409 | `not_pending` | The request or invitation was already answered |
| 409 | `owner_must_transfer` | The owner leaving: transfer (or delete) first |
| 409 | `limit_reached` | A count limit (spaces owned or joined, members, waiting requests/invitations, documents) |
| 413 | `payload_too_large` | Body too big, or a value over 1.5 MB (`field`) |
| 413 | `quota_exceeded` | The space's data would pass its quota (`quotaBytes`, `sizeBytes`, `adding`) |
| 415 | `unsupported_media_type` | Not `Content-Type: application/json` |
| 429 | `rate_limited` | Too many; `retryAfter` seconds |
| 503 | `busy` | Retry in a second |
| 507 | `storage_full` | The whole online database is full |
| 500 | `server_error` | Our fault |

## Security notes (for the red-team pass)

- Space ids: 144 random bits; invite codes: 100 random bits; request/invitation ids: random UUIDs.
  Unknown and forbidden look the same (404, same body).
- Authorization is server-side, from the database, on every request; every role-dependent write
  re-checks the role in its own SQL statement (`authority()` in `src/space-store.ts`); transfers end
  with a check that fails the transaction if the space would be left without exactly one owner (plus a
  unique index: never two owners). Approvals happen once (`status = 'pending'` in the UPDATE).
- Document writes: the space counter and each version are compared inside the transaction; a mismatch
  makes a NOT NULL column NULL, which aborts the whole batch.
- Invitations: stored as SHA-256 of `space-invite:` + the lower-cased address (unsalted: someone with
  the database could test guessed addresses - the database holds the accounts' addresses anyway).
  The invite code is stored as it is (it has to be shown again). Since 2026-12-07 it lets whoever has it in as a
  player (it used to let them only ask): treat it like a key - regenerating it is the way to shut a leaked one out.
- The audit trail (`space_events`) keeps who, what, the target, when and the IP - never names,
  emails, codes or values.
- Things worth attacking hardest are listed in the backend's hand-over report (races between
  approvals/removals/transfers, the write guard, enumeration through timing, the email notices,
  the invite flow, quota/storage exhaustion with many accounts).
- **Red-team pass done 2026-12-06**: [docs/security-review-2026-12-06-spaces.md](security-review-2026-12-06-spaces.md) -
  the findings, what was fixed (site managers need a password reset once; no typed names in emails;
  per-/48 limits; the quota counts rows as they really are on disk; write bodies' shape checked before
  parsing; Turnstile's hostname; dev servers answer only localhost; removal closes pending requests;
  reserved key names) and what held up.
- **Client-side pass done 2026-12-06**: [docs/security-review-2026-12-06-client.md](security-review-2026-12-06-client.md) -
  the app and the pages against a hostile manager's documents: the Colorful Report escaped and under a
  nonce CSP (it ran another manager's script at the site's origin), a broken part manifest left out
  instead of stopping every member's sync, stricter shape checks plus a 🛟 way out when the data stops
  the app's start, a lost write answer no longer counting race wins twice, CSV cells never a formula -
  and what a player of a session can read (every document: contacts and camera samples included).
- **Joining at once, invitation requests, invitations that join by themselves, the phone number,
  2026-12-07** (`migrations/0004_join_now_and_invite_requests.sql`, `0005_user_phone.sql`; tests in
  `accounts/test/spaces-join.test.ts`, `phone.test.ts`, the Workers smoke test, `probe_manage_pages`,
  `probe_online_data`, `probe_cloud_security` phase `landing`). Worth attacking: a leaked invite code now
  lets strangers in as players (they read the non-private data) - only regenerating the code stops it;
  the invitation request's constant answer and timing (the lookup after the answer), its limits (an
  attacker with many accounts can use up a manager address's 10 a day - that's a nuisance by design, it
  reveals nothing), the token (32 bytes, hashed, once, 14 days, addressed to one account, never in a URL
  but the email's), the accept SQL (role, liveness and the token in one statement), invitations that join
  by themselves (someone pulled into a space they never chose: they can leave, and leaving or declining
  once stops it for that space), and the phone number staying out of every space answer and email.
- **Red-team pass on these, 2026-12-07**: [docs/security-review-2026-12-07-clubs-join.md](security-review-2026-12-07-clubs-join.md) -
  a removal now sticks (the code the removed person knew, an invitation waiting for them, a former manager's
  invitations), removing or leaving as a member linked to a roster name no longer answers `409` on D1 (which
  counts the link the foreign key deletes - and skipped the audit row the "left" rule reads), the invitation
  request's email carries no text from anyone; and what held up (the token, races, timing, limits, the phone).
- **Clubs part 2, 2026-12-07** (`migrations/0006_clubs.sql`; [clubs-api.md](clubs-api.md) "Security notes" lists where
  to look hardest): players matched across Clubs by email and phone (and who then sees what), contact details, the
  rating replay, imports, super managers in the database; and here: hand-overs that wait (`space_handovers`), manager
  invitations that wait, allowances that count what one created.
- **Managers-only documents (`private:`), 2026-12-06**: the owner's answer to that privacy question.
  Filtered in SQL for players (`changedDocs(..., includePrivate)`, `substr` - not `LIKE`, which ignores
  case) and never looked up in `docs/get`; tests in `accounts/test/space-docs.test.ts` ("managers-only
  documents") and the Workers smoke test. The app moved contacts, camera samples and Recover Data
  copies there (and keeps Challonge's push records on each device).
