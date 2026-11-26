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
