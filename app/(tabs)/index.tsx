import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';

// TODO(dilemma-draft-capture): abrir la captura del Dilema.
const startDilemma = () => {};

export default function IntakeScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t(TAB_TITLE_KEYS.index)}
      primaryAction={{ label: t('placeholder.intakePrimaryAction'), onPress: startDilemma }}
    />
  );
}
