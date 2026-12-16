import { useLocalSearchParams } from 'expo-router';

import { ReevaluationScreen } from '@/tracking/components/ReevaluationScreen';

// The route parameter is only the numeric id of the Decision (never its content).
const parseId = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export default function ReevaluationRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReevaluationScreen decisionId={parseId(id)} />;
}
