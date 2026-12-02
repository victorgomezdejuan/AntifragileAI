import type { Catalog } from './es';

export const en: Catalog = {
  tabs: {
    index: 'Intake',
    activas: 'Active',
    revision: 'Review',
    calibracion: 'Calibration',
  },
  placeholder: {
    comingSoon: 'COMING SOON',
    body: 'This section will be built in upcoming features.',
  },
  intake: {
    intro: 'Write down the decision on your mind and your alternatives. It is stored only on this device.',
    newDilemma: 'Raise a Dilemma',
    newTitle: 'New Dilemma',
    editTitle: 'Draft',
    draftsLabel: 'Drafts',
    emptyDrafts: 'You have no drafts yet. Raise your first Dilemma.',
    openDraft: 'Open draft: {{preview}}',
    draftChip: 'DRAFT',
    optionCount_one: '{{count}} Option + status quo',
    optionCount_other: '{{count}} Options + status quo',
    dilemmaLabel: 'Your Dilemma',
    dilemmaPlaceholder: 'What decision are you facing? Describe it in your own words.',
    charCount: '{{count}}/{{max}}',
    archetypesLabel: 'Archetype (optional)',
    archetypes: {
      career: {
        label: 'Career',
        template: 'I am considering a change at work: … What pushes me is … and what holds me back is …',
      },
      money: {
        label: 'Money',
        template: 'I need to decide what to do with my money: … What is at stake is …',
      },
      housing: {
        label: 'Housing',
        template: 'I am weighing a change of home: … What worries me is …',
      },
      relationships: {
        label: 'Relationships',
        template: 'I need to make a decision about a relationship: … What matters most to me is …',
      },
      learning: {
        label: 'Learning',
        template: 'I am thinking about training or studying: … What I hope to gain is …',
      },
    },
    optionsLabel: 'Options',
    optionPlaceholder: 'Write an alternative',
    optionInput: 'Option {{n}}',
    addOption: 'Add Option',
    removeOption: 'Remove Option {{n}}',
    statusQuoOption: 'Do nothing / keep things as they are',
    statusQuoChip: 'STATUS QUO',
    save: 'Save draft',
    saving: 'Saving…',
    errors: {
      text_required: 'Write the Dilemma before saving.',
      text_too_long: 'The Dilemma can be at most {{max}} characters long.',
      option_too_long: 'Each Option can be at most {{max}} characters long.',
      too_many_options: 'You can add at most {{max}} Options of your own.',
      duplicate_option: 'Two Options are the same (or one matches the status quo). Change one of them.',
      invalid_archetype: 'The chosen archetype is not valid.',
      save_failed: 'The draft could not be saved. Please try again.',
      unknown_option: 'One of the Options no longer exists. Open the draft again.',
    },
    leave: {
      title: 'Leave without saving?',
      body: 'Changes you have not saved will be lost.',
      stay: 'Keep editing',
      leave: 'Leave',
    },
    unavailable: {
      title: 'This Dilemma is no longer available',
      back: 'Back to Intake',
    },
    facts: {
      section: 'Facts',
      pending: 'Pending confirmation',
      confirmed: 'Facts confirmed',
      open: 'Complete Facts',
      review: 'Review Facts',
      saveFirst: 'Save the draft before completing the Facts.',
    },
    factsConfirmedChip: 'FACTS CONFIRMED',
  },
  facts: {
    title: 'Facts',
    intro:
      'Answer for each Option, including doing nothing. The rules will evaluate your Dilemma from these answers. Everything is stored only on this device.',
    doubtNote: 'If you do not know, choose "I don\'t know": it is treated with caution, never as a yes or a no.',
    progress: '{{answered}}/{{total}} answers',
    confirm: 'Confirm Facts',
    confirming: 'Confirming…',
    missing_one: '{{count}} answer is missing. Answer the marked question (you can choose "I don\'t know").',
    missing_other: '{{count}} answers are missing. Answer the marked questions (you can choose "I don\'t know").',
    questionMissing: 'Answer this question.',
    textCount: '{{count}}/{{max}}',
    needsOptions: {
      body: 'Add at least one Option of your own to the draft before completing the Facts. Keeping things as they are is already included.',
      back: 'Back to the draft',
    },
    unavailable: {
      title: 'The Facts of this Dilemma cannot be edited',
      back: 'Back',
    },
    answers: {
      yes: 'Yes',
      no: 'No',
      unknown: "I don't know",
    },
    questions: {
      reversibility: {
        label: 'Can it be undone if it goes wrong?',
        hint: 'Going back to how things were, even at a cost.',
        yes: 'Yes',
        partial: 'Partly',
        no: 'No',
      },
      reversalCost: {
        label: 'How much would undoing it cost?',
        hint: 'Money, time, relationships or reputation.',
        low: 'Little',
        medium: 'Some',
        high: 'A lot',
      },
      ruinRisk: {
        label: 'Could it lead to a loss you would not recover from?',
        hint: 'Ruin: health, solvency, reputation, key relationships or serious legal trouble.',
      },
      ruinDomains: {
        label: 'In which areas? (optional)',
        health: 'Health',
        finances: 'Finances',
        reputation: 'Reputation',
        relationships: 'Relationships',
        legal: 'Legal',
      },
      lMaxText: {
        label: 'The worst that can happen (optional)',
        placeholder: 'Describe it in your own words',
      },
      lMaxBoundedness: {
        label: 'Does that loss have a clear limit?',
        hint: 'You know the most you could lose.',
        bounded: 'Yes, bounded',
        unbounded: 'No clear limit',
      },
      lMaxMagnitude: {
        label: 'How big is that loss for you?',
        hint: 'Small: you absorb it without consequences. Medium: it hurts but you recover. Large: significant, yet recoverable.',
        low: 'Small',
        medium: 'Medium',
        high: 'Large',
      },
      upsideText: {
        label: 'The best that can happen (optional)',
        placeholder: 'Possible benefit or learning',
      },
      upsideShape: {
        label: 'Does the possible benefit have a ceiling?',
        hint: 'Open: it could grow far beyond what you expect.',
        open: 'Open, no clear ceiling',
        bounded: 'Has a ceiling',
      },
      addsComplexity: {
        label: 'Does it add commitments, dependencies or single points of failure?',
        hint: 'Compared with your current situation.',
      },
      subtractiveAlternativeExists: {
        label: 'Could you remove something first, or instead, to achieve the same?',
        hint: 'An expense, a dependency or a commitment.',
      },
      reliesOnUntestedNovelty: {
        label: 'Does it depend on something new with no track record?',
        hint: 'A tool, method, provider or idea that has not proven it lasts.',
      },
      longStandingAlternativeExists: {
        label: 'Is there a long-standing practice that achieves the same?',
        hint: 'Something that has worked for that goal for a long time.',
      },
      affectsOthers: {
        label: 'Do the consequences fall on other people without you bearing them equally?',
        hint: 'You decide for others or recommend without risking anything.',
      },
      reliesOnAdviceWithoutSkin: {
        label: 'Are you relying on advice from someone who loses nothing if it goes wrong?',
        hint: 'For example, someone who gets paid either way.',
      },
    },
    errors: {
      options_required: 'Add at least one Option of your own before confirming.',
      answer_required: 'Answer every question before confirming.',
      option_mismatch: 'The Options of the draft have changed. Open the Facts again.',
      invalid_answer: 'One answer is not valid. Please review it.',
      text_too_long: 'Each text can be at most {{max}} characters long.',
      confirm_failed: 'The Facts could not be confirmed. Please try again.',
    },
  },
  settings: {
    open: 'Settings',
    title: 'Settings',
    languageSection: 'Language',
    languageSystem: 'System language',
    languageEs: 'Español',
    languageEn: 'English',
    disclaimerLink: 'Notice and privacy',
  },
  onboarding: {
    title: 'Before you start',
    intro: 'AntifragileAI helps you think through your decisions. Read this once.',
    accept: 'I understand and accept',
    acceptHint: 'Saves your acceptance and opens the app',
  },
  disclaimer: {
    screenTitle: 'Notice and privacy',
    does: {
      title: 'What it does',
      body: "Structures your Dilemmas with Taleb's heuristics: separates reversible decisions (Canicas) from irreversible ones (Ventanas), asks you to cap your maximum loss and reviews your Decisions blind to measure your calibration. Fixed rules do the classification, not the AI. The decision is always yours.",
    },
    doesNot: {
      title: "What it doesn't do",
      body: 'It gives no medical, legal, financial or investment advice and does not replace a professional. It does not tell you what to choose or calculate odds of success or ruin.',
    },
    data: {
      title: 'Your data',
      body: 'There are no accounts: your Dilemmas and Decisions are stored only on this device. To analyse a Dilemma, its text travels encrypted to our intermediary server, which sends it to an AI provider (Anthropic) and returns the result. That server does not store or log the text.',
      loss: 'There is no cloud copy: if you lose your phone or uninstall the app, your history is gone.',
    },
    crisis: {
      title: 'If you are in crisis',
      body: 'AntifragileAI is not an emergency service. If you are thinking of harming yourself or someone is in danger, call your local emergency number now (for example, 911 in the US or 999 in the UK).',
    },
  },
  startup: {
    databaseError: {
      title: 'Your data could not be opened',
      body: 'AntifragileAI could not prepare its local database. Close the app completely and open it again. Your data never leaves this device.',
    },
  },
};
