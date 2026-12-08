import { describe, expect, it } from 'vitest';
import { openingOf, endingOf } from '../server/domain/patterns';
import { emojisOf, endingStart, endsWithEmoji, firstWords, numericTokens, scorecard } from '../server/domain/sameness';

describe('sameness', () => {
  it('reads how a post starts', () => {
    expect(firstWords('Власники шкіл, о 20:12 у Viber приходить повідомлення')).toBe('власники шкіл');
    expect(firstWords('🙂 «Можна сьогодні без домашки?»')).toBe('можна сьогодні');
    expect(firstWords('П\'ять хвилин до уроку')).toBe('пять хвилин');
    expect(firstWords('Згодні?')).toBe('');
  });

  it('reads how the last sentence starts', () => {
    expect(endingStart('Перше речення.\n\nЯк ви це робите? 🤔')).toBe('як ви');
    expect(endingStart('Думка.\n\nЗгодні?')).toBe('');
    expect(endingStart('Спробуйте.\nmimiao.online')).toBe('');
  });

  it('lists distinct emoji without the variation selector', () => {
    expect(emojisOf('Текст 🗂️ і ще 🗂️ та 🤔')).toEqual(['🗂', '🤔']);
    expect(emojisOf('Без емодзі')).toEqual([]);
  });

  it('detects a trailing emoji', () => {
    expect(endsWithEmoji('Питання? 🤔')).toBe(true);
    expect(endsWithEmoji('Питання 🤔 і далі текст.')).toBe(false);
  });

  it('counts digit groups once', () => {
    expect(numericTokens('У вівторок о 17:00 англійська, а в четвер о 18:00 математика для 4 учнів за 1 200 гривень')).toBe(4);
    expect(numericTokens('Жодного числа')).toBe(0);
  });

  it('scores repetition of a run of posts', () => {
    const card = scorecard(['Репетитори, як справи? Як ви це робите? 🙂', 'Учень прийшов. Як ви це вирішили? 🙂', 'Учень прийшов знову. Ви б погодились чи відмовили?'], { openingOf, endingOf });
    expect(card).toMatchObject({ posts: 3, addressShare: 0.33, repeatedFirstWords: 1, repeatedEndingStarts: 1, repeatedEmoji: 1, binaryEndings: 1, shortPosts: 3, trailingEmojiShare: 0.67, stackedNumbers: 0 });
  });
});
