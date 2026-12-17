# Backlog

**What is not built yet, in the order it should be built.** Acme is a made-up company, and this is
the backlog of its made-up website: a shop that sells refills for its products by subscription.

The areas are MONEY (it earns), SHOP (it helps people buy) and TRUST (it keeps them).

## Now

*What is closest to done, and what is waiting on a person.*

### AW7 ★ Remind people before a subscription renews — MONEY
**Status:** built · **Waiting:** the email copy checked against the terms · **Size:** S · **Type:** feature · **For:** person.sam · **Plan:** 3.3 · **Change:** customer

The terms promise an email at least 14 days before a yearly subscription renews.

- **Decided: 21 days ahead**, which leaves a week to spare on the promise.
- The reminder is recorded against the payment, so a job that runs twice sends one email.

**Done when:**

- [x] The email names the date, the amount and how to cancel.
- [x] Nobody is sent the same reminder twice.
- [ ] Someone has read the copy beside the terms.

### AW12 ★ Invoices as PDF — MONEY
**Status:** todo · **Size:** M · **Type:** feature · **For:** agent.claude · **Plan:** 3.4, 3.5

Business customers ask support for an invoice about ten times a week. Give each order a numbered
PDF on its page, and attach it to the receipt. AW10 decides what the VAT line says.

### AW9 ★ Pay by bank transfer — MONEY
**Status:** in progress · **Size:** M · **Type:** feature · **For:** agent.codex · **Plan:** 3.6

Larger orders are often paid by transfer. Show the account details and a reference at checkout, and
hold the order until the money arrives.

### AW10 VAT on orders from outside the UK — MONEY
**Status:** blocked · **Waiting:** the accountant's answer on sales to Ireland · **Size:** S · **Type:** feature · **For:** person.priya · **Plan:** 3.7

We charge UK VAT on everything. Find out what applies abroad before AW12 prints it on an invoice.

### AW15 Search that forgives spelling — SHOP
**Status:** in progress · **Size:** S · **Type:** feature · **For:** agent.claude

One search in six finds nothing, and most of those are a misspelling. Match close words, and suggest
the nearest product when nothing matches.

### AW17 The basket empties when you sign in — SHOP
**Status:** built · **Waiting:** a check on a phone, where it was reported · **Size:** S · **Type:** bug · **For:** person.sam · **Found:** production · **Change:** customer

The basket of someone signed out was dropped on signing in. It is now merged with the one saved on
their account, keeping the larger quantity where both have a product.

## Next

*Agreed, and ready for an agent to pick up.*

### AW13 Skip a delivery — SHOP
**Status:** todo · **Size:** M · **Type:** feature · **For:** agent · **Plan:** 4.1

People cancel because they have too much. Let them skip the next delivery instead, up to the day
before it is packed.

### AW14 A page for each delivery — SHOP
**Status:** todo · **Size:** M · **Type:** feature · **For:** agent · **Plan:** 4.2

Where it is, what is in it, and how to report something missing. AW13 adds its button here.

### AW18 Sign in without a password — TRUST
**Status:** todo · **Size:** M · **Type:** feature · **For:** agent.claude · **Change:** reviewed

A link by email, which also ends the password resets that fill the support queue.

### AW19 Delete an account and its data — TRUST
**Status:** todo · **Size:** S · **Type:** feature · **For:** agent

Support does this by hand today. Keep what tax law requires, and say what was kept.

## Later

### AW16 Gift subscriptions — SHOP
**Status:** todo · **Size:** L · **Type:** feature

Three, six or twelve deliveries, paid for once, that start when the person accepts.

### AW20 Reviews on product pages — SHOP
**Status:** todo · **Size:** M · **Type:** feature

Only from people who bought the product, with a reply from us where one helps.
