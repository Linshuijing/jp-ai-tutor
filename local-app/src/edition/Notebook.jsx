import { noteParts } from './note-routing.mjs'
import { suggestNote, noteIndex, fillNote } from './note-routing.mjs'
import { groupNotes } from './notebook.mjs'
import { ImageNotes } from './ImageNotes.jsx'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import { blank, categories, fromCard, fieldsOf, searchNotes, grammarMatches } from './notebook.mjs'
import { anchorKey, book, locationLabel } from './lookup.mjs'
import { core, filters, findCards, normalize } from './catalog.mjs'
import { loadIndex } from './load-index.mjs'
import './notebook.css'

const buttonText = (n) => (n.category === '单词' && n.pos ? n.category + ' · ' + n.pos : n.category)
const sourceName = (a) => book(a.articleId).title + ' · ' + locationLabel(book(a.articleId), a.raw[0].p)
const linkTerm = (s) =>
  s
    .split(/[.…～〜]+/u)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)[0] || s
function GrammarLink({ value, change }) {
  const [index, setIndex] = useState(core),
    [query, setQuery] = useState(value.title)
  useEffect(() => {
    loadIndex()
      .then(setIndex)
      .catch(() => {})
  }, [])
  useEffect(() => setQuery(value.title), [value.title])
  const linked = index.find((x) => x.card.id === value.link)?.card
  const matches = useMemo(() => {
    const words = query
      .trim()
      .split(/[.…～〜]+/u)
      .map(normalize)
      .filter(Boolean)
    if (!words.length) return []
    return findCards(index, words[0], '语法')
      .filter((c) => words.every((w) => normalize(c.title).includes(w)))
      .slice(0, 30)
  }, [query, index])
  return (
    <details className="indexPicker">
      <summary>{linked ? '已关联 · ' + linked.title : value.link ? '保留原索引' : '关联知识库语法'}</summary>
      <input
        type="search"
        aria-label="查找语法索引"
        placeholder="输入语法形式"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {value.link && (
        <button type="button" onClick={() => change({ link: '' })}>
          解除关联
        </button>
      )}
      {!matches.length && <small>没有对应词条，可以先保存笔记。</small>}
      {matches.map((c) => (
        <button
          type="button"
          key={c.id}
          aria-pressed={c.id === value.link}
          onClick={() =>
            change({
              link: c.id,
              title: value.title || c.title,
              meaning: value.meaning || c.senses?.[0] || '',
            })
          }
        >
          {c.title} · {c.senses?.[0] || c.levels?.join(' / ')}　{c.id.startsWith('db:') ? '词典' : '篇内'}
        </button>
      ))}
    </details>
  )
}

function Editor({ initial, close, submit, heading, scan }) {
  const [images, toggle] = useState(false)
  const [index, setIndex] = useState(null)
  const routing = useMemo(() => noteIndex(index ?? []), [index])
  useEffect(() => {
    let mounted = true
    loadIndex()
      .then((rows) => {
        if (mounted) setIndex(rows)
      })
      .catch(() => {
        if (mounted) setIndex(core)
      })
    return () => {
      mounted = false
    }
  }, [])
  const dialog = useRef(null)
  const [draft, set] = useState(initial),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const hint = useMemo(() => suggestNote(routing, draft), [routing, draft.title, draft.reading])
  const suggestion =
    hint?.category && (hint.category !== draft.category || (hint.pos && hint.pos !== draft.pos))
  const change = (patch) => set((d) => ({ ...d, ...patch }))
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  async function save(e) {
    e.preventDefault()
    if (!draft.title.trim() || busy) return
    wait(true)
    const routed = scan && draft.category === '单词' ? fillNote(routing, draft) : draft
    const ok = await submit({
      ...routed,
      title: draft.title.trim(),
      pos: routed.category === '单词' ? routed.pos.trim() : '',
    })
    if (ok) close()
    else {
      wait(false)
      fail('未保存，请检查其他窗口的修改。草稿仍保留。')
    }
  }
  return (
    <dialog
      ref={dialog}
      className="noteEditor"
      aria-label={heading}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <h2>{heading}</h2>
      {scan && (
        <>
          <div className="bookTabs">
            <button disabled={busy} aria-pressed={!images} onClick={() => toggle(false)}>
              手动填写
            </button>
            <button disabled={busy} aria-pressed={images} onClick={() => toggle(true)}>
              AI 识图导入
            </button>
          </div>
          <div hidden={!images}>
            <ImageNotes routing={routing} active={images} {...scan} {...{ close, busy, wait }} />
          </div>
        </>
      )}
      <form hidden={images} onSubmit={save}>
        <div className="noteFields">
          <label>
            笔记本
            <select value={draft.category} onChange={(e) => change({ category: e.target.value, link: '' })}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {draft.category === '单词' && (
            <label>
              词性
              <input
                value={draft.pos}
                list="note-classes"
                maxLength={40}
                placeholder="选择或填写"
                onChange={(e) => change({ pos: e.target.value })}
              />
              <datalist id="note-classes">
                {[...filters, '接尾词', '接头词'].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </datalist>
            </label>
          )}
        </div>
        <label>
          {draft.category === '句子' ? '日语原句' : '标题'}
          <textarea
            rows={2}
            required
            maxLength={4000}
            value={draft.title}
            onChange={(e) => change({ title: e.target.value, link: '' })}
          />
        </label>
        {!index && <small>正在核对本机词性…</small>}
        {!draft.link && hint && (
          <div className="noteRouting">
            {suggestion ? (
              <button
                type="button"
                onClick={() => change({ category: hint.category, pos: hint.pos, link: '' })}
              >
                {scan && !draft.pos && hint.pos && draft.category === '单词'
                  ? '保存时补入词性 · '
                  : '采用建议 · '}
                {hint.category} {hint.pos}
              </button>
            ) : !hint.category ? (
              <small>同名词条的分类不同，请核对词性和用法。</small>
            ) : null}
            {hint.cards.length > 0 && draft.category !== '语法' && (
              <details>
                <summary>选择关联词条 · {hint.cards.length}</summary>
                {hint.cards.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => {
                      const n = fromCard(c)
                      change({
                        category: n.category,
                        link: c.id,
                        pos: n.pos,
                        reading: draft.reading || (c.reads?.length === 1 ? n.reading : ''),
                      })
                    }}
                  >
                    {c.title}　{c.reads?.join(' / ')} · {c.pos?.join(' / ') || c.kind}　
                    {c.senses?.join('；').slice(0, 80)}
                  </button>
                ))}
              </details>
            )}
          </div>
        )}
        {draft.link && draft.category !== '语法' && (
          <button type="button" onClick={() => change({ link: '' })}>
            解除词条关联
          </button>
        )}
        {draft.category === '语法' && <GrammarLink value={draft} change={change} />}
        {['单词', '词组'].includes(draft.category) && (
          <label>
            读音
            <input
              maxLength={500}
              value={draft.reading}
              onChange={(e) => change({ reading: e.target.value })}
            />
          </label>
        )}
        <label>
          {draft.category === '句子' ? '译文' : '释义与用法'}
          <textarea
            rows={2}
            maxLength={2000}
            value={draft.meaning}
            onChange={(e) => change({ meaning: e.target.value })}
          />
        </label>
        <label>
          我的笔记
          <textarea
            rows={3}
            maxLength={2000}
            placeholder="补充例句，输入 [[書き直す]] 可链接到词头"
            value={draft.text}
            onChange={(e) => change({ text: e.target.value })}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="between">
          <button type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!draft.title.trim() || busy}>
            保存笔记
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function Collect({ ctx, item, focus }) {
  const [edit, show] = useState(false)
  const existing =
    ctx.notes.find((n) => n.id === item.id) ??
    (!focus && !/^(card:sense:|(?:card|span):teaching:)/.test(item.id) && item.sources.length
      ? ctx.notes.find(
          (n) =>
            /^(converted:|clip:)/.test(n.id) &&
            n.sources.some((a) => anchorKey(a) === anchorKey(item.sources[0])),
        )
      : null)
  const saved =
    existing && item.sources.every((a) => existing.sources.some((b) => anchorKey(a) === anchorKey(b)))
  const paused =
    focus && ctx.data.favorites.some((f) => !f.active && f.target.usageId === focus.target.usageId)
  function collect(fields) {
    const record = { ...item, ...fields }
    const action = focus
      ? { type: 'save', result: focus, fields }
      : { type: 'collect', id: item.id, item: record }
    return ctx.save(
      action,
      existing ? '已补充原文出处' : paused ? '已恢复原收藏和笔记' : '已收藏到「' + buttonText(record) + '」',
    )
  }
  return (
    <div className="capture">
      <button
        className="primary"
        disabled={!ctx.ready}
        onClick={() => (saved ? ctx.openNote(existing.id) : collect())}
      >
        {saved
          ? '已收藏 · 查看笔记'
          : existing
            ? '追加本句出处'
            : paused
              ? '恢复原收藏'
              : '收藏到' + buttonText(item)}
      </button>
      {focus && !saved && <small>{existing || paused ? '保留原有复习进度' : '同时加入复习'}</small>}
      {!existing && !paused && (
        <button className="textBtn" disabled={!ctx.ready} onClick={() => show(true)}>
          改分类 / 写笔记
        </button>
      )}
      {edit && (
        <Editor initial={fieldsOf(item)} close={() => show(false)} submit={collect} heading="收藏到笔记本" />
      )}
    </div>
  )
}

function Note({ note, ctx, Sentence, edit }) {
  const [removing, ask] = useState(false)
  const scheduled = note.id.startsWith('usage:')
  const [index, setIndex] = useState(core)
  useEffect(() => {
    if (note.category !== '句子')
      loadIndex()
        .then(setIndex)
        .catch(() => {})
  }, [note.category])
  const matches = useMemo(() => (note.category === '语法' ? grammarMatches(index, note) : []), [index, note])
  const link = note.link
  const pattern = note.id.startsWith('card:teaching:') ? note.id.slice('card:teaching:'.length) : ''
  const layer = note.id.startsWith('span:teaching:') ? 'word' : pattern.slice(3) || undefined
  const indexed = !link && pattern && pattern === note.category + ':' + note.title
  const term = note.category === '语法' ? linkTerm(note.title) : note.title
  return (
    <section className="notePage card">
      <div className="between">
        <small>{buttonText(note)}</small>
        <button onClick={edit}>编辑与分类</button>
      </div>
      <h2 lang="ja">{note.title}</h2>
      {note.reading && <p className="kana">{note.reading}</p>}
      {note.meaning && <p>{note.meaning}</p>}
      {note.text && (
        <div className="myMemo">
          <small>我的笔记</small>
          <p>
            {noteParts(note.text).map((part, i) =>
              part.term ? (
                <button
                  key={i}
                  className="memoLink"
                  lang="ja"
                  onClick={() => ctx.learn({ query: part.term, fromNote: note.id })}
                >
                  {part.term}
                </button>
              ) : (
                part.text
              ),
            )}
          </p>
        </div>
      )}
      {note.category !== '句子' && (
        <button
          onClick={() =>
            ctx.learn({ id: link || undefined, query: link || indexed ? note.title : term, fromNote: note.id,
              teachingKey: indexed ? pattern : undefined })
          }
        >
          {link ? '查看关联词条' : '在知识库查找'} ↗
        </button>
      )}
      {!link && !scheduled && note.category !== '句子' && (
        <details>
          <summary>匹配知识库 · 确认后关联，保留原笔记</summary>
          {findCards(index, note.title)
            .filter(
              (c) =>
                normalize(c.title) === normalize(note.title) &&
                (!note.reading || !c.reads?.length || c.reads.includes(note.reading)),
            )
            .map((c) => (
              <div key={c.id}>
                <button
                  className="source"
                  onClick={() =>
                    ctx.save(
                      {
                        type: 'editNote',
                        id: note.id,
                        previous: note,
                        fields: { ...fieldsOf(note), link: c.id },
                      },
                      '已关联词条，保留原释义和出处',
                    )
                  }
                >
                  {c.kind} · {c.title} {c.reads?.join(' / ')}　{c.senses?.[0] || '暂无释义'} · 关联
                </button>
              </div>
            ))}
          <small>没有合适的条目时可以保持独立。</small>
        </details>
      )}
      {matches
        .filter((c) => c.id !== link)
        .map((c) => (
          <button className="source" key={c.id} onClick={() => ctx.learn({ id: c.id, query: c.title })}>
            <small>语法索引 · {c.title} ↗</small>
            {c.senses?.[0]}
          </button>
        ))}
      {!!note.sources.length && <h3>原文出处 · {note.sources.length}</h3>}
      {note.sources.map((a) => (
        <div key={anchorKey(a)}>
          <button
            className="source"
            onClick={() => ctx.jump({ ...a, readingClip: !scheduled, cardId: link || undefined, teaching: layer })}
          >
            <small>{sourceName(a)} ↗</small>
            <Sentence source={a} />
          </button>
          {book(a.articleId).translations[a.raw[0].p] && <details>
            <summary>对照本段译文</summary>
            {book(a.articleId).translations[a.raw[0].p]}
          </details>}
        </div>
      ))}
      <div className="noteRemove">
        <button onClick={() => ask(!removing)}>{removing ? '取消' : '移出收藏'}</button>
        {removing && (
          <>
            <p>
              {scheduled
                ? '同时暂停原有复习，保留笔记和复习历史。'
                : '这会删除本条笔记及其出处，不影响原文和词典。'}
            </p>
            <button
              disabled={!ctx.ready}
              onClick={() => ctx.save({ type: 'discard', id: note.id, previous: note }, '已移出收藏')}
            >
              确认移出
            </button>
          </>
        )}
      </div>
    </section>
  )
}

export function Notebook({ ctx, initial, Sentence }) {
  const [category, choose] = useState(''),
    [pos, filter] = useState(''),
    [q, search] = useState(''),
    [id, select] = useState(initial)
  const [editor, open] = useState(null)
  const notes = ctx.notes
  const hits = searchNotes(notes, q, category, pos)
  const grouped = groupNotes(hits)
  const selected = hits.find((n) => n.id === id) ?? hits[0]
  const classes = [
    ...new Set(
      notes
        .filter((n) => n.category === '单词')
        .map((n) => n.pos)
        .filter(Boolean),
    ),
  ]
  function reset(c = '') {
    choose(c)
    filter('')
    search('')
    select(null)
  }
  async function save(fields) {
    const key = editor.id || 'manual:' + crypto.randomUUID()
    const action = editor.id
      ? { type: 'editNote', previous: editor, fields, id: key }
      : { type: 'collect', id: key, item: { ...fields, id: key, sources: [] }, manual: true }
    if (await ctx.save(action, '笔记已保存')) {
      reset()
      select(key.startsWith('clip:') ? 'converted:' + key : key)
      return true
    }
  }
  return (
    <div className="notebook">
      <div className="between">
        <h1>收藏笔记</h1>
        <button
          className="primary"
          disabled={!ctx.ready}
          onClick={() => open({ ...blank, category: category || '单词', pos })}
        >
          ＋ 新建笔记
        </button>
      </div>
      <div className="bookTabs" aria-label="笔记分类">
        {['', ...categories].map((c) => (
          <button key={c} aria-pressed={category === c} onClick={() => reset(c)}>
            {c || '全部'} <small>{c ? notes.filter((n) => n.category === c).length : notes.length}</small>
          </button>
        ))}
      </div>
      <div className="tools">
        <input
          type="search"
          value={q}
          aria-label="搜索笔记"
          placeholder="搜原词、读音、释义、笔记或出处"
          onChange={(e) => search(e.target.value)}
        />
        {category === '单词' && (
          <select aria-label="单词词性" value={pos} onChange={(e) => filter(e.target.value)}>
            <option value="">全部词性</option>
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      {selected ? (
        <div className="spread">
          <div className="list card" key={category + pos + q}>
            {grouped.map((group) => {
              const n = group.find((x) => x.id === selected.id) ?? group[0]
              return (
                <button
                  key={n.id}
                  className="row"
                  aria-pressed={selected.id === n.id}
                  onClick={() => {
                    select(n.id)
                    if (matchMedia('(max-width:830px)').matches)
                      requestAnimationFrame(() => document.querySelector('.notePage')?.scrollIntoView())
                  }}
                >
                  <small>
                    {buttonText(n)} {group.length > 1 ? ' · ' + group.length + ' 条笔记' : ''}　
                    {n.sources.length ? n.sources.length + ' 处出处' : '无原文出处'}
                  </small>
                  <b lang="ja">{n.title}</b>
                  <span>{n.meaning || n.text || n.reading}</span>
                </button>
              )
            })}
          </div>
          <div>
            {grouped
              .filter((g) => g.length > 1 && g.includes(selected))
              .map((g) => (
                <div key={g[0].id} className="bookTabs">
                  {g.map((n, i) => (
                    <button key={n.id} aria-pressed={n === selected} onClick={() => select(n.id)}>
                      {i + 1} · {(n.meaning || n.text || n.reading || n.title).slice(0, 22)}
                    </button>
                  ))}
                </div>
              ))}
            <Note key={selected.id} note={selected} {...{ ctx, Sentence }} edit={() => open(selected)} />
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>{q || pos ? '没有匹配的笔记' : '这里还没有笔记'}</h2>
          <p>可以在精读里划选词句，也可以直接在知识库收藏词条或手动新建。</p>
          <button onClick={() => ctx.move(0)}>去精读</button>{' '}
          <button onClick={() => ctx.move(1)}>查知识库</button>
        </div>
      )}
      {editor && (
        <Editor
          initial={editor.id ? fieldsOf(editor) : editor}
          heading={editor.id ? '编辑笔记' : '新建笔记'}
          close={() => open(null)}
          submit={save}
          scan={
            editor.id
              ? null
              : {
                  notes,
                  save: async (items) => {
                    if (
                      !(await ctx.save({ type: 'importNotes', items }, '已导入 ' + items.length + ' 条笔记'))
                    )
                      return false
                    reset()
                    select(items[0].id)
                    open(null)
                    return true
                  },
                }
          }
        />
      )}
    </div>
  )
}
