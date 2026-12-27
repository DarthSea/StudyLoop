import {z} from 'zod'
export const relayKey=z.object({id:z.uuid()}).strict()
export const confirmedSummary=relayKey.extend({summary:z.string().trim().min(1).max(6000),confirmed:z.literal(true)})
export const relayRecord=confirmedSummary.omit({confirmed:true}).extend({createdAt:z.iso.datetime(),expiresAt:z.iso.datetime()})
export type RelayRecord=z.infer<typeof relayRecord>
export const relayRequest=(id:string)=>'@StudyLoop 请用 get_studyloop_progress 读取接力编号 '+id+'，从已保存的位置继续辅导我。先问我思路，不要直接给答案。'
