---
title: Setting up online fee payment with UPI
category: Fees
date: 2026-11-06
description: The steps a school follows to accept fees by UPI and cards through a payment gateway, and what to check before announcing it to parents.
---

Taking fees online needs a payment gateway account in the school's or trust's name.

## 1. Open a gateway account
VidyaOS works with Razorpay. Keep the registration papers, PAN, bank account details and authorised signatory documents ready. The gateway decides what it needs and how long approval takes.

## 2. Add the keys
The key ID, key secret and webhook secret are entered on the platform's Integrations screen. Never share them in chats or email.

## 3. Add the webhook
In the Razorpay dashboard, add the webhook address of your VidyaOS server with the event for captured payments. This records a payment even if a parent closes the app midway.

## 4. Switch it on for the school
In the school's settings, choose Razorpay as the payment gateway and turn on online payment.

## 5. Test with a small amount
Pay one real small invoice, check the receipt in the app, and check that the money appears in the gateway dashboard.

## Charges
Gateways charge for transactions. Read Razorpay's current charges and decide whether the school bears them.
