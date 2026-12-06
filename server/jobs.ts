import { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { AppError } from './errors.js';
import { today,tomorrow,ZONE } from './domain/schedule.js';
import { config } from './config.js';
import { currentAccount,queueName } from './account.js';
import { jobNames,jobNamesFor,type JobName } from './job-plan.js';
export { jobNames,type JobName };
export const boss=new PgBoss({connectionString:config.databaseUrl,application_name:'threads-studio'});
boss.on('error',()=>{console.error('Job queue error; check database connectivity.');});
let started:Promise<void>|undefined;
const created=new Set<string>();
/** Creates a pg-boss queue once per process with the studio's queue policy. */
export async function ensureQueue(queue:string){if(created.has(queue))return;await boss.createQueue(queue,{policy:'singleton',retryLimit:0,expireInSeconds:1800});created.add(queue);}
export function startQueue(){return started??=(async()=>{await boss.start();for(const name of jobNames)await ensureQueue(name);})();}
export interface PrepareRequest {day:string;regenerate:boolean}
const prepareSchema=z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),regenerate:z.boolean().default(false)}).strict();
export function parsePrepareRequest(raw:unknown,now=new Date()):PrepareRequest {
 const input=prepareSchema.parse(raw??{}),day=input.day??tomorrow(now);
 const date=DateTime.fromISO(day,{zone:ZONE});
 if(!date.isValid||date.toISODate()!==day||day<today(now))throw new AppError(400,'Выберите сегодняшний или будущий день');
 return {day,regenerate:input.regenerate};
}
/** Sends a job to the current account's queue (`<job>` for the primary, `<job>.<accountKey>` otherwise). */
export async function enqueue(name:JobName,input?:unknown){
 const account=currentAccount();
 if(!jobNamesFor(account).includes(name))throw new AppError(400,'Эта задача недоступна для выбранного аккаунта');
 const request=name==='prepare'?parsePrepareRequest(input):undefined;
 const queue=queueName(name,account);
 await startQueue();await ensureQueue(queue);const jobId=await boss.send(queue,request??{}, {singletonKey:queue});
 if(name==='prepare'&&jobId===null)throw new AppError(409,'Подготовка уже запущена. Дождитесь завершения текущей задачи.');
 return {jobId,...(request??{})};
}
