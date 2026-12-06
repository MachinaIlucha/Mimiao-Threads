import { describe,it,expect } from 'vitest';
import { slotsFor } from '../server/domain/schedule';
import { PRIMARY,runWithAccount } from '../server/account';
const zibao={...PRIMARY,key:'zibao-threads',schema:'acct_zibao_threads',lockSlot:2,slotOffsetMinutes:30,pack:'zibao-en'};
describe('per-account slot offset',()=>{
 it('leaves the primary slots unchanged',()=>expect(slotsFor('2026-12-10',10)[0]).toBe('2026-12-10T07:00:00.000Z'));
 it('shifts every slot by the account offset',()=>{
  const base=slotsFor('2026-12-10',10);
  const shifted=runWithAccount(zibao,()=>slotsFor('2026-12-10',10));
  expect(shifted[0]).toBe('2026-12-10T07:30:00.000Z');
  shifted.forEach((slot,i)=>expect(Date.parse(slot)-Date.parse(base[i])).toBe(30*60000));
 });
});
