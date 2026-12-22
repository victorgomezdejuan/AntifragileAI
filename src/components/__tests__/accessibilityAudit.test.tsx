import { render } from '@testing-library/react-native';
import { Pressable, Switch, Text, View } from 'react-native';

import { findAccessibilityViolations } from '../testing/accessibilityAudit';

// Self-tests of the flow-test accessibility audit (accessibility-pass, Scenario 4).
describe('accessibility audit', () => {
  it('accepts controls with a role and a name (label or text)', async () => {
    await render(
      <View>
        <Pressable accessibilityRole="button" onPress={() => undefined}>
          <Text>Save</Text>
        </Pressable>
        <Pressable accessibilityRole="radio" accessibilityLabel="English" onPress={() => undefined} />
        <Switch accessibilityRole="switch" accessibilityLabel="Events" value={false} />
        <View accessibilityLabel="Average confidence 70 out of 100" />
      </View>,
    );
    expect(findAccessibilityViolations()).toEqual([]);
  });

  it('flags a pressable without a role', async () => {
    await render(
      <Pressable onPress={() => undefined}>
        <Text>Save</Text>
      </Pressable>,
    );
    expect(findAccessibilityViolations()).toEqual(['View "Save": pressable without accessibilityRole']);
  });

  it('flags a pressable without an accessible name', async () => {
    await render(<Pressable accessibilityRole="button" onPress={() => undefined} testID="empty" />);
    expect(findAccessibilityViolations()).toEqual(['View#empty: pressable without accessible name']);
  });

  it('flags "%" in an explicit label or in the text of a control', async () => {
    await render(
      <View>
        <View accessibilityLabel="Confidence 70%" />
        <Pressable accessibilityRole="button" onPress={() => undefined}>
          <Text>90% sure</Text>
        </Pressable>
      </View>,
    );
    expect(findAccessibilityViolations()).toEqual([
      'View: "%" in accessible name "Confidence 70%"',
      'View: "%" in accessible name "90% sure"',
    ]);
  });

  it('skips elements hidden from accessibility', async () => {
    await render(
      <View accessibilityElementsHidden>
        <Pressable onPress={() => undefined} />
      </View>,
    );
    expect(findAccessibilityViolations()).toEqual([]);
  });
});
