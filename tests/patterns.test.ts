import { describe, expect, it } from 'vitest';
import { openingOf, endingOf, firstSentence, lastSentence, retellsNarrator, type Opening, type Ending } from '../server/domain/patterns';

describe('openingOf', () => {
  it.each<[string, Opening]>([
    ['Репетиторка розповіла: учень займається пів року, і мама попросила перенести оплату.', 'retold'],
    ['Власниця центру розповіла: у групі з шести учнів двоє постійно запізнюються.', 'retold'],
    ['Пише власниця школи: викладач просить відпустку посеред семестру.', 'retold'],
    ['Репетитори, учень просить перенести заняття на неділю ввечері.', 'address'],
    ['Власники шкіл, хто відповідає на нову заявку ввечері?', 'address'],
    ['«Можна сьогодні без домашки?» Учень питає це втретє за тиждень.', 'quote'],
    ['300 гривень за заняття, і батьки просять знижку.', 'number'],
    ['Як ви готуєте матеріал до заняття? Мені цікаво.', 'question'],
    ['Мама учениці пише в чат о пів на дванадцяту.', 'statement'],
    ['📝 Учень прийшов без зошита.', 'statement'],
  ])('classifies %s', (text, expected) => {
    expect(openingOf(text)).toBe(expected);
  });
});

describe('endingOf', () => {
  it.each<[string, Ending]>([
    ['Ситуація.\n\nВи б списали ці два заняття чи відпустили без оплати?', 'binary'],
    ['Ситуація.\n\nЧи варто брати учня посеред року?', 'binary'],
    ['Ситуація.\n\nЗгодні?', 'agree'],
    ['Ситуація. А ви згодні?', 'agree'],
    ['Ситуація.\n\nЯк ви вирішуєте, чи брати учня посеред року?', 'question'],
    ['Ситуація.\n\nЯк у вас це працює? 🙂', 'question'],
    ['Ситуація.\n\nМені цікаво, що реально економить час.', 'statement'],
  ])('classifies %j', (text, expected) => {
    expect(endingOf(text)).toBe(expected);
  });
});

it('cuts the first and last sentences', () => {
  expect(firstSentence('Перше речення. Друге?')).toBe('Перше речення.');
  expect(lastSentence('Перше. Друге?\n\nТретє!')).toBe('Третє!');
});

describe('retellsNarrator', () => {
  it.each<[string, boolean]>([
    ['Репетиторка розповіла: учень займається пів року, і мама попросила перенести оплату.', true],
    ['«Я спитала, що він проходив у школі, а він мовчав»\nВикладачка англійської розповіла про перше заняття.', true],
    ['Пише власниця школи: викладач просить відпустку посеред семестру.', true],
    ['Учень утретє забув домашнє. Ви проводите урок за планом чи розбираєте домашнє разом?', false],
    ['Мама учениці пише в чат о пів на дванадцяту.', false],
  ])('detects a narrator in %s', (text, expected) => {
    expect(retellsNarrator(text)).toBe(expected);
  });
});
