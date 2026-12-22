// Accessibility audit for flow tests (accessibility-pass, Scenario 4). Tests only: never imported from app code.
// Walks the rendered host tree and checks what a screen reader can reach:
//   - every pressable host element (Pressable, Touchable*, Switch) has a role and a non-empty accessible name;
//   - no accessible name (explicit label or the text of a control) contains "%" (no invented probabilities).
// Elements hidden from accessibility (inactive screens, `accessibilityElementsHidden`, ...) are skipped.
// It is a structural check on the React tree (Jest runs as iOS); speech and layout are verified on device.
import { isHiddenFromAccessibility, screen } from 'expo-router/testing-library';

type HostNode = {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
};

const isPressable = ({ type, props }: HostNode) =>
  typeof props.onClick === 'function' ||
  typeof props.onPress === 'function' ||
  typeof props.onLongPress === 'function' ||
  (props.accessible === true && typeof props.onResponderRelease === 'function') ||
  type === 'RCTSwitch' ||
  type === 'AndroidSwitch';

const roleOf = ({ props }: HostNode) => {
  const role = (props.accessibilityRole ?? props.role) as string | undefined;
  return role && role !== 'none' ? role : undefined;
};

const explicitLabel = ({ props }: HostNode) => {
  const label = (props.accessibilityLabel ?? props['aria-label']) as string | undefined;
  return typeof label === 'string' && label.trim() !== '' ? label : undefined;
};

/** Text a screen reader composes for a node: its label, otherwise the text of its descendants. */
function accessibleName(node: HostNode | string): string {
  if (typeof node === 'string') return node;
  const label = explicitLabel(node);
  if (label) return label;
  return node.children
    .map(accessibleName)
    .filter((part) => part.trim() !== '')
    .join(' ');
}

const describeNode = (node: HostNode) =>
  `${node.type}${node.props.testID ? `#${String(node.props.testID)}` : ''}`;

/** Accessibility violations of the tree under `root` (default: the rendered screen). */
export function findAccessibilityViolations(root: HostNode | null = screen.root as unknown as HostNode | null): string[] {
  const violations: string[] = [];
  const cache: NonNullable<Parameters<typeof isHiddenFromAccessibility>[1]>['cache'] = new WeakMap();
  const visit = (node: HostNode) => {
    if (isHiddenFromAccessibility(node as never, { cache })) return;
    const label = explicitLabel(node);
    if (label?.includes('%')) violations.push(`${describeNode(node)}: "%" in accessible name "${label}"`);
    if (isPressable(node)) {
      const name = accessibleName(node).trim();
      if (!roleOf(node)) violations.push(`${describeNode(node)} "${name}": pressable without accessibilityRole`);
      if (name === '') violations.push(`${describeNode(node)}: pressable without accessible name`);
      else if (!label && name.includes('%')) violations.push(`${describeNode(node)}: "%" in accessible name "${name}"`);
    }
    node.children.forEach((child) => {
      if (typeof child !== 'string') visit(child);
    });
  };
  if (root) visit(root);
  return violations;
}

/** Fails the test listing every accessibility violation on the rendered screen. */
export function expectAccessibleControls(root?: HostNode | null) {
  expect(findAccessibilityViolations(root === undefined ? (screen.root as unknown as HostNode | null) : root)).toEqual([]);
}
