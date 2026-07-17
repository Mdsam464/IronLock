# RTDN Simulator — Manual Testing Guide

Endpoint: `POST /api/debug/simulate-rtdn`

Purpose: exercise the Google Play Real-Time Developer Notification (RTDN)
state machine **without** setting up Google Cloud Pub/Sub, uploading an AAB,
or making real Play Store purchases. Runs the exact same handler code as the
real webhook — so behaviour is 1:1 identical.

---

## Safety Model (why this is safe in prod)

1. **Endpoint 404s by default** — `IRONLOCK_DEBUG_TOKEN` must be non-empty
   in `/app/backend/.env`. When empty (production default), the route
   returns 404 with no attack surface.
2. **Bearer token required** — constant-time comparison, so timing attacks
   don't help.
3. **Device-ID whitelist** — only `device_id` values starting with `sim-`
   or `test-` can be simulated. Real production UUIDs (like
   `f47e5c3e-54cf-4075-9d4d-c57103ecfebf`) never match, so even a leaked
   debug token cannot touch real user data.
4. **Audit trail** — every simulation is written to `db.rtdn_events` with
   `source: "debug"`, and every `premium_users` row it mutates gets
   `simulated: true`.

Recommended pre-launch: **set `IRONLOCK_DEBUG_TOKEN=` (empty) in production
environments.**

---

## Setup (one-time)

```bash
# 1. Set a random token in /app/backend/.env
echo "IRONLOCK_DEBUG_TOKEN=$(openssl rand -hex 24)" >> /app/backend/.env

# 2. Restart backend
sudo supervisorctl restart backend

# 3. Export for convenience
export DBG_TOKEN=$(grep IRONLOCK_DEBUG_TOKEN /app/backend/.env | cut -d= -f2)
export BACKEND=http://localhost:8001
```

---

## Request Shape

```json
POST /api/debug/simulate-rtdn
Authorization: Bearer <IRONLOCK_DEBUG_TOKEN>
Content-Type: application/json

{
  "kind": "subscription" | "one_time" | "test",
  "notification_type": 4,               // see tables below (omit for kind=test)
  "product_id": "ironlock_monthly",     // required for sub/one_time
  "purchase_token": "sim-tok-1",        // required for sub/one_time
  "device_id": "sim-alice",             // required for sub/one_time, MUST start with sim- or test-
  "expiry_ms": 1786000000000,           // optional; subscription expiry override
  "seed_purchase": true                 // default true; auto-creates the premium_users row
}
```

**Response** includes: `audit_id`, the raw `handler_response`, and the
resulting `premium_state_after` row from `premium_users` — perfect for asserting
state transitions in scripts/CI.

---

## Notification Types

### Subscription (`kind: "subscription"`)
| Code | Name | Resulting `status` |
|------|------|--------------------|
| 1 | SUBSCRIPTION_RECOVERED | `active` |
| 2 | SUBSCRIPTION_RENEWED | `active` |
| 3 | SUBSCRIPTION_CANCELED | `canceled` |
| 4 | SUBSCRIPTION_PURCHASED | `active` |
| 5 | SUBSCRIPTION_ON_HOLD | `on_hold` |
| 6 | SUBSCRIPTION_IN_GRACE_PERIOD | `grace` |
| 7 | SUBSCRIPTION_RESTARTED | `active` |
| 8 | SUBSCRIPTION_PRICE_CHANGE_CONFIRMED | `active` |
| 9 | SUBSCRIPTION_DEFERRED | `active` |
| 10 | SUBSCRIPTION_PAUSED | `paused` |
| 11 | SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED | `active` |
| 12 | SUBSCRIPTION_REVOKED | `revoked` |
| 13 | SUBSCRIPTION_EXPIRED | `expired` |

### One-time (`kind: "one_time"`)
| Code | Name | Resulting `status` |
|------|------|--------------------|
| 1 | ONE_TIME_PRODUCT_PURCHASED | `lifetime` |
| 2 | ONE_TIME_PRODUCT_CANCELED | `revoked` |

### Test (`kind: "test"`)
Sends `{ "testNotification": { "version": "1.0" } }` — mirrors Play Console's
"Send test notification" button. Returns `handled: "test"`.

---

## Example: Full Subscription Lifecycle

```bash
DID="sim-alice-monthly"
TOK="sim-tok-alice-1"

# 1. Purchase
curl -X POST $BACKEND/api/debug/simulate-rtdn \
  -H "Authorization: Bearer $DBG_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"subscription\",\"notification_type\":4,
       \"product_id\":\"ironlock_monthly\",\"purchase_token\":\"$TOK\",\"device_id\":\"$DID\"}"

# 2. Payment fails → grace period
curl -X POST $BACKEND/api/debug/simulate-rtdn \
  -H "Authorization: Bearer $DBG_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"subscription\",\"notification_type\":6,
       \"product_id\":\"ironlock_monthly\",\"purchase_token\":\"$TOK\",\"device_id\":\"$DID\"}"

# 3. Grace expires → on hold
curl -X POST $BACKEND/api/debug/simulate-rtdn \
  -H "Authorization: Bearer $DBG_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"subscription\",\"notification_type\":5,
       \"product_id\":\"ironlock_monthly\",\"purchase_token\":\"$TOK\",\"device_id\":\"$DID\"}"

# 4. User fixes card → recovered
curl -X POST $BACKEND/api/debug/simulate-rtdn \
  -H "Authorization: Bearer $DBG_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"subscription\",\"notification_type\":1,
       \"product_id\":\"ironlock_monthly\",\"purchase_token\":\"$TOK\",\"device_id\":\"$DID\"}"

# 5. Refund → revoked
curl -X POST $BACKEND/api/debug/simulate-rtdn \
  -H "Authorization: Bearer $DBG_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"subscription\",\"notification_type\":12,
       \"product_id\":\"ironlock_monthly\",\"purchase_token\":\"$TOK\",\"device_id\":\"$DID\"}"
```

Between each call, inspect the DB state:
```bash
# Register the simulated device to get an auth token, then check premium status
REG=$(curl -sX POST $BACKEND/api/devices/register -H 'Content-Type: application/json' \
        -d "{\"device_id\":\"$DID\"}")
TOKEN=$(echo "$REG" | jq -r .device_token)

curl -s "$BACKEND/api/premium/status?device_id=$DID" \
  -H "Authorization: Bearer $TOKEN" | jq
```

---

## Cleanup

```bash
# Remove all simulated data from Mongo
python3 -c "
from pymongo import MongoClient
db = MongoClient('mongodb://localhost:27017')['ironlock_db']
pat = {'\$regex': '^(sim-|test-)'}
for coll in ['premium_users','devices','focus_stats','whitelist','blocklist','lock_sessions']:
    db[coll].delete_many({'device_id': pat})
db.rtdn_events.delete_many({'source':'debug'})
db.premium_orders.delete_many({'source':'debug'})
print('cleaned')
"

# Disable the endpoint (production default)
sed -i 's/^IRONLOCK_DEBUG_TOKEN=.*$/IRONLOCK_DEBUG_TOKEN=/' /app/backend/.env
sudo supervisorctl restart backend
```
