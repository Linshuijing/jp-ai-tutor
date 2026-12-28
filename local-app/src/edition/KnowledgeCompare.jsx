import React from 'react'
import { describe } from './families.mjs'
export function FamilyLinks({ families, card, record, select }) {
  const keys = new Set(['前项 ' + card.title, '后项 ' + card.title])
  for (const part of record.parts.filter((x) => x.sure)) {
    keys.add('前项 ' + part.a)
    keys.add('后项 ' + part.b)
  }
  return [...keys].map((key) => {
    const other = [...(families.family.get(key) ?? [])].filter(([word]) => word !== card.title)
    if (!other.length) return null
    return (
      <section className="wordFamily" key={key}>
        <h3>
          {key.slice(0, 2)}为「{key.slice(3)}」的复合动词 <small>{other.length}</small>
        </h3>
        <div>
          {other.map(([word, id]) => (
            <button lang="ja" key={word} onClick={() => select(id)}>
              {word}
            </button>
          ))}
        </div>
      </section>
    )
  })
}
export function Compare({ review, card, record }) {
  if (!review) return null
  const { stale, votes, diff, consensus, conflicts } = review
  const caption = stale
    ? '词条已修订，以下为修订前的结果'
    : diff.length
      ? conflicts.length
        ? '明确冲突 · ' + conflicts.join('、')
        : '标注差异 · ' + diff.join('、')
      : votes[0] && votes[1]
        ? '已返回的标签与拆分一致'
        : '等待双审'
  return (
    <section className="kbCompare">
      <h3>分类对照</h3>
      <p>{caption}</p>
      <dl>
        <dt>当前词条</dt>
        <dd>
          {[
            ...(card.pos ?? []),
            ...[...record.tags].filter((t) => /五段|一段|不规则|^自动词|^他动词|^复合动词/.test(t)),
          ].join(' · ') || card.kind}
        </dd>
        {votes.map((v, i) => (
          <React.Fragment key={i}>
            <dt>{['千问 4', 'DeepSeek', 'Sol'][i]}</dt>
            <dd>
              {describe(v)}
              {v?.parts && !consensus && (
                <div lang="ja">
                  {v.parts[0]} → {v.parts[1]} ＋ {v.parts[2]}
                </div>
              )}
            </dd>
          </React.Fragment>
        ))}
      </dl>
      {consensus && (
        <p>
          三方构词分析相同　
          <span lang="ja">
            {consensus[0]} → {consensus[1]} ＋ {consensus[2]}
          </span>
        </p>
      )}
      <small>
        明确冲突指活用或自他标签互斥，或给出了不同的完整拆分。模型只看词头、假名和词性。结果不改变词典释义、划词或收藏。
      </small>
    </section>
  )
}
export function AuditBar({ snapshot, refresh, error, busy, value, onChange, close }) {
  const stats = React.useMemo(() => {
    if (!snapshot) return null
    const paired = snapshot.rows.filter((r) => r.votes[0] && r.votes[1]).length
    return (
      <span>
        双审 {paired.toLocaleString()} / {snapshot.total.toLocaleString()} 组　
        {new Date(snapshot.updatedAt).toLocaleTimeString('zh-CN')} 更新
      </span>
    )
  }, [snapshot])
  return (
    <div className="kbAudit">
      <button aria-pressed={Boolean(snapshot)} disabled={busy} onClick={refresh}>
        {busy ? '正在载入…' : snapshot ? '刷新审核结果' : '查看分类对照'}
      </button>
      {snapshot && (
        <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="按模型复核结果筛选">
          <option value="">全部记录</option>
          {[
            '已双审',
            '标签一致',
            '存在分歧',
            '明确冲突',
            '标注差异',
            '模型存疑',
            '活用分歧',
            '自他分歧',
            '词性分歧',
            '语法功能分歧',
            '构词分歧',
            '拆分分歧',
            '三方同拆',
            '记录已变更',
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
      {snapshot && <button onClick={close}>收起对照</button>}
      <small role="status">{error ? '本机审核快照暂不可用，词典可正常使用。' : stats}</small>
    </div>
  )
}
