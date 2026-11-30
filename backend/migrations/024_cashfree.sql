-- 024 · A school may collect fees through Razorpay or Cashfree.
alter table school_gateways add column provider text not null default 'razorpay' check (provider in ('razorpay', 'cashfree'));
-- Cashfree has separate test and live addresses; Razorpay's key says which it is.
alter table school_gateways add column mode text not null default 'sandbox' check (mode in ('sandbox', 'production'));
