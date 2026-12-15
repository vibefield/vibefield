import { APP_API, APP_DATA_LIMITS } from "@vibefield/contracts";

// PB-3 — HOW AN AGENT LEARNS THE APP API (PB "How an agent learns it"): the briefing the publish tools hand an agent
// with their answers, and the tool door can hand out whole. The tools are PB-1's (`app_publish` and its
// siblings); this module only owns the words, so the tools and the wire cannot drift apart: its test holds every
// route of APP_API_ROUTES and every bound named here to the contract.

const L = APP_DATA_LIMITS;

/** The briefing, as Markdown an agent reads. */
export const APP_DATA_BRIEFING = `# Remembering data in a VibeField app

A published app keeps its data with VibeField, at the app's own address. The page needs no server, no key and no
package: it loads one small library from its own origin and calls it.

## 1. Declare what the app keeps, in vibefield.app.json

\`\`\`json
{
  "uses": ["data"],
  "rules": {
    "trips": { "read": "owner", "write": "owner" },
    "notes": {}
  }
}
\`\`\`

- Each key of \`rules\` is a collection (letters, digits, \`_\` and \`-\`; it starts with a letter; at most
  ${L.COLLECTIONS}). A collection that is not declared is refused.
- A rule names the least role it admits: \`owner\` (the person, on their own devices), \`member\` (people they
  invite, not built yet) or \`guest\` (anyone with a shared link). A missing half is \`owner\`.
- A guest meets none of the person's data in this version, whatever the rule says. What a guest types stays in their
  own browser (use the page's own storage for it).
- Publishing a new version keeps every row. A collection the new version no longer declares is kept, not served.

## 2. Load the library from the app's own address

\`\`\`html
<script src=".${APP_API.PREFIX}${APP_API.LIBRARY_CLASSIC}"></script>   <!-- from the app's root page; sets window.vf -->
\`\`\`

or, from a module at the app's root: \`import { vf } from ".${APP_API.PREFIX}${APP_API.LIBRARY_MODULE}";\`. Keep the
address RELATIVE to the app's root (a page one folder down writes \`..${APP_API.PREFIX}/…\`): through a shared link
the app lives under a path of its own, and an address starting with \`/\` would miss it. Do not bundle a copy. The
same build works on the Mac, on the phone and through a shared link.

## 3. Call it

\`\`\`js
const me = await vf.me();                 // { id, name, face, role: "owner" } · a guest is { role: "guest" }
const app = await vf.app();               // { id, name, version, rooms, collections }

const trips = vf.data.collection("trips");
const row = await trips.add({ city: "Osaka", nights: 3 });   // → { id, by, at, city, nights }
await trips.update(row.id, { nights: 4, note: null });       // a field set to null is removed
const one = await trips.get(row.id);                         // the row, or null
await trips.remove(row.id);

const page = await trips.list({ where: { city: "Osaka" }, orderBy: "nights", order: "desc", limit: 50 });
// page.rows, and page.next when more follow: list({ ..., after: page.next })

const stop = trips.watch((rows) => render(rows), { orderBy: "at" });   // live, on every device; stop() ends it
vf.status.on(({ room, state, detail }) => showBanner(state === "ok" ? "" : "Your Mac is not answering"));
\`\`\`

- For a retry, pass the same final argument \`{ requestId }\` to \`add\`, \`update\` or \`remove\`, with the same
  inputs, account and serving desktop. Save a unique id before submitting if you need to retry after a reload.
  Otherwise the library generates one and exposes it on \`error.requestId\`. Reusing an id for another write
  returns \`idempotency-conflict\`. If the committed row changed, \`reconcile\` means read again before acting.
- Every row carries \`id\`, \`by\` (who added it, as \`vf.me().id\`) and \`at\` (when, ISO 8601). An app may not write
  those three names.
- \`where\` matches equal values only. There is no SQL and no join.
- Two Macs that edited one field apart keep the later edit; two different fields both stay.

## 4. Say what failed

Every failure is a \`vf.VfError\` with \`code\`, \`room\`, \`state\`, \`detail\` and \`retryable\`:

| code | means |
|---|---|
| \`REFUSED\` | not this caller: \`state\` is \`no-login\`, \`guest\`, \`rule\`, \`foreign-page\` or \`removed-device\` |
| \`NOT_DECLARED\` | the room or the collection is not in vibefield.app.json |
| \`NOT_SWITCHED_ON\` | the person has not switched that room on |
| \`OVER_CAP\` | a bound was reached; \`detail\` names it |
| \`UNAVAILABLE\` | \`starting\`, \`storage\`, \`not-built\`, \`no-app\`, or \`unreachable\` (the Mac did not answer) |
| \`NOT_FOUND\` | no such row |
| \`INVALID\` | a body or a query the app sent cannot be read |

Show the state in words ("Your Mac is asleep"), never a blank screen. The page itself still loads.

## 5. Bounds

- A row: ${L.ROW_BYTES / 1024} KB of fields, ${L.ROW_FIELDS} fields. A collection: ${L.ROWS_PER_COLLECTION} rows.
  An app: ${L.APP_BYTES / (1024 * 1024)} MB of rows.
- A list page: ${L.PAGE_ROWS} rows. Calls: ${L.CALLS_PER_SECOND} a second per person per app, ${L.CALL_BURST} at once.
- Live: one stream per page (the library shares it), watching up to ${L.LIVE_COLLECTIONS} collections.

## Not in this version

Files, AI answers (\`vf.ai\`), agent runs, notices, asking the person, invited members, and anything offline: the
page asks a Mac every time, so with none awake it can neither save nor fetch.
`;
