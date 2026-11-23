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
  },
  startup: {
    databaseError: {
      title: 'Your data could not be opened',
      body: 'AntifragileAI could not prepare its local database. Close the app completely and open it again. Your data never leaves this device.',
    },
  },
};
