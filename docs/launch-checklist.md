# Public beta launch checklist

Keep this checklist with the release record. The owner should attach the evidence and date for each item. The local results are in [the Milestone 3 report](milestone-3.md).

## Before opening staging

- [ ] Choose a domain and region, set the PostgreSQL connection budget and select the allowed beta cohort. Set a latency/error budget for timed answers and a backup recovery objective.
- [ ] Configure separate staging secrets, verified mail sender, monitored public contact address and exact Google callback. Run deployment preflight. Verify DNS, TLS, redirects, cookie settings and security headers behind the real proxy.
- [ ] Restrict database and role-management access. Provision named, verified operators and rehearse removing a role from a signed-in account.
- [ ] If deploying Docker, build and start the image on the target platform. Restart both containers with the volume retained. Check migrations, HTTP health, cron and logging. For Vercel, inspect the deployed routes, function timeout, schedule precision, pooler mode and regional cold starts.

## Content, security and legal acceptance

- [ ] Obtain live TMDB authorization for the actual use. Verify the approved logo and credit in the Credits dialog. Review any commercial licensing and artwork obligations with the owner. [TMDB usage and attribution](https://developer.themoviedb.org/docs/faq)
- [ ] Complete the live import before initial publication. Record eligible count (at least 5,000), import duration and distributions across genres, countries, decades, popularity and difficulty. Spot-check international names, cast, aliases and poster failures.
- [ ] Verify today's edition and at least 30 future slots. Rehearse replacing a draft, approving its revision, repeated cron execution and a delayed UTC rollover. Check that ordinary players cannot read unreleased content.
- [ ] Deliver verification, resend and recovery mail to real test inboxes. Verify expiry, replay rejection, old-password rejection and revocation on two devices. Complete real Google consent and collision handling at the staging callback. Finish an anonymous challenge during an email/provider outage.
- [ ] Review the privacy and terms pages, operator identity, contact method, applicable law and retention choices. Have the owner approve the published text and the policies for disputes, appeals, ranking reversals and backup expiry.

## Release evidence and decision

- [ ] Restore an encrypted backup of an authorized anonymized staging copy into a separate database. Compare score totals, deadlines, accounts, guest histories and immutable snapshots. Record achieved recovery time and recovery point.
- [ ] Verify that backups expire at the chosen age in every location. Schedule daily retention and backups. Test a failed-job alert, mail-delivery alert and restore from the last successful archive.
- [ ] Measure the actual hosting stack under representative mixed traffic with 100, 500 and 1,000 players. Include network latency, pool pressure, cold starts, locks, provider quotas and browser rendering. Compare p95/p99 and errors with the agreed beta budget. Limit admission if the budget is exceeded.
- [ ] Review the complete mobile and desktop game on actual devices, including screen-reader labels, keyboard-only play, contrast, reduced motion, sharing, account recovery and archives. Inspect social previews on the final domain.
- [ ] Re-run strict TypeScript, lint, the production build, both database suites, the browser suite and migration checks for the release commit. Review dependency advisories and operator permissions.
- [ ] Rehearse the release rollback and assign someone to monitor the first turnover. Obtain explicit owner authorization before routing public traffic.
