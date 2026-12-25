# Data and threat boundary: customer-welcome

Status: APPROVED 2026-12-25. Target: workspace `stageAppBuilder` only.
Baseline: `f3b05e2` (untouched CDA export). Everything after it is a team change.

## Baseline findings

1. No idempotency. A redelivered event sends the welcome notification again.
2. The app keeps no delivery record, in State or in a database.
3. The event has no customer ID, so attempts cannot be tied to a customer.
4. The email goes only to the capture service. Logs hold operation, error type and status only.

## What is stored

| Data | Database Storage (history) | State (current status) | Logs |
|---|---|---|---|
| Attempt ID, HMAC of customer ID + `created_at` | yes, unique | yes | no |
| Customer key, HMAC of customer ID | yes | yes, as the key | no |
| Status: `received`, `delivered`, `failed` | yes | yes | no |
| Event and completion timestamps | yes | yes | no |
| Capture ID | yes | no | no |
| Error category (fixed list) and `resend_safe` flag | yes | no | category only |
| Email, name, address, payment data | never | never | never |
| Raw event, tokens, upstream response body | never | never | never |

Customer IDs are small integers, so a plain hash can be reversed by trying them all.
The keys therefore use HMAC-SHA256 with a secret, `CUSTOMER_KEY_SECRET`.
Changing that secret orphans existing history.

## Collection `welcome-delivery-history`

- Unique index: `{ attempt_id: 1 }`
- Lookup index: `{ customer_key: 1, event_at: -1 }`
- Region: `amer`, in the manifest and every `init()` call. Changing it later means deleting the database.

## Retry behaviour

The attempt is inserted as `received` before anything is sent.

| Existing attempt | On redelivery |
|---|---|
| none | insert, then send |
| `delivered` | skip, return 200 |
| `failed` before the email was posted | may send again under the same attempt ID |
| `received`, or failed while posting the email | do not resend: the service may already have it |
| database unavailable | send nothing, return 500 so the event is retried |

This prefers a missed welcome over a duplicate one.

## Who can invoke what

| Action | Access |
|---|---|
| `customer-welcome-notifier` | Commerce events only (`web: no`) |
| delivery history (new, read-only) | IMS token and org headers; accepts one validated customer ID |
| Admin menu page (new) | Any Admin user of this Commerce instance (no role permission) |

Changed 2026-12-25: the page was protected with `aclProtected`, but the app owner cannot grant role
permissions on the shared training instance, so the flag was removed. Any Admin user there can now look
up a customer ID and see delivery times, statuses and capture IDs. The page shows no names or emails.
Restore `aclProtected: true` before using this app outside the lab.

The history action itself still requires a valid IMS token for the org.
