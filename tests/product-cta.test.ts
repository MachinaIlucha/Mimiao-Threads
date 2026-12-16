import { expect, it } from 'vitest';
import { isProductCta,mentionsProduct } from '../server/domain/product-cta';

const suggestion='Вчителі, спробуйте почати заняття з одного прикладу.';
it.each(['teaching','life'])('allows ordinary educator suggestions in %s', category=>{
  expect(isProductCta(suggestion,category)).toBe(false);
});
it('counts a suggestion explicitly categorized as product',()=>{
  expect(isProductCta(suggestion,'product')).toBe(true);
});
it.each(['Mimiao','Міміао','CRM'])('counts a product solicitation mentioning %s in any category',brand=>{
  expect(isProductCta(`Власники шкіл, спробуйте ${brand}.`,'teaching')).toBe(true);
});
it('does not treat product information alone as a call to action',()=>{
  expect(isProductCta('Власники шкіл, Mimiao створено для навчальних центрів.','product')).toBe(false);
});
it.each(['Вчителі, деталі: https://example.org.','Вчителі, реєструйте свої школи.','Вчителі, посилання є у профілі.'])('retains conservative URL, registration and profile calls: %s',text=>{
  expect(isProductCta(text,'life')).toBe(true);
});
it.each(['Mimiao допомагає.','У Міміао є розклад.','Ваша CRM знає.','Нова срм для школи.'])('detects a product mention in %s',text=>{
  expect(mentionsProduct(text)).toBe(true);
});
it.each(['Перевірте облік після заняття.','Скрипка і ноти.','Ацерола.'])('ignores ordinary text: %s',text=>{
  expect(mentionsProduct(text)).toBe(false);
});

it('counts the site address and the trial offer as an invitation', () => {
  expect(isProductCta('Новим школам до −20% на першу оплату. mimiao.online', 'product')).toBe(true);
  expect(isProductCta('Деталі на mimiao.online', 'dilemma')).toBe(true);
  expect(isProductCta('Перші 14 днів учень звикає до розкладу.', 'story')).toBe(false);
});
