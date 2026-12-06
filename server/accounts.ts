import { sql, rows } from './db.js';
import { ACCOUNT_KEY, PRIMARY, SCHEMA_NAME, accounts, asRoot, setAccounts, type Account, type PlatformKey } from './account.js';

interface AccountRow { key: string; platform: string; handle: string; pack: string; schema_name: string; browser_profile: string; lock_slot: number; cron_offset: number; slot_offset_minutes: number; enabled: boolean; provision_error: string | null }
export function toAccount(row: AccountRow): Account | null {
 if (!ACCOUNT_KEY.test(row.key) || !SCHEMA_NAME.test(row.schema_name) || (row.platform !== 'threads' && row.platform !== 'x')) return null;
 // Only the primary account lives in public; any other row pointing there would run on the primary's data.
 if ((row.key === PRIMARY.key) !== (row.schema_name === 'public')) return null;
 return { key: row.key, platform: row.platform as PlatformKey, handle: row.handle, pack: row.pack, schema: row.schema_name, browserProfile: row.browser_profile, lockSlot: row.lock_slot, cronOffset: row.cron_offset, slotOffsetMinutes: row.slot_offset_minutes, enabled: row.enabled, provisionError: row.provision_error };
}
/** Reads public.accounts into the in-process registry (see setAccounts). */
export async function loadAccounts(): Promise<readonly Account[]> {
 const found = await asRoot(() => rows<AccountRow>(sql`SELECT key,platform,handle,pack,schema_name,browser_profile,lock_slot,cron_offset,slot_offset_minutes,enabled,provision_error FROM accounts ORDER BY lock_slot`));
 setAccounts(found.map(toAccount).filter((account): account is Account => account !== null));
 return accounts();
}
