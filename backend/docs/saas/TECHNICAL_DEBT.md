# Technical debt

| # | Debt | Why it matters | Effort |
| --- | --- | --- | --- |
| 1 | Business rules and SQL inside route files | Hard to reuse and test | Medium |
| 2 | Parent module imports other modules' route files | Changes ripple | Small |
| 3 | Widespread `any` for database rows | Type errors reach runtime | Medium |
| 4 | No response schemas on most routes | Weak API contract | Medium |
| 5 | No CI | Tests run only when someone remembers | Small |
| 6 | No lint or formatting rules | Uneven code | Small |
| 7 | No unit tests for the front ends; browser tests only | Slow feedback | Medium |
| 8 | Plan marketing text is not tied to what the plan allows | Promises can differ from the product | Small |
| 9 | Website text and SEO data kept in code | Edits need a developer | Later |
| 10 | Windows-only local start script with a fixed PostgreSQL path | Other machines need manual setup | Small |
| 11 | Docker image and server instructions not tried after the folder change | Deploy could fail | Small |
| 12 | Code is not on any remote repository | A disk failure loses it | Very small |

Also see the medium findings in [SECURITY_AUDIT.md](SECURITY_AUDIT.md).
