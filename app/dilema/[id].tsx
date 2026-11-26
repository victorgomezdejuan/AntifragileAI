import { useLocalSearchParams } from 'expo-router';

import { DilemmaDraftEditor } from '@/intake/components/DilemmaDraftEditor';

// El parámetro de ruta es solo el id numérico del Dilema (nunca su contenido).
const parseId = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export default function EditDilemmaScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DilemmaDraftEditor dilemmaId={parseId(id)} />;
}
