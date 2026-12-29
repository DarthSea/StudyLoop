import {sameRecord, type State} from '../src/model'
import {learningInput,locateInput,type Activity,type LearningEntry,type LearningInput} from '../src/atlas/model'
import {RequestError} from './review'
import {locateDirectory,normalizeLabel} from './atlasDirectory'
import type {Environment} from './studyloop'

type Db=Environment['DB']
type EventRow={
  point_id:string;subject_id:string;revision:number;base_revision:number;content_version:number
  operation_id:string;proposal_id:string|null;author:'agent'|'user';source_session:string|null;created_at:string
  payload:string;state:'pending'|'recorded'|'dismissed'
}
const denied=()=>new RequestError('该科目未允许学习同步。请在图谱的 Agent 权限中核对授权。',403)
const stale=()=>new RequestError('讲解或学习记录已变化，请重新定位并核对版本。',409)
const privateGrant=`EXISTS(SELECT 1 FROM studyloop_atlas_access WHERE owner_id=? AND subject_id=?
    AND permission='propose' AND learning_sync IN (1,2))`
export const directGrant=`EXISTS(SELECT 1 FROM studyloop_atlas_access WHERE owner_id=? AND subject_id=?
    AND permission='propose' AND learning_sync=2)`

// Events on a proposed version are effective only if the very next version approves
// that draft. A rewrite or dismissal invalidates the staged event without erasing history.
const active=`(l.proposal_id IS NULL OR (n.status='confirmed' AND n.accepted_revision=l.revision))`
const eventQuery=`SELECT l.*, CASE WHEN ${active} THEN 'recorded'
  WHEN n.status IS NULL THEN 'pending' ELSE 'dismissed' END AS state
  FROM studyloop_atlas_learning l LEFT JOIN studyloop_atlas_versions n
    ON n.owner_id=l.owner_id AND n.point_id=l.point_id AND n.version=l.content_version+1`
function entry(r:EventRow):LearningEntry{
  return {revision:r.revision,version:r.content_version,createdAt:r.created_at,author:r.author,
    bound:!!r.source_session,activity:JSON.parse(r.payload)}
}

export async function learningHistory(db:Db,user:string,id:string,before?:number){
  const [last,page,latest]=await Promise.all([
    db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.point_id=? ORDER BY l.revision DESC LIMIT 1`)
      .bind(user,id).first<EventRow>(),
    db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.point_id=? AND l.revision<? AND ${active}
      ORDER BY l.revision DESC LIMIT 9`).bind(user,id,before??Number.MAX_SAFE_INTEGER).all<EventRow>(),
    before?db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.point_id=? AND ${active}
      ORDER BY l.revision DESC LIMIT 1`).bind(user,id).first<EventRow>():undefined,
  ])
  const current=latest??page.results[0]
  return {revision:last?.revision??0,staged:last?.state==='pending'?entry(last):null,
    current:current?entry(current):null,history:page.results.slice(0,8).map(entry),
    next:page.results.length>8?page.results[7].revision:null}
}

export async function locate(db:Db,user:string,seed:State,raw:unknown){
  const q=locateInput.parse(raw)
  if(!q.title&&!q.id)throw new RequestError('请提供知识点标题或 ID。')
  const path=await locateDirectory(db,user,seed,q)
  const {subjectId,chapterId,sectionId}=path
  const grant=await db.prepare(`SELECT permission,learning_sync FROM studyloop_atlas_access
    WHERE owner_id=? AND subject_id=? AND permission<>'off'`).bind(user,subjectId)
    .first<{permission:string;learning_sync:number}>()
  if(!grant)throw denied()
  const canSync=grant.permission==='propose'&&[1,2].includes(grant.learning_sync)
  const {results}=await db.prepare(`SELECT v.point_id AS id,v.version,json_extract(v.payload,'$.title') AS title
    FROM studyloop_atlas_versions v JOIN studyloop_atlas_access a
      ON a.owner_id=v.owner_id AND a.subject_id=v.subject_id
    WHERE v.owner_id=? AND v.subject_id=? AND v.chapter_id=? AND v.section_id=? AND a.permission<>'off'
      AND (? IS NULL OR v.point_id=?) AND v.status='confirmed'
      AND v.version=(SELECT MAX(x.version) FROM studyloop_atlas_versions x
        WHERE x.owner_id=v.owner_id AND x.point_id=v.point_id AND x.status='confirmed') ORDER BY v.point_id`)
    .bind(user,subjectId,chapterId,sectionId,q.id??null,q.id??null).all<{id:string;version:number;title:string}>()
  const matches=results.filter(r=>!q.title||normalizeLabel(r.title)===normalizeLabel(q.title))
  if(q.id&&!matches.length)throw new RequestError('这个知识点 ID 与指定目录或标题不匹配，请核对编号和当前确认稿。',409)
  const selected=matches.length===1?matches[0]:null
  let learning
  if(selected&&canSync){
    const args=[user,selected.id,user,subjectId]
    const revision=await db.prepare(`SELECT MAX(revision) AS revision FROM studyloop_atlas_learning
      WHERE owner_id=? AND point_id=? AND ${privateGrant}`).bind(...args).first<{revision:number|null}>()
    // A lookup may return the current self-rating, never the journal, evidence text or session.
    const latest=await db.prepare(`SELECT l.created_at AS at,json_extract(l.payload,'$.kind') AS kind,
      json_extract(l.payload,'$.selfAssessment.value') AS rating,json_extract(l.payload,'$.reviewOn') AS reviewOn
      FROM studyloop_atlas_learning l LEFT JOIN studyloop_atlas_versions n
      ON n.owner_id=l.owner_id AND n.point_id=l.point_id AND n.version=l.content_version+1
      WHERE l.owner_id=? AND l.point_id=? AND ${privateGrant} AND ${active} ORDER BY l.revision DESC LIMIT 1`)
      .bind(...args).first()
    learning={revision:revision?.revision??0,current:latest??null}
  }
  return {...path,canSync,canPropose:grant.permission==='propose',match:selected?'one':matches.length?'ambiguous':'none',
    matches:matches.slice(0,8),learning,path:'/#atlas/'+[subjectId,chapterId,sectionId,selected?.id].filter(Boolean).join('/')}
}

export type PairedLesson={operationId:string;activity:Activity}

// This is only called for a new point (version 1). The two statements execute
// in a single D1 transaction. A failure writing the event rolls back its draft.
export async function appendWithLesson<T>(db:Db,statement:ReturnType<Db['prepare']>,user:string,id:string,
  subject:string,session:string|null,proposalId:string,createdAt:string,pair:PairedLesson){
  const follow=db.prepare(`INSERT INTO studyloop_atlas_learning
    (owner_id,subject_id,point_id,revision,operation_id,base_revision,content_version,proposal_id,author,source_session,created_at,payload)
    SELECT v.owner_id,v.subject_id,v.point_id,1,?,0,v.version,v.operation_id,'agent',v.source_session,v.created_at,?
    FROM studyloop_atlas_versions v WHERE v.owner_id=? AND v.point_id=? AND v.subject_id=? AND v.version=1
      AND v.status='draft' AND v.author='agent' AND v.operation_id=? AND v.created_at=? AND v.source_session IS ?
      AND ${directGrant} AND NOT EXISTS(SELECT 1 FROM studyloop_atlas_learning l WHERE l.owner_id=v.owner_id AND l.point_id=v.point_id)
    RETURNING *`).bind(pair.operationId,JSON.stringify(pair.activity),user,id,subject,proposalId,createdAt,session,user,subject)
  const [draft,log]=await db.batch<T>([statement,follow])
  if(draft.results.length&&!log.results.length)throw stale()
  return draft.results[0]??null
}

export async function recordLearning(db:Db,user:string,raw:unknown,agent?:{session:string|null;direct?:boolean;receiptOnly?:boolean}){
  const data:LearningInput=learningInput.parse(raw)
  const {subjectId,chapterId,sectionId,id,version,operationId,expectedRevision,activity,proposalOperationId}=data
  const author=agent?'agent':'user',session=agent?.session??null
  const grant=agent?.direct?directGrant:privateGrant
  if(agent&&!await db.prepare(`SELECT 1 WHERE ${grant}`).bind(user,subjectId).first())throw denied()
  if(activity.kind==='clear'&&(activity.selfAssessment||activity.reviewOn||activity.note))
    throw new RequestError('撤回自评时仅记录原因。')
  const correction=activity.kind==='correction'||activity.kind==='clear'
  if((!agent||correction)&&proposalOperationId)throw stale()
  const target=await db.prepare(`SELECT status,author,operation_id,source_session FROM studyloop_atlas_versions
    WHERE owner_id=? AND subject_id=? AND chapter_id=? AND section_id=? AND point_id=? AND version=?`)
    .bind(user,subjectId,chapterId,sectionId,id,version)
    .first<{status:string;author:string;operation_id:string|null;source_session:string|null}>()
  if(!target)throw stale()
  if(proposalOperationId){
    if(target.status!=='draft'||target.author!=='agent'||target.operation_id!==proposalOperationId||
      target.source_session!==session)throw stale()
  }else if(target.status!=='confirmed')throw stale()
  const find=()=>db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.operation_id=?`).bind(user,operationId).first<EventRow>()
  const answer=async(row:EventRow,duplicate:boolean)=>{
    if(row.point_id!==id||row.author!==author||row.content_version!==version||row.base_revision!==expectedRevision||
      row.proposal_id!==(proposalOperationId??null)||row.source_session!==session||
      !sameRecord(JSON.parse(row.payload) as Activity,activity))throw stale()
    const newer=await db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.point_id=? AND l.revision>? AND ${active} LIMIT 1`)
      .bind(user,id,row.revision).first()
    const status=newer&&row.state==='recorded'?'superseded':row.state
    return {id,subjectId,version,revision:row.revision,status,duplicate}
  }
  const existing=await find()
  if(existing)return answer(existing,true)
  if(agent?.receiptOnly)throw stale()
  if(correction){
    const last=await db.prepare(`${eventQuery} WHERE l.owner_id=? AND l.point_id=? AND ${active}
      ORDER BY l.revision DESC LIMIT 1`).bind(user,id).first<EventRow>()
    if(!last||JSON.parse(last.payload).kind==='clear')throw stale()
  }
  // Check the grant, the authoritative version, an outstanding draft and the journal
  // cursor in the same insert. A lost HTTP response can be replayed without duplicates.
  const pending=`NOT EXISTS(SELECT 1 FROM studyloop_atlas_learning p JOIN studyloop_atlas_versions h
      ON h.owner_id=p.owner_id AND h.point_id=p.point_id AND h.version=p.content_version
      WHERE p.owner_id=? AND p.point_id=? AND p.proposal_id IS NOT NULL AND h.status='draft'
        AND NOT EXISTS(SELECT 1 FROM studyloop_atlas_versions f WHERE f.owner_id=p.owner_id AND f.point_id=p.point_id
          AND f.version>p.content_version))`
  const inserted=await db.prepare(`INSERT INTO studyloop_atlas_learning
      (owner_id,subject_id,point_id,revision,operation_id,base_revision,content_version,proposal_id,author,source_session,created_at,payload)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?
    WHERE ?=COALESCE((SELECT MAX(revision) FROM studyloop_atlas_learning WHERE owner_id=? AND point_id=?),0)
      AND ?=(SELECT MAX(version) FROM studyloop_atlas_versions WHERE owner_id=? AND point_id=?
        ${proposalOperationId?'':"AND status='confirmed'"})
      AND ${pending} ${agent?'AND '+grant:''}
    ON CONFLICT DO NOTHING RETURNING revision`)
    .bind(user,subjectId,id,expectedRevision+1,operationId,expectedRevision,version,proposalOperationId??null,
      author,session,new Date().toISOString(),JSON.stringify(activity),expectedRevision,user,id,version,user,id,
      user,id,...(agent?[user,subjectId]:[])).first()
  const saved=await find()
  if(!saved)throw stale()
  return answer(saved,!inserted)
}
