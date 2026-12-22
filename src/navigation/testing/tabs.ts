// Tab bar queries for flow tests. Tests only: never imported from app code.
// The bottom bar buttons expose the localized accessible name `tabs.a11yLabel`:
// "<Title>, N de M" (ES) / "<Title>, N of M" (EN) (accessibility-pass D1).
import { screen } from 'expo-router/testing-library';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Position suffix of the accessible tab name in either language. */
const POSITION = String.raw`, \d+ (?:de|of) \d+$`;

/** Accessible-name pattern of the tab titled `title` (ES or EN). */
export const tabNamePattern = (title: string) => new RegExp(`^${escapeRegExp(title)}${POSITION}`);

/** Accessible-name pattern of any tab. */
export const ANY_TAB_NAME = new RegExp(`^.+${POSITION}`);

/** Bottom bar button of the tab titled `title` (throws if it is not rendered). */
export const tabButton = (title: string) => screen.getByRole('button', { name: tabNamePattern(title) });

/** Every rendered bottom bar button. */
export const allTabs = () => screen.queryAllByRole('button', { name: ANY_TAB_NAME });

/** Some bottom bar button, or `null` if the tab bar is not rendered. */
export const anyTab = () => allTabs()[0] ?? null;
