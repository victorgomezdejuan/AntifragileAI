import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radii, spacing, typography } from '@/theme';

import { GhostButton } from './GhostButton';
import { PrimaryButton } from './PrimaryButton';

export type StepPage = {
  key: string;
  /** Already translated title of the step. */
  title: string;
  content: ReactNode;
  /** Main action of this step, pinned under its content (it swipes with the page). */
  action?: ReactNode;
};

type Props = {
  pages: readonly StepPage[];
  /** Current step (0-based), held by the screen so it can jump to a step. */
  index: number;
  onIndexChange: (index: number) => void;
  /** Pinned under the arrows on every step (errors, actions that are always available). */
  footer?: ReactNode;
  /** Next is the main action until the last step (forms); `false` when the footer has its own. */
  nextIsPrimary?: boolean;
  testID: string;
};

const PROGRESS_HEIGHT = 4;

/**
 * Horizontal steps (`guided-dilemma-flow`): one step per screen, changed by swiping or with the
 * Back/Next buttons, with a segmented progress bar. Every step stays mounted, so the answers of the
 * others are kept. Each step scrolls vertically only if it does not fit (large system font).
 */
export function StepPager({ pages, index, onIndexChange, footer, nextIsPrimary = true, testID }: Props) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const scroller = useRef<ScrollViewInstance>(null);
  // Step the scroll view shows, and the one a button is scrolling to (its intermediate events are ignored).
  const shown = useRef({ index: 0, width });
  const target = useRef<number | null>(null);
  const last = pages.length - 1;
  const current = Math.min(index, last);
  const NextButton = nextIsPrimary && current < last ? PrimaryButton : GhostButton;

  useEffect(() => {
    const resized = shown.current.width !== width;
    if (shown.current.index === current && !resized) return;
    shown.current = { index: current, width };
    target.current = current;
    Keyboard.dismiss();
    scroller.current?.scrollTo({ x: current * width, animated: !resized });
  }, [current, width]);

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const reached = Math.max(0, Math.min(last, Math.round(event.nativeEvent.contentOffset.x / width)));
    if (target.current !== null) {
      if (reached === target.current) target.current = null;
      return;
    }
    if (reached === shown.current.index) return;
    shown.current = { index: reached, width };
    Keyboard.dismiss();
    onIndexChange(reached);
  };

  return (
    <View style={styles.container} testID={testID}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite" testID={`${testID}-title`}>
            {pages[current]?.title}
          </Text>
          <Text style={styles.count} testID={`${testID}-count`}>
            {t('pager.progress', { current: current + 1, total: pages.length })}
          </Text>
        </View>
        <View style={styles.segments} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {pages.map((page, i) => (
            <View key={page.key} style={[styles.segment, i <= current && styles.segmentDone]} />
          ))}
        </View>
      </View>
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          target.current = null;
        }}
        onMomentumScrollEnd={settle}
        style={styles.fill}
        testID={`${testID}-scroll`}
      >
        {pages.map((page) => (
          <View key={page.key} style={[styles.page, { width }]} testID={`${testID}-page-${page.key}`}>
            <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              {page.content}
            </ScrollView>
            {page.action ? <View style={styles.action}>{page.action}</View> : null}
          </View>
        ))}
      </ScrollView>
      {/* Pinned to the bottom, above the gesture bar. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        <View style={styles.arrows}>
          <View style={styles.fill}>
            <GhostButton
              label={t('pager.back')}
              onPress={() => onIndexChange(current - 1)}
              disabled={current === 0}
              testID={`${testID}-back`}
            />
          </View>
          <View style={styles.fill}>
            <NextButton
              label={t('pager.next')}
              onPress={() => onIndexChange(current + 1)}
              disabled={current === last}
              testID={`${testID}-next`}
            />
          </View>
        </View>
        {footer}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fill: {
    flex: 1,
  },
  header: {
    gap: spacing.sm,
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.sm,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    ...typography.headlineSm,
    color: colors.onSurface,
    flexShrink: 1,
  },
  count: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  segments: {
    flexDirection: 'row',
    gap: spacing.xs / 2,
  },
  segment: {
    flex: 1,
    height: PROGRESS_HEIGHT,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceContainerHighest,
  },
  segmentDone: {
    backgroundColor: colors.primary,
  },
  page: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.screenMargin,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  action: {
    paddingHorizontal: spacing.screenMargin,
    paddingBottom: spacing.sm,
  },
  footer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.screenMargin,
    paddingVertical: spacing.sm,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
  arrows: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
