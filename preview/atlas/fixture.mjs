// Isolated V3 examples. Neither the catalog nor these explanations are imported by src/ or worker/.
import catalog from './catalog.json' with {type:'json'}
import lessons from './lessons.json' with {type:'json'}
import {accountFor,call,user,url,worker} from '../../tests/v3-fixture.mjs'
import assert from 'node:assert/strict'

const subjects=['atlas-discrete','atlas-systems','atlas-structures']
export const sets=[],points=[]
for(const [i,[name,chapters]] of catalog.entries()){
  const subject={id:subjects[i],name}
  for(const [j,[name,sections]] of chapters.entries()){
    const chapter={id:subject.id+'-c'+(j+1),name}
    for(const [k,[name,titles]] of sections.entries()){
      const section={id:chapter.id+'-s'+(k+1),name}
      const questions=titles.map((title,n)=>{
        const [mnemonic,explanation,example]=lessons[title]
        points.push({id:section.id+'-p'+(n+1),subjectId:subject.id,chapterId:chapter.id,sectionId:section.id,
          title,mnemonic,explanation,...(example?{example}:{}),links:[],source:'图谱 V3 示例讲解 · '+name})
        return {id:'q'+(n+1),type:'short',prompt:'请用自己的话解释「'+title+'」，再举一个不同的例子。',tags:[title],points:5,source:'图谱预览 · 合成自测题'}
      })
      sets.push({type:'QuestionSet',schemaVersion:1,subject,chapter,section,
        exam:{id:section.id+'-quiz',title:name+' · 简答自测',kind:'课后练习',demo:true,questions}})
    }
  }
}
// Each edge is deliberate. No links are derived from adjacency or membership in a section.
for(const [from,to,reason,inferred=false] of [
  ['Prim 算法','割性质','跨割的最轻边解释了每次扩展为何安全。'],
  ['Prim 算法','生成树定义','先明确要覆盖所有顶点且无环。'],
  ['Prim 算法','Kruskal 算法','两种最小生成树算法可以对比选边策略。',true],
  ['Kruskal 算法','交换论证','可用交换论证检查贪心选择。'],
  ['Kruskal 算法','生成树定义','目标是选取不成环且覆盖全部顶点的边。'],
  ['根与孩子','树的定义','为树选根后才能讨论父子。'],
  ['叶与内部顶点','根与孩子','按有无孩子区分叶。'],
  ['欧拉回路','度数条件','各点度数的奇偶性是判断条件之一。'],
  ['增广路','残量网络','沿残量网络寻找可增广的路径。'],
  ['最大流最小割','增广路','可从不存在增广路理解割容量。',true],
  ['检测与纠错','最小距离','码距决定检错和纠错的保证范围。'],
  ['最小距离','海明距离','比较不同码字间的距离。'],
  ['栈帧','返回地址','过程调用时共同分析。',true],
  ['文件偏移','文件描述符','联系打开文件后的读写位置。',true],
  ['连通分量','DFS','可选择深度优先遍历。',true],
  ['连通分量','BFS','可选择广度优先遍历。',true],
  ['递推模型','初始条件','给出起始状态才能算出具体项。',true],
  ['归纳验证','递推模型','先确定要验证的递推关系。'],
  ['重根情形','特征方程','先求根，再确定重数。'],
]){
  const a=points.find(p=>p.title===from),b=points.find(p=>p.title===to&&p.subjectId===a.subjectId)
  a.links.push({targetId:b.id,type:inferred?'related':'prerequisite',inferred,source:'示例批注 · '+reason})
}

export async function post(db,action,data){
  const r=await worker.fetch(new Request(url+'/api/studyloop/atlas',{method:'POST',
    headers:{'Content-Type':'application/json','oai-authenticated-user-id':user,'X-StudyLoop-Account':accountFor(user),Origin:url},
    body:JSON.stringify({action,data})}),db.env)
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
}
export async function populate(db){
  assert.equal(points.length,93)
  assert.equal(Object.keys(lessons).length,92)
  for(const questionSet of sets){
    const result=await call(db,'import_question_set',{questionSet},user,null)
    assert.ok(!result.isError,result.content[0].text)
  }
  const ready=new Set()
  while(ready.size<points.length){
    const batch=points.filter(p=>!ready.has(p.id)&&p.links.every(l=>ready.has(l.targetId)))
    assert.ok(batch.length,'Cyclic sample dependencies')
    for(const point of batch){
      await post(db,'save',{point,expectedVersion:0})
      await post(db,'confirm',{id:point.id,expectedVersion:1})
      ready.add(point.id)
    }
  }
}
