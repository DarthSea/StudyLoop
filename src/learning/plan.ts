import {z} from 'zod'
import {key,chatUrl} from '../model'

export const caption=z.string().trim().min(1).max(160)
export const priority=z.enum(['高','中','低'])
export const dateOnly=z.iso.date()
export const planFields=z.object({
  title:caption,due:dateOnly,minutes:z.number().int().min(1).max(1440),priority,
  done:z.boolean(),archived:z.boolean(),
  subjectId:key.optional(),subjectName:caption.optional(),
  chapterId:key.optional(),chapterName:caption.optional(),
  examId:key.optional(),examTitle:caption.optional(),
  sourceChatUrl:chatUrl.optional(),
}).strict().refine(f=>!!f.subjectId===!!f.subjectName&&!!f.chapterId===!!f.chapterName&&!!f.examId===!!f.examTitle
  &&(!f.chapterId||!!f.subjectId)&&(!f.examId||!!f.chapterId),'请完整填写科目、章节和试卷关联。')
export const changeSchema=z.object({
  id:key,expectedVersion:z.number().int().nonnegative(),operationId:key,fields:planFields,
}).strict()
export const taskSchema=changeSchema.omit({operationId:true,expectedVersion:true}).extend({
  version:z.number().int().positive(),link:key,origin:z.enum(['chat','site']),bound:z.boolean(),
  createdAt:z.iso.datetime(),updatedAt:z.iso.datetime(),
  attemptId:key.nullable(),submittedAt:z.iso.datetime().nullable(),gradedAt:z.iso.datetime().nullable(),
  cloudSubmission:z.boolean(),cloudGrade:z.boolean()
})
export const taskPage=z.object({tasks:z.array(taskSchema),next:key.nullable()})
export const taskProgress=z.object({link:key,examId:key,attemptId:key,submittedAt:z.iso.datetime(),gradedAt:z.iso.datetime().optional()}).strict()
export type PlanFields=z.infer<typeof planFields>
export type Task=z.infer<typeof taskSchema>
export type PlanChange=z.infer<typeof changeSchema>
export type Progress=z.infer<typeof taskProgress>
export const completed=(t:Task)=>t.fields.done||!!t.submittedAt
export const phase=(t:Task)=>t.fields.archived?'已归档':t.gradedAt?'已批改':t.submittedAt?'已交卷':t.fields.done?'已完成':'待办'
