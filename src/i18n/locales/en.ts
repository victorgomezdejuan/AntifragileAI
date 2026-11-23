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
    intakePrimaryAction: 'Raise a Dilemma',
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
