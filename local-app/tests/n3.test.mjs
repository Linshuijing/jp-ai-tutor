import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { createHash } from 'node:crypto'
import { grade, diagnosis } from '../src/jlpt/paper-review.mjs'
import { editionUnit } from '../shared/jlpt-corpus.mjs'
import { registerArchive, selectPassages, archive, passages } from '../src/edition/jlpt.mjs'
import { paperFor, evaluate, practiceStats } from '../src/edition/practice.mjs'
import { fields, markFor, markAnchor } from '../src/edition/exam-marks.mjs'
import { exportPractice, previewPractice } from '../src/edition/practice-backup.mjs'
import { validateJlptData } from '../scripts/validate-jlpt-v13.mjs'

const bytes = readFileSync('data/n3-reading.json','utf8').replaceAll('\r\n','\n')
const { articles } = JSON.parse(bytes)
const units = articles.map(editionUnit)
registerArchive({ units })

test('N3 全量导入固定题序、来源、原文和答案分层', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '88d0e37ead207cc8d7fba90681b1917f07571afa5fb49b22a5d50c2ed6736512')
  assert.equal(passages.length,248)
  assert.equal(archive.size,496)
  assert.equal(new Set(passages.map(a=>a.exam)).size,31)
  for (const kind of ['短篇','中篇','长篇','信息检索']) {
    const count = { 短篇:124, 中篇:62, 长篇:31, 信息检索:31 }[kind]
    assert.equal(selectPassages({ level:'N3',kind }).length,count)
  }
  const results = { machine:0, reference:0, ungraded:0 }
  for (const a of passages) {
    const paper = paperFor(a)
    results[paper.grading] += paper.items.length
    const ungraded = a.exam === 'N3-2020-12'
    assert.equal(paper.grading === 'ungraded', ungraded)
    const attempts = evaluate(paper, paper.items.map(q=>q.answer ?? 0))
    assert(attempts.every(item=>item.correct === (ungraded ? null : true)))
    assert.throws(()=>evaluate(paper, []))
    if (a.grading === 'reference') assert.match(paper.warning, /仅供练习/)
  }
  assert.deepEqual(results,{machine:400,reference:80,ungraded:16})
  const [q] = selectPassages({session:'N3-2012-07',query:'38'})
  assert.deepEqual(q.questions[0].options,['①','②','③','④'])
  assert.match(q.warning,/数量/)
})

test('重号按题页与题内位置定位，交卷、标记和备份均保留空答案',async()=>{
  const rows = ['25','27'].flatMap(query=>selectPassages({session:'N3-2020-12',query}))
  assert.equal(rows.length,4)
  const history = rows.map((a,i)=>{
    const paper = paperFor(a)
    const mark = markFor(paper,'q0-1',0,paper.items[0].options[0].length)
    assert.equal(markAnchor(paper,mark).articleId,a.snapshot.articleId+'-questions')
    return { id:'answer-'+i,paper,at:1,end:2,done:true,answers:paper.items.map(()=>1),flags:[],marks:[mark],draft:'' }
  })
  assert.equal(new Set(history.map(h=>h.paper.source)).size,4)
  assert.deepEqual((await previewPractice([],await exportPractice(history))).added,history)
  assert.deepEqual(practiceStats(history),[])
  const invalid = structuredClone(history[0].paper)
  invalid.items[0].answer = 1
  assert.throws(()=>evaluate(invalid,[0]),/判分/)
})

test('原稿多行选项保留换行位置，正文图表与补入注释可回跳',()=>{
  let restored=0, breaks=0, tables=0, questionFields=0
  for(const a of articles){
    const paper = paperFor(archive.get(a.id))
    restored += a.origins.filter(([origin])=>origin==='note').length
    for(const row of fields(paper)) {
      if(row.question) questionFields++
      if(row.text.includes('\t')) tables++
      const pos = row.text.indexOf('\u2028')
      if(pos<0) continue
      breaks++
      const anchor = markAnchor(paper,markFor(paper,row.field,pos+1,row.text.length))
      assert.equal(anchor.raw[0].quote,row.text.slice(pos+1))
    }
  }
  assert.deepEqual({restored,breaks,tables,questionFields},{restored:11,breaks:8,tables:204,questionFields:2480})
})

test('旧版计时训练按场次区分机审、补证和冲突，补证与冲突不进错题和复习', () => {
  let progress = {}
  let ungraded = 0, reference = 0
  for (const a of articles) {
    const { next, total, score } = grade(a, {}, progress, 1000)
    assert.equal(score, 0)
    if (a.verificationStatus === 'ungraded') {
      assert.equal(total, 0)
      ungraded += a.readingQuestions.length
      assert.equal(next,progress)
    } else if (a.verificationStatus === 'web-supplemented-practice') {
      reference += total
      assert.equal(next,progress)
    } else {
      assert.equal(total, a.readingQuestions.length)
      progress = next
    }
  }
  assert.deepEqual([ungraded,reference,Object.keys(progress).length],[16,80,400])
  assert.equal(diagnosis(articles,progress,Infinity).wrong.length,400)
  const disputed = articles.find(a=>a.exam==='2020-12')
  const q = disputed.readingQuestions[0]
  const changed = {...disputed,readingQuestions:[{...q,answer:1}]}
  assert.deepEqual(grade(changed,{[q.number]:1},progress,1000),{next:progress,score:0,total:0})
})

test('拒收误判分、普通场次重号和不匹配的来源标签',()=>{
  const result = validateJlptData({ readInput(file) {
    const data = JSON.parse(readFileSync(file))
    if(basename(file)==='n3-reading.json'){
      data.articles.find(a=>a.exam==='2020-12').readingQuestions[0].answer=1
      data.articles[1].readingQuestions[0].number=data.articles[0].readingQuestions[0].number
      data.articles[2].verificationStatus='ungraded'
    }
    return data
  }})
  for(const code of ['QUESTION_ANSWER_INVALID','QUESTION_KEY_DUPLICATE','N3_IDENTITY'])
    assert(result.errors.some(x=>x.code===code))
  for(const edit of [a=>a.verificationStatus='ungraded',a=>a.questions[0].answer=null]){
    const bad = structuredClone(units[0])
    edit(bad)
    assert.throws(()=>registerArchive({units:[bad]}))
    assert.equal(passages.length,248)
  }
})
