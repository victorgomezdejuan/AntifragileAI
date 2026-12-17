import { useLocalSearchParams } from 'expo-router';

import { HistoryDetailScreen } from '@/history/components/HistoryDetailScreen';

// The route parameter is only the numeric id of the Decision (never its content).
const parseId = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export default function HistoryDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HistoryDetailScreen decisionId={parseId(id)} />;
}
