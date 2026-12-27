import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { CityCanvas } from './CityCanvas'
import { prepareCity, type CityData } from './city-data'
import { demoLog } from './demo'
import type { FileStats } from './history'
import { BUILDING_LIMIT } from './layout'
import { EXPORT_COMMAND, MAX_FILE_BYTES, parseLog } from './log'
import { initialPlayback, STEP_MS, updatePlayback, type Speed } from './playback'

const format = new Intl.NumberFormat('ja-JP')
const pageSize = 25
const createDemo = () => prepareCity(demoLog(), '架空のサンプル')

export function App() {
  const [dataset, setDataset] = useState(() => ({ city: createDemo(), key: 0 }))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [guide, setGuide] = useState(false)
  const request = useRef(0)

  function useDemo() {
    request.current++
    setLoading(false)
    setError('')
    setDataset(previous => ({ city: createDemo(), key: previous.key + 1 }))
  }

  async function importLog(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    const id = ++request.current
    setError('')
    setLoading(false)
    if (file.size > MAX_FILE_BYTES) {
      setError('10 MiB を超えるファイルは読み込めません。対象期間を絞って再出力してください。')
      return
    }

    setLoading(true)
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      if (id !== request.current) return
      const bytes = await file.arrayBuffer()
      if (id !== request.current) return
      let utf8: string
      try {
        utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        throw new Error('UTF-8 として読み込めません。入力方法のコマンドでログを出力してください。')
      }
      const city = prepareCity(parseLog(utf8), file.name)
      setDataset(previous => ({ city, key: previous.key + 1 }))
    } catch (cause) {
      if (id === request.current) setError(cause instanceof Error ? cause.message : 'ファイルの読み込みに失敗しました。')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(EXPORT_COMMAND)
      setCopied('コピーしました')
    } catch {
      setCopied('コマンドを選択してコピーしてください')
    }
  }

  return (
    <>
      <header className="header">
        <div className="shell header-inner">
          <a className="wordmark" href="./"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Git Commit City</a>
          <div className="header-actions">
            <button aria-expanded={guide} aria-controls="import-guide" onClick={() => setGuide(value => !value)}>入力方法</button>
            <label className="upload">
              <span aria-hidden="true">↥</span> ログを読み込む
              <input type="file" aria-label="ログを読み込む" accept=".txt,.log,text/plain" onChange={importLog} />
            </label>
          </div>
        </div>
      </header>
      <main className="shell">
        <section className="intro">
          <h1>Git Commit City<span>.</span></h1>
          <p>コミットを重ねるたび、街が育つ。</p>
        </section>

        <section id="import-guide" className="guide card" hidden={!guide} aria-label="ログの入力方法">
          <p>可視化したいリポジトリで実行し、生成されたファイルを選択してください。通常の <code>git log --numstat</code> 形式も読み込めます。</p>
          <pre><code>{EXPORT_COMMAND}</code></pre>
          <button onClick={copyCommand}>コマンドをコピー</button>
          <span className="copy-status" role="status">{copied}</span>
          <p>上限 10 MiB。読み込んだログはブラウザのメモリ内で処理します。</p>
        </section>

        {loading && <p className="notice" role="status">ログを読み込み、集計しています…</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <Workspace key={dataset.key} city={dataset.city} loading={loading} useDemo={useDemo} />
      </main>
      <footer className="shell footer">Git ログはこのブラウザのメモリ内だけで処理します。</footer>
    </>
  )
}

function Workspace({ city, loading, useDemo }: { city: CityData; loading: boolean; useDemo: () => void }) {
  const { commits, cursor, layout } = city
  const length = commits.length
  const [playback, setPlayback] = useState(() => initialPlayback(length))
  const [selected, setSelected] = useState<string>()
  const [hovered, setHovered] = useState<string>()
  const [page, setPage] = useState(0)
  const [showFiles, setShowFiles] = useState(false)
  const [visualFrame, setVisualFrame] = useState(() => ({ index: length, duration: 0 }))
  const playbackRef = useRef(playback)
  const { playing, speed, index } = playback
  const commit = commits[index - 1]
  const counts = useMemo(() => {
    const snapshot = new Map<string, number>()
    for (const { path } of layout.buildings) {
      const count = cursor.files.get(path)?.commits
      if (count) snapshot.set(path, count)
    }
    return snapshot
  }, [cursor, layout, visualFrame.index])
  const chosen = cursor.files.get(hovered ?? '') ?? cursor.files.get(selected ?? '')

  function dispatch(action: Parameters<typeof updatePlayback>[2]) {
    const previous = playbackRef.current
    const next = updatePlayback(previous, length, action)
    if (next.index !== previous.index) {
      if (action.type === 'tick') cursor.advance(next.index)
      else cursor.seek(next.index)
      setVisualFrame({ index: next.index, duration: action.type === 'tick' ? 190 / next.speed : 0 })
      setHovered(undefined)
      if (action.type !== 'tick') setPage(0)
    }
    playbackRef.current = next
    setPlayback(next)
  }

  const dispatchRef = useRef(dispatch)
  useEffect(() => { dispatchRef.current = dispatch })
  useEffect(() => {
    if (loading) dispatchRef.current({ type: 'pause' })
  }, [loading])

  useEffect(() => {
    if (!playing || loading) return
    let frame = 0
    let nextAt = performance.now() + STEP_MS / speed
    const tick = (now: number) => {
      if (now >= nextAt) {
        const steps = 1 + Math.floor((now - nextAt) / (STEP_MS / speed))
        dispatchRef.current({ type: 'tick', steps })
        nextAt += steps * STEP_MS / speed
      }
      if (playbackRef.current.playing) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, loading])

  const pageCount = Math.ceil(cursor.files.size / pageSize)
  const currentPage = Math.min(page, Math.max(0, pageCount - 1))
  const rows: FileStats[] = []
  if (showFiles) {
    let offset = currentPage * pageSize
    for (const file of cursor.files.values()) {
      if (offset-- > 0) continue
      rows.push(file)
      if (rows.length === pageSize) break
    }
  }

  return (
    <>
      <section className="metrics" aria-label="集計">
        <Metric label="処理済みコミット" value={index} total={length} />
        <Metric label="登場ファイル" value={cursor.files.size} />
        <Metric label="表示棟数" value={counts.size} total={BUILDING_LIMIT} />
      </section>
      <div className="workspace">
        <section className="city-card card" aria-label="都市とタイムライン" aria-busy={loading}>
          <div className="card-heading">
            <div className="city-title"><span className="signal" aria-hidden="true" /><h2>都市マップ</h2></div>
            <div className="dataset">
              <span title={city.label}>{city.label}</span>
              <button onClick={useDemo}>デモに戻す</button>
            </div>
          </div>
          <div className="viewport">
            <CityCanvas layout={layout} counts={counts} selected={selected} hovered={hovered} duration={visualFrame.duration}
              onHover={setHovered} onSelect={setSelected} />
            {counts.size === 0 && (
              <div className="empty-city">
                {layout.buildings.length ? 'まだ建物はありません' : '変更のあるファイルがありません'}
              </div>
            )}
            <span className="canvas-caption">高さ = 変更コミット数（対数尺度）</span>
          </div>
          <div className="timeline">
            <div className="timeline-heading">
              <h2>タイムライン</h2>
              <output className="position">{format.format(index)} / {format.format(length)}</output>
            </div>
            <input className="scrubber" type="range" min={0} max={length} value={index} disabled={loading || !length}
              aria-label="コミット位置" onChange={event => dispatch({ type: 'seek', index: event.currentTarget.valueAsNumber })} />
            <div className="timeline-bottom">
              <div className="transport">
                <button onClick={() => dispatch({ type: 'seek', index: 0 })} disabled={loading || index === 0} aria-label="最初へ">|◀</button>
                <button className="play" onClick={() => dispatch({ type: 'toggle' })} disabled={loading || !length}>
                  {playing ? 'Ⅱ 一時停止' : index > 0 && index < length ? '▶ 再開' : '▶ 再生'}
                </button>
                <button onClick={() => dispatch({ type: 'seek', index: length })} disabled={loading || index === length} aria-label="最後へ">▶|</button>
                <select aria-label="再生速度" value={speed} disabled={loading}
                  onChange={event => dispatch({ type: 'speed', speed: Number(event.currentTarget.value) as Speed })}>
                  <option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option>
                </select>
              </div>
              <div className="stamp">
                {commit ? (
                  <><span>{commit.date ?? '日付不明'}{commit.authorDate && '（著者日時）'}</span> <code title={commit.hash}>{commit.hash.slice(0, 9)}</code></>
                ) : <span>履歴の開始前</span>}
              </div>
            </div>
            {city.approximate && <p className="hint">日時が欠けているため、ログの逆順で近似再生します。</p>}
            {city.usesAuthorDates && !city.approximate && <p className="hint">通常形式のコミットは著者日時で並べます。</p>}
          </div>
        </section>
        <aside className="sidebar">
          <section className="card detail" aria-label="ファイル詳細">
            <h2>ファイル詳細</h2>
            {chosen ? (
              <>
                <p className="path">{chosen.path}</p>
                <dl>
                  <div><dt>変更コミット</dt><dd>{format.format(chosen.commits)}</dd></div>
                  <div><dt>追加行</dt><dd className="added">+{format.format(chosen.additions)}</dd></div>
                  <div><dt>削除行</dt><dd className="removed">−{format.format(chosen.deletions)}</dd></div>
                  <div><dt>バイナリ変更</dt><dd>{format.format(chosen.binaryChanges)}</dd></div>
                </dl>
              </>
            ) : <p className="hint">{selected ? 'この時点ではまだ登場していません。' : '建物にカーソルを合わせるか、クリック・タップして詳細を表示します。'}</p>}
          </section>
          <section className="card legend" aria-label="街区の凡例">
            <h2>街区</h2>
            <p className="hint">全期間の変更回数で上位 {BUILDING_LIMIT} パスを配置します。集計にはすべてのパスを含みます。</p>
            {layout.districts.length > 0 && <ul>
              {layout.districts.map(district => <li key={district.id}>
                <i style={{ background: district.colors[0] }} aria-hidden="true" />
                <span title={district.id || 'ルート直下'}>{district.id ? district.id + '/' : 'root（直下）'}</span>
                <small>{format.format(district.paths)}</small>
              </li>)}
            </ul>}
          </section>
        </aside>
      </div>
      {city.warnings > 0 && <p className="notice">形式に問題のある入力が {format.format(city.warnings)} 件ありました。有効な部分を表示しています。</p>}
      {city.renames > 0 && <p className="notice">改名・コピーを含むパス表記 {format.format(city.renames)} 件を、ログにある文字列のまま扱っています。</p>}
      <details className="card files" onToggle={event => setShowFiles(event.currentTarget.open)}>
        <summary>ファイル一覧 <span>{format.format(cursor.files.size)} 件</span></summary>
        {rows.length ? <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="ファイル別集計">
            <table>
              <thead><tr><th>パス</th><th>コミット</th><th>追加</th><th>削除</th><th>バイナリ</th></tr></thead>
              <tbody>{rows.map(file => <tr key={file.path}>
                <th scope="row"><button className="path-button" aria-pressed={selected === file.path} onClick={() => setSelected(file.path)}>{file.path}</button></th>
                <td>{format.format(file.commits)}</td><td className="added">+{format.format(file.additions)}</td>
                <td className="removed">−{format.format(file.deletions)}</td><td>{format.format(file.binaryChanges)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {pageCount > 1 && <div className="pagination">
            <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>前へ</button>
            <span>{currentPage + 1} / {pageCount}</span>
            <button disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>次へ</button>
          </div>}
        </> : <p className="hint">この時点で登場したファイルはありません。</p>}
      </details>
    </>
  )
}

function Metric({ label, value, total }: { label: string; value: number; total?: number }) {
  return <div className="card metric"><span>{label}</span><div>
    <strong>{format.format(value)}</strong>{total !== undefined && <small> / {format.format(total)}</small>}
  </div></div>
}
