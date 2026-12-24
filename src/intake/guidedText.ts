/**
 * Guided Dilemma text (`guided-dilemma-flow`). Pure, no React.
 *
 * The editor asks for the Dilemma in several boxes (the situation plus optional sections), but it is
 * stored, sent to the analysis and shown as **one** text: the situation followed by each filled
 * section under its heading. The headings are data in the Dilemma's language (like the status quo
 * description), so the same text can be split back into its boxes when the Draft is reopened.
 */
export const GUIDED_SECTIONS = ['downside', 'upside', 'wayBack', 'others'] as const;
export type GuidedSection = (typeof GUIDED_SECTIONS)[number];

export type GuidedText = { situation: string } & Record<GuidedSection, string>;
export type GuidedHeadings = Readonly<Record<GuidedSection, string>>;

export const emptyGuidedText = (): GuidedText => ({ situation: '', downside: '', upside: '', wayBack: '', others: '' });

/** Boxes -> stored text. Empty sections leave no heading; with only the situation it is that text as is. */
export function composeGuidedText(guided: GuidedText, headings: GuidedHeadings): string {
  const sections = GUIDED_SECTIONS.filter((key) => guided[key].trim().length > 0);
  if (sections.length === 0) return guided.situation;
  return [guided.situation.trim(), ...sections.map((key) => `${headings[key]}\n${guided[key].trim()}`)]
    .filter((block) => block.length > 0)
    .join('\n\n');
}

/**
 * Stored text -> boxes. Any text that these headings do not reproduce exactly (written before this
 * feature, or by hand) goes whole into the situation: nothing the user wrote is ever lost or moved.
 */
export function parseGuidedText(text: string, headings: GuidedHeadings): GuidedText {
  const guided = emptyGuidedText();
  const buffers: Record<keyof GuidedText, string[]> = { situation: [], downside: [], upside: [], wayBack: [], others: [] };
  let current: keyof GuidedText = 'situation';
  let next = 0;
  for (const line of text.split('\n')) {
    const found = GUIDED_SECTIONS.findIndex((key, i) => i >= next && headings[key] === line);
    if (found === -1) {
      buffers[current].push(line);
    } else {
      current = GUIDED_SECTIONS[found];
      next = found + 1;
    }
  }
  guided.situation = buffers.situation.join('\n').trim();
  for (const key of GUIDED_SECTIONS) guided[key] = buffers[key].join('\n').trim();
  return composeGuidedText(guided, headings) === text ? guided : { ...emptyGuidedText(), situation: text };
}
