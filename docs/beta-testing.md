# Seven-day private beta

Recruit 10–30 consenting movie fans through the owner. Include casual and frequent viewers, different film traditions, iOS/Android and desktop users, and people who play with a keyboard or assistive technology. The release record currently has zero enrolled research participants and no player findings. Use a private feedback channel and the protected staging host. Participation, feedback and sharing are optional.

## Cohort and collection

Use a dedicated clean beta database with the licensed catalog. Keep engineering smoke tests, password recovery exercises and load runs on a separate database/hostname. Keep owner/editor/operator identities outside the roster. Only the operator can enroll a participant via SQL. A client flag, IP address, user agent or automated account creation cannot enroll anyone. Canonical eligibility for the actual game remains independent of beta measurement.

After consent, have the player visit the lobby and register/verify or identify their existing player privately. For a verified account use the following in the staging SQL console with bound parameters (or psql variables set locally). Set the date to the first consented UTC edition. The game route must have linked the account to its player. Verify one row was returned. For guest-first participants, enroll their identified guest player UUID directly before play, or agree to link it on the same day before sharing. Never request a session cookie. A guest who declines linking and cannot be identified can still provide qualitative feedback.

```sql
INSERT INTO beta_participants(user_id, first_day)
SELECT u.id, :'consent_day'::date FROM users u JOIN auth_user a ON a.id=u.account_id
WHERE a.id=:'consenting_account_id' AND a."emailVerified"
  AND NOT EXISTS (SELECT 1 FROM editorial_roles r WHERE r.account_id=a.id)
ON CONFLICT DO NOTHING RETURNING first_day;
```

Consent follows an enrolled guest when history is linked. The reporting view requires an enrolled player, a canonical official game on or after the consent day, and no current editorial role. Never reuse a participant's account for automated tests or promote it to operator. Use the export to verify the linked history. On withdrawal or at the agreed end of collection, privately save approved aggregates, delete the share markers for that player's games and the enrollment in one transaction. Account deletion cascades both. Agree retention of aggregates, feedback and backups with the owner before enrollment. Separate contact details from feedback. Avoid request bodies, raw guesses, browsing trails, cross-site tracking, IPs and third-party analytics.

## Sessions and observations

| Day | Participant task | Observer records |
| --- | --- | --- |
| 1 | Enter as a new guest on a phone, read the rules without coaching, play the daily seven and return to the lobby. | Time to first film, unclear instructions, first-round recognition, complete/incomplete and last round. |
| 2 | Return unaided. Choose familiar performers and a less obvious credited performer. | D1 return, cast/alias surprises, clarity of points and whether the reveal explains the result. |
| 3 | Play on ordinary mobile Wi-Fi or cellular. Reload during a round and pause between rounds. | Displayed time and outcome, perceived lost seconds, retry experience, keyboard and viewport behavior. |
| 4 | Opt in to an account if desired. Resume an active round on a second device. | Recognition of the same edition, original deadline and result. Keep timed play possible for guests. |
| 5 | Complete a challenge on a smaller screen or with keyboard/screen reader. Try a native-name alias. | Focus, legibility, poster failure, real disputes with edition/round/credited role and actual device. |
| 6 | Review results and try spoiler-free copy/native share to a private destination if desired. | Copy/share success, cancellation, accessibility, unexpected spoilers and whether score differences make sense. |
| 7 | Play without prompts, then answer the short questionnaire. | Return motivation, accessibility of openings, middle-round challenge, final-round answerability and repeated themes. |

Observe one additional unprompted UTC return on first-play date **plus seven**. A day-one starter reaches that observation on the eighth calendar day. Delay reporting until the whole observation day has closed. Newer cohorts need their own maturity dates.

## Measurement and calibration

Run privately against the cohort database after midnight UTC. Save a dated aggregate export with the release SHA and count of consented players. The query uses a consistent read-only snapshot. The editorial dashboard's operational totals cover all official traffic and serve a different purpose.

```sh
psql "$STAGING_READONLY_DSN" -X -v ON_ERROR_STOP=1 -f scripts/beta-report.sql
```

| Measure | Denominator / interpretation |
| --- | --- |
| Starts and completions | One canonical official game per player and date. Completion is a recorded seventh result, including a player who leaves before opening the results screen. |
| Abandonment by round | Count of closed-edition starts with no finish, grouped by last round reached. Divide by starts or by that round's reached count and label the choice. A departure during reveal is included. |
| Accuracy and timeout | Correct or recorded timeout divided by resolved attempts in that round. Show reached, resolved, skips and unresolved gaps when interpreting the rates. A closed browser may leave an unresolved round. |
| Duration and scores | Mean elapsed seconds from first start to finish includes pauses. Mean score and 100-point bands use completed games normalized to 700 available points. The final band includes 700. |
| Actor answers | Count and percentage of correct picks per edition/round/actor, paired with frozen awarded points. Unmatched free text is discarded. |
| Sharing | Distinct finished editions with confirmed native-share handoff or clipboard write divided by finishes. A cancelled share, manual copy or lost telemetry request can go unobserved. This measures use of the feature, not recipients. |
| D1/D7 retention | Returned on the exact UTC date +1/+7 after the participant's first eligible start divided by starters whose entire observation day has elapsed. Show numerator and denominator. No mature starters produces a null percentage. |

Before day one, capture `npm run catalog:coverage -- --forecast` privately. Pair predictions with the exact film ID, edition and round that was subsequently published. Save a replacement forecast for any changed draft. Retrospective forecasts can incorporate later film evidence. Exclude changed/unmatched slots from prediction error. Use the private snapshot titles and cast billing to review anomalies.

- **Difficulty.** The M1.5 simulation estimated 83.6% opening-round and 30.4% closing-round success. These are hypotheses. For each round show reached/resolved, correct, recorded timeouts and abandonments, with a binomial interval or raw counts. Review film-level forecast minus observed accuracy, the slope through all seven rounds, and shifts by decade, country and genre. Ask casual players about the first film even when they guess correctly. Review repeated failures and disputed credits individually.
- **Rarity.** Join observed actor IDs to the frozen cast, including eligible actors with zero picks. Compare the most-chosen lead's share and points with less-remembered credited actors. Compare score distributions for voluntarily self-described casual/enthusiast groups only with sufficient consent and group size. Check several examples with participants. Versions 2 and 3 use an 80-pick prior. For version 3, record the six award counts and Deep Cut frequency by cast size. Small counts warrant review, and a single choice offers little evidence about the true pick probability.
- **Decisions.** Ten to thirty participants over seven days yield at most 70–210 starts, often fewer. Report counts and uncertainty, avoid individual identification and suppress small cells in externally shared summaries. Treat a recurrent timer error, privacy issue, inaccessible control or incorrect frozen outcome as an actionable case even with small samples. For model tuning, collect additional editions/cohorts where uncertainty is large. Use future drafts and prospective model versions. Preserve every published edition, frozen weight and historical point.

## Feedback questionnaire

1. Which opening movie did you recognize, and could you name a cast member in time?
2. Which round felt like the largest difficulty jump? What made the last movie answerable or obscure?
3. Did a credited name or alias receive an unexpected result? Give edition, round and performer.
4. Did the timer, a reload or a connection interruption affect an answer? What did the screen show?
5. Did a common and a rare pick earn the points you expected? Give one example.
6. What was difficult to read, tap, hear or navigate on your device? Did sharing reveal anything unexpected?
7. Would you return tomorrow? What is the main reason?

The owner records issue, severity, affected edition/device, reproducibility, resolution and retest. Close material findings or hold admission. Dated participant evidence and the owner's release decision are required for the beta gate.
