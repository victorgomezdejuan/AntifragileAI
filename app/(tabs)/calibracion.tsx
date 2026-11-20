import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';

export default function CalibracionScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t(TAB_TITLE_KEYS.calibracion)} />;
}
