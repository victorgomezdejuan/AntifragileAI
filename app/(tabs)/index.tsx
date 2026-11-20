import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { PLACEHOLDER_COPY } from '@/navigation/placeholderCopy';
import { TAB_TITLES } from '@/navigation/tabs';

// TODO(dilemma-draft-capture): abrir la captura del Dilema.
const startDilemma = () => {};

export default function IntakeScreen() {
  return (
    <PlaceholderScreen
      title={TAB_TITLES.index}
      primaryAction={{ label: PLACEHOLDER_COPY.intakePrimaryAction, onPress: startDilemma }}
    />
  );
}
