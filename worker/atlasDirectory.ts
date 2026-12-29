import {type State} from '../src/model'
import {type AtlasDirectory} from '../src/atlas/model'
import {RequestError} from './review'
import type {Environment} from './studyloop'

type Db=Environment['DB']
type PathRow={subject_id:string,subject_name:string,chapter_id:string,chapter_name:string,section_id:string,section_name:string}
const columns='subject_id,subject_name,chapter_id,chapter_name,section_id,section_name'
const fromRow=(r:PathRow):AtlasDirectory=>({
  subject:{id:r.subject_id,name:r.subject_name},
  chapter:{id:r.chapter_id,name:r.chapter_name,subjectId:r.subject_id},
  section:{id:r.section_id,name:r.section_name,chapterId:r.chapter_id},
})
const collision=()=>new RequestError('目录名称或归属已变化，请在题库核对科目、章节和小节。',409)
export async function directories(db:Db,user:string,after=''){
  const {results}=await db.prepare(`SELECT ${columns} FROM studyloop_atlas_directories
    WHERE owner_id=? AND section_id>? ORDER BY section_id LIMIT 65`).bind(user,after).all<PathRow>()
  return {items:results.slice(0,64).map(fromRow),next:results.length>64?results[63].section_id:null}
}

// The owner explicitly connects an existing local hierarchy. Never fabricate an exam,
// enroll a client, or upload any other local branches, even within the same book.
export async function connectDirectory(db:Db,user:string,seed:State,path:AtlasDirectory){
  const {subject:s,chapter:c,section:t}=path
  if(c.subjectId!==s.id||t.chapterId!==c.id||
    seed.subjects.some(row=>row.id===s.id&&row.name!==s.name)||
    seed.chapters.some(row=>row.id===c.id&&(row.name!==c.name||row.subjectId!==s.id))||
    seed.sections.some(row=>row.id===t.id&&(row.name!==t.name||row.chapterId!==c.id)))throw collision()
  const conflict=`WHERE owner_id=? AND ((subject_id=? AND subject_name<>?)
      OR (chapter_id=? AND (chapter_name<>? OR subject_id<>?))
      OR (section_id=? AND (section_name<>? OR chapter_id<>?)))`
  const check=[user,s.id,s.name,c.id,c.name,s.id,t.id,t.name,c.id]
  const row=await db.prepare(`INSERT INTO studyloop_atlas_directories(owner_id,${columns},created_at)
    SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM studyloop_imports ${conflict})
      AND NOT EXISTS (SELECT 1 FROM studyloop_atlas_directories ${conflict})
    ON CONFLICT(owner_id,section_id) DO NOTHING RETURNING section_id`)
    .bind(user,s.id,s.name,c.id,c.name,t.id,t.name,new Date().toISOString(),...check,...check).first()
  if(!row){
    const same=await db.prepare(`SELECT 1 FROM studyloop_atlas_directories WHERE owner_id=? AND subject_id=? AND subject_name=?
      AND chapter_id=? AND chapter_name=? AND section_id=? AND section_name=?`)
      .bind(user,s.id,s.name,c.id,c.name,t.id,t.name).first()
    if(!same)throw collision()
  }
  return {connected:true,sectionId:t.id}
}

export function normalizeLabel(s:string){
  return s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
}
function match<T extends {name:string,id:string}>(items:T[],input:string){
  const unique=[...new Map(items.map(row=>[row.id,row])).values()]
  const exact=unique.filter(r=>r.id===input)
  const options=exact.length?exact:unique.filter(r=>normalizeLabel(r.name)===normalizeLabel(input))
  if(options.length!==1)throw new RequestError(options.length?'目录重名，请改用目录 ID。':'未找到获准的目录，请核对名称或在网页连接该小节并授权。',409)
  return options[0]
}
export async function locateDirectory(db:Db,user:string,seed:State,q:{subject:string;chapter:string;section:string}){
  // Restrict metadata to explicitly granted subjects, never load paper titles or study records.
  const sources=['studyloop_imports','studyloop_atlas_directories']
  const grants=await db.prepare('SELECT subject_id FROM studyloop_atlas_access WHERE owner_id=? AND permission<>\'off\'')
    .bind(user).all<{subject_id:string}>()
  const allowed=new Set(grants.results.map(g=>g.subject_id))
  const names=await db.prepare(sources.map(table=>`SELECT DISTINCT d.subject_id AS id,d.subject_name AS name
    FROM ${table} d JOIN studyloop_atlas_access a ON a.owner_id=d.owner_id AND a.subject_id=d.subject_id
    WHERE a.owner_id=? AND a.permission<>'off'`).join(' UNION ')).bind(user,user).all<{id:string;name:string}>()
  const subject=match([...seed.subjects.filter(s=>allowed.has(s.id)),...names.results],q.subject)
  const paths=await db.prepare(sources.map(table=>`SELECT DISTINCT ${columns} FROM ${table}
    WHERE owner_id=? AND subject_id=?`).join(' UNION '))
    .bind(user,subject.id,user,subject.id).all<PathRow>()
  const rows=paths.results.map(fromRow)
  const chapter=match([...seed.chapters,...rows.map(r=>r.chapter)].filter(c=>c.subjectId===subject.id),q.chapter)
  const section=match([...seed.sections,...rows.map(r=>r.section)].filter(s=>s.chapterId===chapter.id),q.section)
  return {subjectId:subject.id,chapterId:chapter.id,sectionId:section.id,
    names:[subject.name,chapter.name,section.name]}
}

// The chat entry point only sees directories whose owner explicitly chose direct
// sync. It does not need a paper, recent exam list, attempt, or journal text.
export async function directPaths(db:Db,user:string,seed:State){
  const {results}=await db.prepare(`SELECT subject_id FROM studyloop_atlas_access
    WHERE owner_id=? AND permission='propose' AND learning_sync=2`).bind(user).all<{subject_id:string}>()
  const allowed=new Set(results.map(r=>r.subject_id))
  const paths=new Map<string,AtlasDirectory>()
  if(!allowed.size)return []
  const subjects=new Map(seed.subjects.filter(s=>allowed.has(s.id)&&!s.archived).map(s=>[s.id,s]))
  const chapters=new Map(seed.chapters.filter(c=>subjects.has(c.subjectId)&&!c.archived).map(c=>[c.id,c]))
  for(const section of seed.sections){
    const chapter=chapters.get(section.chapterId)
    if(chapter&&!section.archived)paths.set(section.id,{subject:subjects.get(chapter.subjectId)!,chapter,section})
  }
  const sql=['studyloop_imports','studyloop_atlas_directories'].map(table=>
    `SELECT DISTINCT ${columns} FROM ${table} d WHERE d.owner_id=? AND EXISTS(
      SELECT 1 FROM studyloop_atlas_access a WHERE a.owner_id=d.owner_id AND a.subject_id=d.subject_id
      AND a.permission='propose' AND a.learning_sync=2)`).join(' UNION ')
  const rows=await db.prepare(sql).bind(user,user).all<PathRow>()
  for(const r of rows.results)if(allowed.has(r.subject_id))paths.set(r.section_id,fromRow(r))
  return [...paths.values()]
}
