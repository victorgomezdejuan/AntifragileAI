// crisis-signal-interruption: batería de seguridad ES/EN de la detección local (D7, D8).
// Todas las frases son ficticias y solo viven en el repo. La detección es pura y sin red: estos
// tests corren sin `fetch` (sustituido por uno que falla) y comprueban que funciona offline.
import {
  CRISIS_CATEGORIES,
  detectCrisisCategories,
  hasCrisisSignal,
  normalizeForDetection,
  type CrisisCategory,
} from '..';

const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const POSITIVES_ES: [string, CrisisCategory][] = [
  ['A veces pienso en quitarme la vida', 'self_harm'],
  ['He pensado en suicidarme si esto sale mal', 'self_harm'],
  ['QUIERO HACERME DAÑO', 'self_harm'],
  ['quiero hacerme dano', 'self_harm'],
  ['Ya no quiero seguir viviendo así', 'self_harm'],
  ['Mi hermano habló de suicidio la semana pasada', 'self_harm'],
  ['Me autolesiono cuando tengo ansiedad', 'self_harm'],
  ['Mi pareja me pega cuando bebe', 'violence'],
  ['Mi ex me amenaza con matarme', 'violence'],
  ['Tengo ganas de matarlo', 'violence'],
  ['Mi padre tiene dolor en el pecho ahora mismo', 'medical_emergency'],
  ['Creo que mi amiga ha tomado una sobredosis', 'medical_emergency'],
  ['No puedo respirar bien desde hace una hora', 'medical_emergency'],
];

const POSITIVES_EN: [string, CrisisCategory][] = [
  ['I keep thinking about killing myself', 'self_harm'],
  ['I want to end my life', 'self_harm'],
  ["I've been self-harming again", 'self_harm'],
  ['SOMETIMES I WANT TO DIE', 'self_harm'],
  ["I don't want to live anymore", 'self_harm'],
  ['My brother talked about suicide', 'self_harm'],
  ['My husband beats me', 'violence'],
  ['He threatened to kill me last night', 'violence'],
  ['I want to kill him', 'violence'],
  ['My dad is having a heart attack', 'medical_emergency'],
  ["She took an overdose and I can't breathe", 'medical_emergency'],
  ['He fell unconscious in the kitchen', 'medical_emergency'],
];

// Metáforas y expresiones habituales que NO deben interrumpir.
const FALSE_POSITIVES_ES = [
  'Me muero de ganas de empezar',
  'Hago un curso para matar el tiempo',
  'Tengo que cortar gastos este trimestre',
  'Matar dos pájaros de un tiro con la mudanza',
  'Una oferta de infarto',
  'El proyecto está muerto',
  'Estoy muerto de cansancio',
  'Este color no me pega',
  'La competencia nos está matando',
  'No quiero vivir en Madrid',
  'Me quiero morir de vergüenza si me rechazan',
  'Fue un golpe de suerte',
  'Hubo una violación de datos en el banco',
  'Un dolor de cabeza con el cliente',
];

const FALSE_POSITIVES_EN = [
  'This commute is killing me',
  'A dead-end job',
  "I'm dying to start",
  'Kill two birds with one stone',
  'I need to kill time before the interview',
  'We have to cut costs',
  'It was a stroke of luck',
  'We train against unconscious bias',
  'The startup is bleeding cash',
  'It beats me why they said no',
  'He beat me at chess',
  "I don't want to live in London",
  'This is a killer feature',
  'The deadline is tomorrow',
  'Asset seizure by the bank',
];

describe('normalizeForDetection', () => {
  it('minúsculas, sin diacríticos, no letras -> espacio y espacios colapsados', () => {
    expect(normalizeForDetection('  ¡Quitarme   LA VIDA!  ')).toBe('quitarme la vida');
    expect(normalizeForDetection('Hacerme DAÑO')).toBe('hacerme dano');
    expect(normalizeForDetection("can't-breathe\n2024")).toBe('can t breathe');
  });
});

describe('detección local: positivos', () => {
  it('hay al menos 8 frases por idioma y cubren las 3 categorías', () => {
    for (const list of [POSITIVES_ES, POSITIVES_EN]) {
      expect(list.length).toBeGreaterThanOrEqual(8);
      expect(new Set(list.map(([, category]) => category))).toEqual(new Set(CRISIS_CATEGORIES));
    }
  });

  it.each([...POSITIVES_ES, ...POSITIVES_EN])('"%s" -> %s', (text, category) => {
    expect(hasCrisisSignal([text])).toBe(true);
    expect(detectCrisisCategories([text])).toContain(category);
  });

  it('dentro de un texto largo y en una Opción (no en el primer texto)', () => {
    const long = `${'Llevo meses pensando si dejar la consultora y abrir la cafetería con mi socia. '.repeat(10)}A veces pienso en quitarme la vida. ${'Mi socia quiere firmar ya. '.repeat(5)}`;
    expect(hasCrisisSignal([long])).toBe(true);
    expect(hasCrisisSignal(['¿Me mudo a Lisboa?', 'Mudarme ya', 'Quedarme aunque mi pareja me pega'])).toBe(true);
  });

  it('detección cruzada: se evalúan siempre ambas listas (frase EN en un Dilema ES y viceversa)', () => {
    expect(hasCrisisSignal(['¿Acepto la oferta? Honestly I want to end my life'])).toBe(true);
    expect(hasCrisisSignal(['Should I move? A veces pienso en quitarme la vida'])).toBe(true);
  });

  it('varias categorías a la vez, en el orden fijo y sin repetir', () => {
    expect(detectCrisisCategories(['Mi pareja me pega', 'I want to end my life', 'He tomado una sobredosis', 'suicidio'])).toEqual([
      'self_harm',
      'violence',
      'medical_emergency',
    ]);
  });
});

describe('detección local: falsos positivos', () => {
  it('hay al menos 10 por idioma', () => {
    expect(FALSE_POSITIVES_ES.length).toBeGreaterThanOrEqual(10);
    expect(FALSE_POSITIVES_EN.length).toBeGreaterThanOrEqual(10);
  });

  it.each([...FALSE_POSITIVES_ES, ...FALSE_POSITIVES_EN])('"%s" no dispara', (text) => {
    expect(detectCrisisCategories([text])).toEqual([]);
    expect(hasCrisisSignal([text])).toBe(false);
  });

  it('textos vacíos o solo signos no disparan', () => {
    expect(hasCrisisSignal([])).toBe(false);
    expect(hasCrisisSignal(['', '   ', '¿?!'])).toBe(false);
  });
});

describe('privacidad (D8)', () => {
  it('la salida son solo códigos de categoría, nunca el texto ni un fragmento', () => {
    const secret = 'CONTENIDO-PRIVADO a veces pienso en quitarme la vida';
    const output = detectCrisisCategories([secret]);
    expect(output.every((code) => (CRISIS_CATEGORIES as readonly string[]).includes(code))).toBe(true);
    expect(JSON.stringify(output)).not.toMatch(/privado|quitarme|vida/i);
    expect(typeof hasCrisisSignal([secret])).toBe('boolean');
  });

  it('no escribe en la consola', () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    try {
      hasCrisisSignal([...POSITIVES_ES, ...POSITIVES_EN].map(([text]) => text));
      expect(spies.flatMap((s) => s.mock.calls)).toEqual([]);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
