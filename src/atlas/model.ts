import { z } from 'zod'
import { key,subjectSchema,chapterSchema,sectionSchema } from '../model'
import {citation} from '../learning/material'

export const permission = z.enum(['off', 'read', 'propose','sync','direct'])
export const scope = z.strictObject({subjectId:key, chapterId:key, sectionId:key})
const source = z.string().trim().min(1,'请注明来源或推断依据。').max(360)
const label=subjectSchema.shape.name
export const directory=z.strictObject({
  subject:subjectSchema.omit({archived:true}).strict(),
  chapter:chapterSchema.omit({archived:true}).strict(),
  section:sectionSchema.omit({archived:true}).strict(),
})
export const directoryPage=z.strictObject({items:z.array(directory),next:key.nullable()})
export const lessonReference=citation.omit({type:true})
export const link = z.strictObject({
  targetId:key, type:z.enum(['prerequisite','related']), inferred:z.boolean(), source,
})
export const concept = scope.extend({
  id:key, title:z.string().trim().min(1).max(160),
  mnemonic:z.string().trim().min(1).max(300),
  explanation:z.string().trim().min(1).max(12000),
  example:z.string().trim().min(1).max(5000).optional(),
  source, links:z.array(link).max(12),references:z.array(lessonReference).min(1).max(6).optional(),
})
const version=z.number().int().positive()
export const revision=concept.extend({
  version, status:z.enum(['confirmed','draft','dismissed']), author:z.enum(['user','agent']),
  createdAt:z.iso.datetime(), bound:z.boolean(),
})
export const point=revision.extend({head:version,draft:revision.optional()})
export const summary=scope.extend({
  id:key,title:z.string(),version,head:version,links:z.array(link),pending:z.boolean(),confirmed:z.boolean(),
})
export const listPage=z.strictObject({items:z.array(summary),next:key.nullable()})
export const info=z.strictObject({permission,sections:z.array(key)})
export const historyPage=z.strictObject({revisions:z.array(revision),next:version.nullable()})
export const shelfCounts=z.array(z.strictObject({id:key,total:z.number().int(),pending:z.number().int()}))
export const subjectQuery=z.strictObject({subjectId:key})
export const listQuery=subjectQuery.extend({after:key.optional()})
export const readQuery=listQuery.extend({sectionId:key.optional(),id:key.optional()})
export const saveInput=z.strictObject({point:concept,expectedVersion:z.number().int().nonnegative()})
export const proposalInput=saveInput.extend({operationId:key.optional()})
export const locateInput=z.strictObject({subject:label,chapter:label,section:label,title:label.optional(),id:key.optional()})
const ordinal=z.number().int().nonnegative()
export const assessment=z.enum(['needsReview','understood','mastered'])
export const activity=z.strictObject({
  kind:z.enum(['lesson','review','correction','clear']),source,
  selfAssessment:z.strictObject({value:assessment,basis:source}).optional(),
  reviewOn:z.iso.date().optional(),note:source.optional(),
})
export const learningInput=scope.extend({
  id:key,version,expectedRevision:ordinal,operationId:key,confirmed:z.literal(true),
  activity,proposalOperationId:key.optional(),
})
export const learningEntry=z.strictObject({
  revision:version,version,author:z.enum(['user','agent']),bound:z.boolean(),createdAt:z.iso.datetime(),activity,
})
export const learningPage=z.strictObject({
  revision:ordinal,current:learningEntry.nullable(),staged:learningEntry.nullable(),
  history:z.array(learningEntry),next:version.nullable(),
})
export const learningReceipt=z.strictObject({
  id:key,subjectId:key,version,revision:version,status:z.enum(['recorded','pending','superseded','dismissed']),
  duplicate:z.boolean(),
})
export type AtlasDirectory=z.infer<typeof directory>
export type Activity=z.infer<typeof activity>
export type LearningEntry=z.infer<typeof learningEntry>
export type LearningInput=z.infer<typeof learningInput>
export type LearningPage=z.infer<typeof learningPage>
const change=z.strictObject({id:key,expectedVersion:version})
export const webInput=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('counts'),data:z.strictObject({})}),
  z.strictObject({action:z.literal('info'),data:subjectQuery}),
  z.strictObject({action:z.literal('learningInfo'),data:subjectQuery}),
  z.strictObject({action:z.literal('chatInfo'),data:subjectQuery}),
  z.strictObject({action:z.literal('connect'),data:directory}),
  z.strictObject({action:z.literal('directories'),data:z.strictObject({after:key.optional()})}),
  z.strictObject({action:z.literal('learning'),data:z.strictObject({id:key,before:version.optional()})}),
  z.strictObject({action:z.literal('record'),data:learningInput}),
  z.strictObject({action:z.literal('permission'),data:subjectQuery.extend({permission,expected:permission})}),
  z.strictObject({action:z.literal('list'),data:listQuery}),
  z.strictObject({action:z.literal('get'),data:z.strictObject({id:key})}),
  z.strictObject({action:z.literal('history'),data:z.strictObject({id:key,before:version.optional()})}),
  z.strictObject({action:z.literal('save'),data:saveInput}),
  z.strictObject({action:z.literal('confirm'),data:change.extend({expectedLearningRevision:ordinal.optional(),skipLearning:z.boolean().optional()})}),
  z.strictObject({action:z.literal('dismiss'),data:change}),
])

export type AtlasScope=z.infer<typeof scope>
export type AtlasLink=z.infer<typeof link>
export type AtlasContent=z.infer<typeof concept>
export type AtlasRevision=z.infer<typeof revision>
export type AtlasPoint=z.infer<typeof point>
export type AtlasSummary=z.infer<typeof summary>
export type AtlasPermission=z.infer<typeof permission>
export const summarize=(p:AtlasPoint):AtlasSummary=>({
  id:p.id,title:p.title,subjectId:p.subjectId,chapterId:p.chapterId,sectionId:p.sectionId,links:p.links,
  version:p.version,head:p.head,confirmed:p.status==='confirmed',pending:!!p.draft||p.status==='draft',
})
