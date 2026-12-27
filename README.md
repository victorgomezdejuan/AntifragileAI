<div align="center">

<img src="assets/images/icon.png" alt="AntifragileAI icon: a rising convex curve" width="96" />

# AntifragileAI

**Decide by the shape of the risk, not by the expected outcome.**

[![CI](https://github.com/victorgomezdejuan/AntifragileAI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/victorgomezdejuan/AntifragileAI/actions/workflows/ci.yml)

</div>

AntifragileAI is an Android app, in Spanish and English, for people who want to make better life decisions. It assesses a dilemma with Nassim Taleb's antifragile heuristics, seals your reasoning when you commit, and 30 days later asks what happened *before* showing you what you thought. Over time, it measures how overconfident you are.

<p align="center">
  <img src="docs/evidence/guided-dilemma-flow/en-back-from-facts.png" alt="Writing a Dilemma step by step" width="24%" />
  <img src="docs/evidence/device-verification-pass/en-02d-active.png" alt="Active Decisions with their class and Validity" width="24%" />
  <img src="docs/evidence/dependency-maintenance/en-14-revealed.png" alt="Blind Review comparing the original reasoning with the outcome" width="24%" />
  <img src="docs/evidence/device-verification-pass/en-09b-calibration-index.png" alt="Calibration by type of decision" width="24%" />
</p>

## How it works

1. **Pose** a Dilemma in your own words. "Do nothing" is always one of the Options.
2. **Confirm the Facts**: reversibility, maximum loss, upside, who bears the consequences. The AI suggests answers from your text; you correct them, or answer without waiting for it.
3. **Evaluate**: fixed rules classify the Dilemma and point out risks.
   - A **Window** (*Ventana*) is irreversible, very costly to undo or could lead to ruin. It needs a bounded maximum loss, a Pre-mortem and a Containment Plan before you can commit.
   - A **Marble** (*Canica*) is reversible and cheap to get wrong. You can commit quickly and frame it as an experiment.
4. **Commit** with a success criterion, your confidence and 2–4 assumptions. Your reasoning is then sealed.
5. **Check in** on those assumptions every 14 days. When they break, the app asks you to reconsider the Decision.
6. **Review blind** from day 30: record the outcome first, then compare it with your original reasoning.
7. **Calibrate**: the Overconfidence Index compares your confidence with your results.

The rules cover Reversibility, Asymmetry (convex, linear or concave), Barbell, Via Negativa, Lindy, Skin in the Game, Optionality and Iatrogenics.

## Principles

- **The AI never decides.** It drafts Facts and explanations; a deterministic, tested engine does the classification. The app also works without the AI.
- **No invented probabilities.** The only confidence figure is the one you write.
- **Your data stays on your device.** There are no accounts or cloud backup. The exception is the AI: when you open the Facts of a new Dilemma, its text and Options go through a proxy to the LLM provider, and the Evaluation's explanations are written the same way. The app tells you before you continue, and the proxy neither stores nor logs the content.
- **Safety first.** Signs of a personal crisis interrupt the flow and show help resources.

> [!IMPORTANT]
> AntifragileAI structures your reasoning. It does not give medical, legal or financial advice.

## Status

The full cycle works on Android, and the project is preparing for a closed beta. It is not on Google Play yet, and iOS is out of scope. The current demo LLM provider does not guarantee where it processes text or how long it keeps it, and must be replaced before the beta.

See [PROGRESS.md](PROGRESS.md) for the verified state, or run `node scripts/features.mjs` for the backlog.

## Getting started

You need Node.js 22.13 or later, Bash (Git Bash on Windows) and an Android device or emulator.

```bash
git clone https://github.com/victorgomezdejuan/AntifragileAI.git
cd AntifragileAI
./init.sh
```

`init.sh` installs the dependencies and runs all the checks. Then open the app in one of these ways:

| Command | Opens the app in |
| --- | --- |
| `npx expo start --go` | Expo Go |
| `npx expo start` | A development build, which you must install first ([how to build it](docs/release-builds.md)) |

No API key is needed: the app uses the deployed proxy set in `app.json`. To run your own, see the [proxy guide](proxy/README.md).

### Checks

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript in strict mode |
| `npm run lint` | ESLint, with no warnings allowed |
| `npm test` | Jest |
| `npm run verify` | The three above |

CI runs the same checks as `init.sh` on every pull request to `main`.

## Tech stack

React Native and Expo (Expo Router), strict TypeScript, SQLite on the device, i18next, Jest, and a Cloudflare Workers proxy for the LLM.

```text
app/       Routes (Expo Router), kept thin
src/       Features: screens, services and local database
  engine/  Heuristic Engine: pure TypeScript, no dependencies
proxy/     LLM proxy (Cloudflare Workers)
scripts/   Checks, backlog queries and asset generation
docs/      Product, domain, specs and evidence
```

## Documentation

| Document | Content |
| --- | --- |
| [Build brief](docs/build-brief.md) | Problem, goals, non-goals and MVP |
| [Glossary](CONTEXT.md) | Domain language used in the code and the UI |
| [Domain model](docs/domain-model.md) | Entities, engine rules and state machines |
| [Architecture](ARCHITECTURE.md) | Layers, boundaries and local data |
| [Constraints](CONSTRAINTS.md) | Rules every change must respect |
| [Design system](DESIGN.md) | Visual tokens and UI rules |
| [Risks](docs/risks-and-open-questions.md) | Known risks and open questions |

## Contributing

Work goes one feature at a time on a `feature/<id>` branch, and a person reviews and merges every pull request. Read [AGENTS.md](AGENTS.md) first: it defines the workflow and the definition of done for people and coding agents alike.

## License

No license has been chosen yet, so all rights are reserved.
