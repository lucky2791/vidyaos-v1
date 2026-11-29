# Scalability

**No load test has been run**, so there is no known capacity figure. Everything below comes from reading the code.

## What limits growth

| Item | Effect | Action |
| --- | --- | --- |
| Rate limits, cache, error list in process memory | Wrong behaviour with several API servers | Shared store when a second server is added |
| Job claiming (finding H4) | Duplicate messages with several workers | Fix before scaling |
| Daily fee job: schools one after another, every 10 minutes | Gets slower with many schools | One job per school in the queue |
| Invoice generation: a few statements per student in one transaction | Long locks for large schools | Batch inserts, run as a background job |
| Outside-service settings read from the database on each use | Extra queries | Cache for a short time |
| Pool of 10 connections per process | Queueing under load | Measure, then size or add a pooler |
| One database, one server | Single points of failure | Managed database with point-in-time recovery |
| No metrics or alerts | Problems are found by users | Health checks, error tracking, queue depth alert |

## Order of work

1. Measure: load test attendance marking in the morning peak, dashboards, invoice generation and fee payment.
2. Fix job claiming and make the worker a separate process.
3. Add monitoring and a restore drill.
4. Only then run more than one API server, with shared rate limits.

Microservices, sharding and a separate queue product are not justified by anything seen so far.
