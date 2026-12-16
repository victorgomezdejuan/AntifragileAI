import { useLocalSearchParams } from 'expo-router';

import { EvaluationScreen } from '@/intake/components/EvaluationScreen';

// The route parameter is only the numeric id of the Dilemma (never its content).
const parseId = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export default function EvaluationRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EvaluationScreen dilemmaId={parseId(id)} />;
}
