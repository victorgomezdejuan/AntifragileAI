// StepPager (`guided-dilemma-flow`): steps changed with the buttons or by swiping, all of them mounted.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, Text } from 'react-native';

import { i18n } from '@/i18n';

import { StepPager } from '../StepPager';

const PAGES = ['One', 'Two', 'Three'].map((title) => ({ key: title, title, content: <Text>{`Body ${title}`}</Text> }));

function Harness({ onChange }: { onChange?: (index: number) => void }) {
  const [index, setIndex] = useState(0);
  return (
    <StepPager
      testID="steps"
      pages={PAGES}
      index={index}
      onIndexChange={(next) => {
        onChange?.(next);
        setIndex(next);
      }}
    />
  );
}

const title = () => screen.getByTestId('steps-title').props.children;
const settle = (page: number) =>
  fireEvent(screen.getByTestId('steps-scroll'), 'momentumScrollEnd', {
    nativeEvent: { contentOffset: { x: page * Dimensions.get('window').width, y: 0 } },
  });

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('StepPager', () => {
  it('Next and Previous change the step and stop at the ends; every step stays mounted', async () => {
    await render(<Harness />);
    expect(title()).toBe('One');
    expect(screen.getByTestId('steps-count').props.children).toBe('1 of 3');
    expect(screen.getByText('Body Three')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(title()).toBe('Three');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Previous' }));
    expect(title()).toBe('Two');
  });

  it('swiping changes the step', async () => {
    await render(<Harness />);
    await fireEvent(screen.getByTestId('steps-scroll'), 'scrollBeginDrag');
    await settle(1);
    expect(title()).toBe('Two');
  });

  it('the scroll started by a button does not report intermediate steps', async () => {
    const onChange = jest.fn();
    await render(<Harness onChange={onChange} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    await settle(0);
    expect(title()).toBe('Two');
    await settle(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
