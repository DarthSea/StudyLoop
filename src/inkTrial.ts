import { blankAnswer, blankState, installQuestionSets, now, questionSetSchema, storedGradeSchema, type Attempt } from './model'
import { choiceDemo, reviewDemo } from './reviewProtocol'

const choices=[
  {id:'edges',type:'single',points:3,tags:['握手定理'],
    prompt:'一个无向图有 6 个顶点，各顶点的度数依次为 **4、3、3、2、2、2**。这个图共有多少条边？',
    options:[{id:'A',text:'6 条'},{id:'B',text:'8 条'},{id:'C',text:'12 条'},{id:'D',text:'16 条'}],answer:'B'},
  {id:'trees',type:'multiple',points:4,tags:['树'],
    prompt:'设 T 是一棵有 8 个顶点的无向树。下列说法中，哪些一定成立？',
    options:[{id:'A',text:'T 有 7 条边。'},{id:'B',text:'T 的每个顶点的度数都相同。'},
      {id:'C',text:'所有顶点的度数之和为 14。'},{id:'D',text:'任意两个不同顶点间有唯一的简单路径。'}],answer:'A、C、D'},
  {id:'odd',type:'trueFalse',points:2,tags:['顶点的度'],
    prompt:'一个有限无向图可以恰好有 3 个度数为奇数的顶点。',answer:'错误'},
]

// A real local practice attempt in a separate database. No chat binding or server writes.
export function trialAttempt(attemptId: string): Attempt {
  const snapshot = questionSetSchema.parse({
    type:'QuestionSet', schemaVersion:1,
    subject:{ id:'trial-math', name:'离散数学' },
    chapter:{ id:'trial-graph', name:'图论' },
    section:{ id:'trial-path', name:reviewDemo?'图论订正练习':'最短路径' },
    exam:{ id:'trial-exam', title:reviewDemo?'手写订正 · 示例卷':choiceDemo?'图论练习 · 选择与演算':'图论练习 · 最短路径', demo:true, kind:'课后练习', questions:[
      ...(choiceDemo ? choices : []),
      { id:'path', type:'composite', points:12, tags:['Dijkstra 算法'],
        prompt:'在下图所示的无向带权图中，以顶点 **A** 为起点，使用 Dijkstra 算法求到其余各顶点的最短路径。',
        graph:{
          nodes:[{id:'A',label:'A',x:10,y:50},{id:'B',label:'B',x:50,y:12},{id:'C',label:'C',x:50,y:88},{id:'D',label:'D',x:90,y:50}],
          edges:[{from:'A',to:'B',label:'2'},{from:'A',to:'C',label:'5'},{from:'B',to:'C',label:'1'},{from:'B',to:'D',label:'6'},{from:'C',to:'D',label:'3'}],
          caption:'图 1　边上的数字表示权值',
        },
        parts:[
          {id:'1',points:3,prompt:'从 A 出发，写出 B、C、D 的初始距离。',answer:'2，5，∞。'},
          {id:'2',points:5,prompt:'按顺序写出每轮确定的顶点，并记录各顶点的距离变化。',answer:'A → B → C → D。确定 B 后，C 更新为 3，D 更新为 8。确定 C 后，D 更新为 6。'},
          {id:'3',points:4,prompt:'写出从 A 到 D 的最短路径，并计算它的总权值。',answer:'A → B → C → D，总权值为 6。'},
        ] },
      {id:'tree',type:'short',points:5,tags:['树'],prompt:'画出一棵有 6 个顶点、恰好有 3 个叶结点的无向树，并写出各顶点的度数。'},
      {id:'degree',type:'proof',points:5,tags:['握手定理'],prompt:'请证明，在有限无向图中，度数为奇数的顶点必有偶数个。'},
    ] },
  })
  const stamp = now()
  return {id:attemptId, examId:snapshot.exam.id, snapshot, mode:'practice', answers:{}, startedAt:stamp, updatedAt:stamp, elapsedMs:0}
}
export function trialState() {
  const attempt = trialAttempt('ink-trial')
  const state = installQuestionSets(blankState(),[attempt.snapshot])
  if(reviewDemo){
    attempt.submittedAt=attempt.updatedAt
    attempt.answers={
      path:{...blankAnswer(),parts:{'1':{text:'2，5，∞',images:[]},'2':{text:'A，B，C，D',images:[]},'3':{text:'A → B → D，长度为 8。',images:[]}}},
      tree:{...blankAnswer(),text:'我画了一条由 6 个顶点组成的链。度数依次为 1、2、2、2、2、1。'},
      degree:{...blankAnswer(),text:'所有顶点的度数之和是偶数，所以奇度顶点有偶数个。'},
    }
    state.grades.push(storedGradeSchema.parse({
      type:'GradingResult',schemaVersion:1,subjectId:attempt.snapshot.subject.id,examId:attempt.examId,
      attemptId:attempt.id,gradingId:'review-example',gradedBy:'示例批改',importedAt:attempt.updatedAt,
      results:[
        {questionId:'path',score:5,parts:[{id:'1',score:3,feedback:'初始距离正确。'},
          {id:'2',score:2,feedback:'顺序正确，还需要写出更新后的距离。'},{id:'3',score:0,feedback:'试试从 B 经过 C 再到 D。'}],
          explanation:'经过 B 后，到 C 的最短距离变为 3。再经过 C，到 D 的距离可以从 8 缩短到 6。'},
        {questionId:'tree',score:2,correctAnswer:'一种可行的度数序列为 3、2、2、1、1、1。',
          deductions:'链只有两个叶结点，题目要求恰好三个。',
          explanation:'先画一个中心顶点并引出三条边，再在其中两条边上各增加一个顶点。这样会多出两个度为 2 的顶点，叶结点仍有三个。'},
        {questionId:'degree',score:3,explanation:'由握手定理，所有顶点度数之和等于边数的两倍。减去所有偶数度后，余下的和仍为偶数，因此相加的奇数必为偶数个。',
          deductions:'补上从总和的奇偶性推到奇度顶点个数的这一步。'},
      ],
    }))
  }
  state.attempts.push(attempt)
  return state
}
