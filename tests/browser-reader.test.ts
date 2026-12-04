import { describe,expect,it } from 'vitest';
import { parseCount,parseFollowers,postCode } from '../server/browser/reader';
describe('parseCount',()=>{
 it.each([['',0],['7',7],['1,234',1234],['1.2K',1200],['3M',3000000],['abc',null]])('%j',(text,expected)=>{expect(parseCount(text)).toBe(expected);});
});
describe('parseFollowers',()=>{
 it('prefers the exact title',()=>{
  expect(parseFollowers({text:'79 followers',title:'79'})).toBe(79);
  expect(parseFollowers({text:'1.2K followers',title:null})).toBe(1200);
  expect(parseFollowers({text:'1.2K followers',title:'1,234'})).toBe(1234);
  expect(parseFollowers(null)).toBeNull();
 });
});
describe('postCode',()=>{
 it('extracts the code',()=>{
  expect(postCode('https://www.threads.com/@mimiao.crm/post/DgiTKHIkuvi')).toBe('DgiTKHIkuvi');
  expect(postCode('https://www.threads.net/@mimiao.crm/post/Abc_1-x/')).toBe('Abc_1-x');
  expect(postCode('https://example.com/@mimiao.crm/post/X')).toBeNull();
  expect(postCode('not a url')).toBeNull();
 });
});
