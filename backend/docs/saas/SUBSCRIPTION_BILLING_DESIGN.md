# Subscription and billing

## What exists

- `plans`: price per student per year, yearly minimum, student limit, trial days, public, self-serve. Managed by the platform admin.
- `signup_orders`: one purchase from the website, with GST amount; the school is created after verification; the Razorpay webhook can complete it too. Safe to repeat.
- `schools.plan` and `schools.paid_until`.
- Platform billing screen: an estimate per school. It is not an invoice.

## What does not exist

Enforcement of limits or expiry (proven), trial end, renewal, reminders, recurring payments, upgrade or downgrade with proration, feature gating, tax invoices, credit notes, refunds, failed-payment handling, payment history for the school.

## Proposed model

```
plans ── plan_entitlements (feature or limit, value)
schools ── subscriptions (plan, state, period start/end, cycle, price agreed)
              ├─ subscription_invoices (number, base, GST, total, status, GSTIN)
              └─ subscription_payments ── payment_events (every webhook, once)
```

States: `trialing → active → past_due → read_only → cancelled`.

| From | When | To |
| --- | --- | --- |
| trialing | payment | active |
| trialing | trial ends | past_due |
| active | period ends unpaid | past_due |
| past_due | grace days pass | read_only |
| past_due, read_only | payment | active |
| any | school asks, or platform decides | cancelled, with data export |

Rules:

- The server works out every amount; the price agreed is stored on the subscription so later price changes do not alter it.
- `read_only` keeps reading and export open: a school's records are not held hostage.
- Entitlements are checked in one place on the server.
- Existing schools are migrated as `active` with their current plan and no new limits until the owner decides.
- Renewal starts with payment links and reminders; automatic mandates later if needed.

School fee money is a separate matter from subscription money. See finding C3.

Owner decisions needed: grace period, features per plan, monthly rule, GST details, refund policy.
