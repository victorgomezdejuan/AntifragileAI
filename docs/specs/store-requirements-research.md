# Feature Implementation Spec: App Store and Google Play requirements are known and recorded

## Source Feature

- `id`: store-requirements-research
- `area`: platform
- `depends_on`: none
- `status`: not_started (at planning time, 2026-12-17)
- `source`: `feature_list.json`
- Phase: 2 (safety, privacy and legal; gate for `closed-beta`, which lists this feature in its `depends_on`).

## Goal

Before the first store submission, record in `docs/risks-and-open-questions.md` the App Store (Apple) and Google Play rules that apply to AntifragileAI. AntifragileAI is a local-first wellbeing and decision app with no accounts. It sends Dilemma text to an LLM provider (Anthropic) through a proxy, detects crisis signals and shows help resources, sends optional anonymous beta events and is localized in ES and EN. Every rule needs an official source and the access date. Each requirement must end in exactly one of three outcomes:

1. **already met**: cite the accepted feature or file that meets it;
2. **needs a change in the app or the submission**: map it to an existing `not_started` feature, or add a new `not_started` feature to `feature_list.json`;
3. **not applicable**: give a reason.

This is documentation only. No product code, configuration or dependency changes.

## Non-Goals

- No changes to `app/`, `src/`, `proxy/`, `app.json`, `package.json`, `eas.json` or i18n catalogs. Privacy policy text, the disclaimer, `PrivacyInfo`/manifest config, bundle ids and age-rating answers are all done in the features this research maps to.
- No filling-in of App Store Connect or Play Console forms, and no store accounts. Those are human steps.
- No legal advice or legal sign-off. Anything that needs a lawyer is recorded as a human step in the mapped feature.
- No GDPR / Anthropic retention research. That is the separate Research Task item, which stays open.
- Do not change the `status`, `verification` or `depends_on` of existing features. The two exceptions are listed in D4.

## Job Story

When I prepare the first TestFlight / Play testing submission of an AI wellbeing app with crisis detection,
I want to know which store rules apply and what each one requires from the app,
so I can build those changes before the closed beta instead of finding out through a rejection.

## Users And Permissions

- End user: no visible change.
- Implementer: has web access (search/fetch) and must only read official pages. Edits only `docs/risks-and-open-questions.md`, `feature_list.json` (this entry, new entries, and the D4 exceptions) and `PROGRESS.md`.

## Decisions (planner)

- **D1: Location and format.** Add a new `## Store Requirements (App Store and Google Play)` section to `docs/risks-and-open-questions.md`, placed just before `## Research Tasks`. It holds a short intro (date, scope, app profile assumed) and one table with exactly these columns:
  `| ID | Store | Topic | Requirement (paraphrase) | Source (official URL) | Applies? | Outcome |`
  - `ID`: `SR-01`, `SR-02`, … Each row starts with `| SR-` (the check command in the Verification Plan depends on this).
  - `Store`: `Apple`, `Google` or `Both`. Use `Both` only when each store has its own cited URL in the same row.
  - `Applies?`: `yes`, `no` or `conditional` (in that case, state the condition in the Outcome).
  - `Outcome` (last column) must start with one of:
    - `met:` followed by an accepted feature id in backticks and/or a file path;
    - `change:` followed by one or more `not_started` feature ids in backticks;
    - `n/a:` followed by a reason.
  - Below the table, a sentence states that every source was accessed on **2026-12-17**. A row whose page shows a different "last updated" date notes that date in parentheses.
- **D2: Allowed sources.** Only official Apple/Google pages are allowed as sources: `developer.apple.com`, `support.apple.com`, `www.apple.com`, `support.google.com` (googleplay / android paths), `play.google.com` (`/about/developer-content-policy` etc.), `developer.android.com`, `developers.google.com`. Expo docs, blogs and forums may help find a rule but are never the cited source. **Nothing may be asserted without a source.** If an official page for a topic in the table below cannot be found or fetched, add a row with `Applies?` = `conditional` and an Outcome that says what is unverified and which human step resolves it. Never fill the gap from memory.
- **D3: Mandatory topics.** Each topic needs at least one row per store, or a row explaining why that store has no such rule (still citing the page searched). The topics come from the verification and the app profile:

  | # | Topic | Hints to check (verify, do not assume) |
  | --- | --- | --- |
  | T1 | Age rating | Apple age rating questionnaire in App Store Connect (current rating tiers and questions, e.g. medical/wellness topics, unrestricted web access, AI/chat features); Google IARC content rating questionnaire. |
  | T2 | Health / wellbeing claims and disclaimers | Apple App Review Guidelines section 1.4 (physical harm, medical); Google Play Health apps policy / health declaration form in Play Console; "not medical advice" wording. |
  | T3 | Crisis / self-harm content | Whether either store requires or recommends specific behavior for suicide/self-harm content or crisis resources (relates to `help-resources-review`, `crisis-patterns-review`, `persist-llm-crisis-flag`). |
  | T4 | Privacy declarations | Apple App Privacy details ("nutrition label") and privacy manifest (`PrivacyInfo.xcprivacy`, required-reason APIs); Google Play Data safety form. The rows must cover the app's real data flows: Dilemma text to proxy/Anthropic (not stored), installation token, beta events with consent, no accounts. |
  | T5 | Privacy policy | Policy URL required in App Store Connect and Play Console, and accessible inside the app (maps to `privacy-policy-disclaimer`). |
  | T6 | Sharing data with third-party AI | Apple guideline 5.1.2 (disclosure/consent for sharing personal data, including with third-party AI if stated there); Google User Data policy (prominent disclosure and consent). |
  | T7 | AI-generated content | Google Play AI-Generated Content policy (e.g. any in-app reporting/flagging requirement) and the matching Apple guidance, if any. |
  | T8 | Account and data deletion | Apple 5.1.1(v) and Google account deletion requirement: probably `n/a` (no accounts), with any data-deletion expectation mapped to `delete-all-data` (accepted). Also check whether data export is required (`local-data-export`). |
  | T9 | Beta distribution | TestFlight external testing / Beta App Review; Google Play testing tracks and any minimum testers/days rule for new personal developer accounts (maps to `closed-beta`, `release-build-config`). |
  | T10 | Build and technical submission rules | Encryption export compliance (HTTPS only); Google Play target API level; developer account verification; minimum functionality / app completeness, including reviewer notes for a no-login app that depends on a proxy. |

  The implementer may add rows for other relevant rules found on the official pages (e.g. EU DSA trader status, user-generated content). Every extra row must have a source.
- **D4: Mapping and new features.**
  - Prefer mapping to these existing `not_started` features before adding new ones: `privacy-policy-disclaimer` (T5, T6, Data safety/App Privacy wording), `release-build-config` (T10, privacy manifest config, bundle ids), `closed-beta` (T9, form filling at submission), `help-resources-review` / `crisis-patterns-review` / `persist-llm-crisis-flag` (T3), `local-data-export` (T8, if relevant), `accessibility-pass`, `llm-proxy-deployment`. Accepted features (`delete-all-data`, `onboarding-disclaimer`, `crisis-signal-interruption`, `beta-anonymous-events`) can only be used with `met:`.
  - A requirement needs a new feature only when no existing feature's `title`/`user_visible_behavior` covers it. A likely candidate is an in-app way to report AI-generated content, if T7 confirms that requirement. Another is preparing the store form answers (App Privacy, Data safety, age rating, health declaration) as a doc, if `closed-beta` does not cover it. Each new entry has every required field (`id`, `area`, `title`, `user_visible_behavior`, `depends_on`, `status: "not_started"`, `verification` (non-empty, checkable), `evidence: []`) and a `notes` field that starts with its phase and cites `SR-xx`. Insert it just before `closed-beta`.
  - **Exception 1:** if a new feature gates the store beta, append its id to `closed-beta.depends_on`.
  - **Exception 2:** when a requirement maps to an existing `not_started` feature whose verification does not mention it, append one sentence to that feature's `notes` (`Store requirements: SR-xx in docs/risks-and-open-questions.md.`). Never rewrite existing text.
  - Record both exceptions in this feature's evidence (**[human review]**).
- **D5: Housekeeping in the same doc.**
  - In `## Research Tasks`, replace the line "App Store / Google Play requirements for AI wellbeing apps with crisis detection." with a pointer to the new section (done 2026-12-17).
  - In the `Disclaimer text pending legal/user review` risk row, replace "GDPR and App Store / Google Play may require a linked privacy policy" with the confirmed SR ids. Leave the rest of that row unchanged.
- **D6: Language.** English, the repository's document language (`AGENTS.md`: technical documentation in English). The brief that launched the planner said "Spanish", but that note is outdated since PR #43.

## Acceptance Scenarios

### Scenario 1: The section exists and is complete
Given `docs/risks-and-open-questions.md`
When a reader opens `## Store Requirements (App Store and Google Play)`
Then they find the access date 2026-12-17 and one table with the D1 columns, and every topic T1–T10 has at least one Apple row and one Google row.

### Scenario 2: Every row is sourced and resolved
Given the table
When the check command in the Verification Plan runs
Then it exits 0: every `| SR-` row has an allowed official URL; its Outcome starts with `met:`, `change:` or `n/a:`; and every feature id in backticks exists in `feature_list.json`.

### Scenario 3: Changes go into the backlog
Given a row with `change:`
When the validator runs `node scripts/features.mjs show <id>`
Then the feature exists with status `not_started` (a new one has a checkable verification and a note citing its SR id), and `node scripts/check-feature-list.mjs` passes.

### Scenario 4: Missing source
Given a topic for which no official page was found
Then its row says `conditional` and names the unverified point and the human step. It does not make an unsourced claim.

## Repository Research

### Files Inspected
- `feature_list.json` (via `scripts/features.mjs`): this entry; all 36 `not_started` entries used for the D4 mapping; `closed-beta.depends_on` includes this feature.
- `docs/risks-and-open-questions.md`: sections `Risks` (disclaimer row mentions the stores) and `Research Tasks` (source of this feature).
- `scripts/check-feature-list.mjs`: required fields and dependency rules for new entries.
- `CONSTRAINTS.md`, `AGENTS.md`, `PROGRESS.md` (summary).
- `app.json`: no bundle id/package yet; `ios.supportsTablet: true`; no `PrivacyInfo` config. This is relevant to T4/T10, with changes mapped to `release-build-config`.
- `docs/technical-discovery.md:46`: beta planned through TestFlight and Google Play Internal Testing.
- `src/i18n/locales/en.ts` (`disclaimer.*`, `settings.betaEvents.*`): what the app currently tells users about the proxy, Anthropic and beta events.
- `app/` routes: `settings`, `disclaimer`, `delete-data`, `help-resources`, `onboarding`. Evidence for `met:` rows.

### Existing Patterns To Follow
- Decisions are recorded in `docs/risks-and-open-questions.md` with the feature id and date.
- Feature entries follow the shape and `notes` phase convention of the existing post-MVP entries.

### Current Gaps
- No automated test reads `docs/risks-and-open-questions.md`. The table is checked with the ad-hoc command below. Do not commit a new script or test for it.

## Technical Approach
Research each topic on the official pages (D2) and write one paraphrased requirement per row. Do not paste long quotes; a short quote of up to 25 words is allowed when the exact wording matters. Decide the outcome by comparing against the app's actual behavior (files above), then map or add features (D4). Finish with the housekeeping (D5), the verification commands and the evidence.

## Expected File Changes
- `docs/risks-and-open-questions.md`: modify (new section, Research Tasks line, risk row wording).
- `feature_list.json`: modify (this entry's evidence/status; new `not_started` entries; D4 exceptions only).
- `PROGRESS.md`: modify (session entry; open items such as unverified sources or human steps).
- `docs/evidence/store-requirements-research/evidence.md`: create only on acceptance (feature-flow).

## Visual Design Impact
- UI involved: no. Design source: not applicable.

## Durable Documentation Impact
- `ARCHITECTURE.md`: not needed. No layers or boundaries change.
- `CONSTRAINTS.md`: not needed. The requirements turn into features. A MUST rule can be added later by the feature that implements it.
- `AGENTS.md`: not needed. No workflow change.
- `docs/technical-discovery.md`: not needed, unless the research shows that the line-46 beta channel plan is impossible. In that case, add one line pointing to the SR id.

## Product Rules Impact
- Heuristic Engine deterministic; LLM never classifies: n.a. (no code). T7 rows must not propose that the LLM classify.
- Ventana gate (Pre-mortem, Containment Plan, bounded L_max): n.a.
- Sealed Reasoning immutable/hidden: n.a.
- No invented probabilities / "% confidence": n.a. for code. If a store form asks about AI accuracy claims, the Outcome must keep the "no invented probabilities" stance.
- Dilemma content stays on device; proxy does not log bodies: applies to content only. The T4/T6 rows must describe the real flow (text goes to the proxy and Anthropic, is not stored by the proxy, and Anthropic retention is unverified). They must not claim more than the code and `CONSTRAINTS.md` guarantee.
- Crisis signals interrupt and show help resources: applies to content only. T3 rows map to the existing crisis features and do not weaken them.
- All UI text through i18n ES/EN: n.a. (no UI). New features that add UI must mention ES/EN in their verification.
- `CONSTRAINTS.md` rules touched: **feature_list.json consistency** (`scripts/check-feature-list.mjs` must pass; do not relax it). Mentioned for accuracy in the outcomes: **no Dilemma content outside `antifragile.db`**, **proxy does not log bodies**, **every new local store in `deleteAllData`**, **beta events only with explicit consent**, **`DISCLAIMER_VERSION` bump on disclaimer change** (relevant to features mapped from T5/T6, not done here).

## Implementation Plan
1. Run `./init.sh` (baseline) and set this feature to `in_progress`.
2. Research T1–T10 for Apple, then for Google, on official pages only. Note the URL and any "last updated" date.
3. Write the section and table (D1), with an outcome for each row.
4. Add or annotate features (D4), then run `node scripts/check-feature-list.mjs`.
5. Do the housekeeping (D5). Run the check command, the negative checks and `./init.sh`, then record the evidence.

## Implementation Tasks
- [ ] Baseline `./init.sh`; set status to `in_progress`.
- [ ] Apple rows for T1–T10, with sources.
- [ ] Google rows for T1–T10, with sources.
- [ ] Outcomes; mapping; new feature entries; `closed-beta.depends_on` and `notes` appends.
- [ ] Research Tasks line and disclaimer risk row updated.
- [ ] Check command, negative checks, `./init.sh`; evidence in `feature_list.json`; `PROGRESS.md` entry.

## Verification Plan
- **Table check** (run from the repo root; expected output `N rows, 0 bad` and exit 0):
  ```bash
  node -e "const fs=require('fs');const ids=new Set(require('./feature_list.json').map(f=>f.id));const rows=fs.readFileSync(process.argv[1],'utf8').split('\n').filter(l=>l.startsWith('| SR-'));let bad=0;for(const r of rows){const c=r.split('|').map(s=>s.trim());const last=c[c.length-2];const url=/https:\/\/(developer\.apple\.com|support\.apple\.com|www\.apple\.com|support\.google\.com|play\.google\.com|developer\.android\.com|developers\.google\.com)\//.test(r);const feats=[...last.matchAll(/\x60([a-z0-9-]+)\x60/g)].map(m=>m[1]);const ok=/^(met|change|n\/a):/i.test(last);if(!url||!ok||(/^change:/i.test(last)&&feats.length===0)||feats.some(f=>!ids.has(f))){bad++;console.log('BAD',c[1])}}console.log(rows.length,'rows,',bad,'bad');process.exit(bad||!rows.length?1:0)" docs/risks-and-open-questions.md
  ```
- **Topic coverage (manual, validator):** for each of T1–T10, there is at least one Apple row and one Google row (count with `grep -c '^| SR-' docs/risks-and-open-questions.md` and read the Topic column). The access date 2026-12-17 is present.
- **Source spot-check (validator):** open at least 3 Apple and 3 Google URLs and confirm that each paraphrase matches the page.
- **Mapping:** `node scripts/features.mjs show <id>` for every id in a `change:` Outcome shows `not_started`; `node scripts/check-feature-list.mjs` reports OK.
- **Scope:** `git diff --stat` touches only the files in Expected File Changes.
- **Standard gate:** `./init.sh` exits 0 (no code change, so the test count matches the baseline of 107 suites / 1955 tests).
- Flow coverage: not needed. There is no user-visible behavior, navigation or data flow change. Device smoke: not needed. iOS: not applicable.

### Negative Checks
Apply each one, see it fail, revert it, and confirm `git diff` is back to the previous state:
1. Change one row's source to `https://docs.expo.dev/...`: the table check prints `BAD SR-xx` and exits 1.
2. Change one `change:` Outcome to reference `` `nonexistent-feature` ``: the table check exits 1.
3. Add a dependency on `nonexistent-feature` to a new feature entry: `node scripts/check-feature-list.mjs` exits 1 ("depends on ... which does not exist").

## Evidence To Capture
In `feature_list.json` evidence, record:
- the table check output (row count, 0 bad);
- row counts per store and per topic;
- the list of new feature ids and mapped existing ids;
- the D4 exceptions applied;
- negative check results;
- `./init.sh` summary (suites/tests);
- the list of rows marked `conditional` (unverified), which are copied to PROGRESS.md "Open items and risks".

## Validator Checklist
- [ ] The section and table follow D1, with the date and allowed sources only (D2).
- [ ] T1–T10 are covered for both stores (D3); `conditional` rows explain the gap and do not make unsourced claims.
- [ ] Every `change:` id exists and is `not_started`; new entries are complete; existing entries only changed as D4 allows.
- [ ] The spot-checked paraphrases match their sources; T4/T6 outcomes do not overstate privacy guarantees.
- [ ] Negative checks failed as described and were reverted.
- [ ] No files changed outside Expected File Changes; `./init.sh` exits 0.
- [ ] `feature_list.json` and `PROGRESS.md` are updated; the Research Tasks line and the risk row are updated (D5).
