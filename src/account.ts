import { accountKey, useData } from './api';
import type { AccountInfo } from '../shared/types';
export const PRIMARY_ACCOUNT = 'mimiao-threads';
/** The account the studio currently shows, once the account list has loaded. */
export function useCurrentAccount(): AccountInfo | undefined {
 const list = useData<AccountInfo[]>('/accounts');
 const key = accountKey() || PRIMARY_ACCOUNT;
 return list.data?.find(a => a.key === key);
}
