import { useLocalSearchParams } from 'expo-router';

import { FactsForm } from '@/intake/components/FactsForm';

// The route parameter is only the numeric id of the Dilemma (never its content).
const parseId = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export default function FactsScreen() {
  // `compare=1`: opened to answer for the status quo too (a flag, never content).
  const { id, compare } = useLocalSearchParams<{ id: string; compare?: string }>();
  return <FactsForm dilemmaId={parseId(id)} compareStatusQuo={compare === '1'} />;
}
