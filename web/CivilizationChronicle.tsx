import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ChronicleRef,
  ChronicleSummary,
  ChronicleVolumeFilter,
  CivicStageId,
  CivilizationChronicleEntry,
  WorldChronicle,
  WorldProgress as WorldProgressData
} from '../src/core/contracts.js';
import { TICKS_PER_YEAR, formatTick } from '../src/core/calendar.js';
import { api } from './api.js';

type ChronicleSub = 'summary' | 'history';

interface ChronicleQueryState {
  year: number | null;
  volume: ChronicleVolumeFilter;
  q: string;
  page: number;
}

const BASE_QUERY: ChronicleQueryState = { year: null, volume: 'all', q: '', page: 1 };
const STAGE_ORDER: CivicStageId[] = ['S0', 'S1', 'S2', 'S3', 'S4'];
const VOLUME_NAME: Record<CivilizationChronicleEntry['volume'], string> = {
  life: '生老',
  settlement: '聚落',
  field: '田事',
  exchange: '公廪与债役',
  craft: '百工与生计',
  daily: '日用',
  other: '其他记录'
};

type CivilizationChronicleProps = {
  revision: number;
  tick: number;
  onOpenRef: (ref: ChronicleRef) => void;
  canOpenRef?: (ref: ChronicleRef) => boolean;
};

function n(value: number): string {
  return value.toLocaleString('en-US');
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function yearForTick(tick: number): number {
  return Math.floor(Math.max(0, tick) / TICKS_PER_YEAR) + 1;
}

function isBaseResponse(data: WorldChronicle | null): boolean {
  return !!data
    && data.query.year === data.currentYear
    && data.query.volume === 'all'
    && data.query.q === ''
    && data.query.page === 1;
}

function isScrollableToTop(): void {
  // Deferred by a frame so the page can paint the newly loaded records first.
  window.requestAnimationFrame(() => {
    document.getElementById('chronicle-records-top')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}

function RefButtons({
  refs,
  onOpenRef,
  canOpenRef
}: {
  refs?: ChronicleRef[];
  onOpenRef: (ref: ChronicleRef) => void;
  canOpenRef: (ref: ChronicleRef) => boolean;
}) {
  if (!refs || refs.length === 0) return null;
  const seen = new Set<string>();
  return (
    <div className="chronicle-refs">
      {refs.map((ref, index) => {
        const key = `${ref.kind}:${ref.id}`;
        if (seen.has(key)) return null;
        seen.add(key);
        if (!canOpenRef(ref)) {
          return (
            <span key={`${key}:${index}`} className={`chronicle-ref is-${ref.kind} is-unavailable`} title="已离开当前人居账册">
              <span aria-hidden="true">{ref.kind === 'person' ? '人' : ref.kind === 'settlement' ? '聚' : ref.kind === 'household' ? '户' : '田'}</span>
              {ref.label}
            </span>
          );
        }
        return (
          <button
            key={`${key}:${index}`}
            type="button"
            className={`chronicle-ref is-${ref.kind}`}
            onClick={() => onOpenRef(ref)}
            title={`查看 ${ref.label}`}
          >
            <span aria-hidden="true">{ref.kind === 'person' ? '人' : ref.kind === 'settlement' ? '聚' : ref.kind === 'household' ? '户' : '田'}</span>
            {ref.label}
          </button>
        );
      })}
    </div>
  );
}

function GateList({ progress }: { progress: WorldProgressData }) {
  const next = progress.next;
  if (!next) return null;
  return (
    <ul className="chronicle-gate-list">
      {next.gates.map((gate) => (
        <li key={gate.key} className={`chronicle-gate ${gate.met ? 'is-met' : 'is-open'}`}>
          <span className="chronicle-gate-mark" aria-hidden="true">{gate.met ? '✓' : '○'}</span>
          <div>
            <div className="chronicle-gate-line">
              <strong>{gate.label}</strong>
              <span>{gate.met ? gate.timeLabel : '尚缺'}</span>
            </div>
            <p>{gate.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SummaryView({
  data,
  onJumpYear,
  onOpenRef,
  onPickVolume,
  canOpenRef
}: {
  data: WorldChronicle;
  onJumpYear: (year: number) => void;
  onOpenRef: (ref: ChronicleRef) => void;
  onPickVolume: (volume: ChronicleVolumeFilter) => void;
  canOpenRef: (ref: ChronicleRef) => boolean;
}) {
  const summary: ChronicleSummary = data.summary;
  const stats = summary.stats;
  const progress = data.progress;
  const maxPopulation = Math.max(1, ...progress.distribution.map((row) => row.population));
  const leaderRef: ChronicleRef | null = progress.leader
    ? { kind: 'settlement', id: progress.leader.id, label: progress.leader.name }
    : null;

  return (
    <div className="chronicle-summary">
      <section className="chronicle-opening">
        <span className="eyebrow">此刻的河谷 <span className="eyebrow-mark">THE VALLEY NOW</span></span>
        <h3>{summary.timeLabel}</h3>
        <p>这里先给一个看得懂的概况。每一件事的来处和具体时刻，在「全史」里按年放着。</p>
        <div className="chronicle-time-links">
          <button type="button" onClick={() => onJumpYear(data.currentYear)}>看今年的全部记录</button>
          <button type="button" onClick={() => onJumpYear(1)}>从第一年翻起</button>
        </div>
      </section>

      <div className="chronicle-stat-grid">
        <div className="chronicle-stat is-living">
          <span>此刻活着</span>
          <strong>{n(stats.population)}</strong>
          <small>成人 {n(stats.adults ?? 0)} · 孩子 {n(stats.children ?? 0)}</small>
        </div>
        <div className="chronicle-stat">
          <span>本年新生</span>
          <strong>{n(summary.birthsThisYear)}</strong>
          <small>第 {summary.currentYear} 年内出生的孩子</small>
        </div>
        <div className="chronicle-stat">
          <span>本年离世</span>
          <strong>{n(summary.deathsThisYear)}</strong>
          <small>第 {summary.currentYear} 年内离开的人</small>
        </div>
        <div className="chronicle-stat">
          <span>在账田块</span>
          <strong>{n(summary.fields)}</strong>
          <small>能在「耕地」图层里找到</small>
        </div>
        <div className="chronicle-stat">
          <span>活跃聚落</span>
          <strong>{n(summary.activeSettlements)}</strong>
          <small>此刻仍有人停留的聚落</small>
        </div>
      </div>

      <section className="chronicle-block">
        <div className="civic-section-head">
          <h3>文明大势</h3>
          <span className="civic-section-meta">只按此刻的证据</span>
        </div>
        {progress.leader ? (
          <div className={`chronicle-leader is-${progress.leader.stage.stage}`}>
            <div className="chronicle-leader-head">
              <span className="chronicle-stage-badge">{progress.leader.stage.stage}</span>
              <div>
                {leaderRef && canOpenRef(leaderRef) ? (
                  <button
                    type="button"
                    className="chronicle-entity-link"
                    onClick={() => onOpenRef(leaderRef)}
                  >
                    {progress.leader.name}
                  </button>
                ) : (
                  <strong className="chronicle-entity-link is-unavailable">{progress.leader.name}</strong>
                )}
                <p>{progress.leader.stage.label} · {n(progress.leader.population)} 人</p>
              </div>
            </div>
            <p className="chronicle-leader-text">{progress.leader.stage.summary}</p>
            {progress.leader.authority && (
              <p className="chronicle-leader-authority">
                裁断者 ·
                <button
                  type="button"
                  className="chronicle-entity-link"
                  onClick={() => onOpenRef({
                    kind: 'person',
                    id: progress.leader!.authority!.mediatorId,
                    label: progress.leader!.authority!.mediatorName
                  })}
                >
                  {progress.leader.authority.mediatorName}
                </button>
                <span>（{progress.leader.authority.sinceLabel} 起）</span>
              </p>
            )}
          </div>
        ) : <p className="empty-note">此刻还没有固定下来的聚落。</p>}

        <div className="chronicle-stage-list" aria-label="各阶段聚落分布">
          {progress.distribution.map((row) => {
            const width = row.population === 0 ? 0 : Math.max(2, (row.population / maxPopulation) * 100);
            return (
              <div key={row.stage} className="chronicle-stage-row">
                <span className={`progress-stage-code is-${row.stage}`}>{row.stage}</span>
                <span className="chronicle-stage-label">{row.label}</span>
                <span className="chronicle-stage-track" aria-hidden="true"><i style={{ width: `${width}%` }} /></span>
                <span className="chronicle-stage-count">{n(row.settlements)} 聚 · {n(row.population)} 人</span>
              </div>
            );
          })}
        </div>

        {progress.next ? (
          <div className="chronicle-next">
            <h4>下一道门槛 · {progress.next.to} {progress.next.label}</h4>
            <GateList progress={progress} />
          </div>
        ) : (
          <p className="empty-note">当前口径的最高阶已由领先聚落走完全部观测门槛。</p>
        )}
      </section>

      <section className="chronicle-block">
        <div className="civic-section-head">
          <h3>卷帙</h3>
          <span className="civic-section-meta">第 {data.currentYear} 年 · 合计 {n(summary.currentYearEntries)} 条</span>
        </div>
        <p className="chronicle-block-note">一本账里的事很多。点一个卷名，跳到全史里今年的这一类。</p>
        <div className="chronicle-volume-grid">
          {data.volumes.map((volume) => (
            <button
              key={volume.volume}
              type="button"
              className={`chronicle-volume-card is-${volume.volume}`}
              onClick={() => onPickVolume(volume.volume)}
            >
              <strong>{volume.label}</strong>
              <span>{n(volume.count)} 条</span>
            </button>
          ))}
        </div>
        <p className="chronicle-scope-note">卷数只数今年、且没有被搜索词筛掉的条目。全部年份共 {n(summary.totalEntries)} 条在账。</p>
      </section>

      <section className="chronicle-block">
        <div className="civic-section-head">
          <h3>已经留下的锚点</h3>
          <span className="civic-section-meta">点击时刻 · 跳到那一年</span>
        </div>
        {progress.milestones.length === 0 ? (
          <p className="empty-note">账本里还没有可以核对的第一次。</p>
        ) : (
          <ol className="chronicle-milestones">
            {progress.milestones.map((milestone) => {
              const milestoneRefs = milestone.refs ?? [];
              return (
              <li key={`${milestone.key}-${milestone.tick}`}>
                <div className="chronicle-milestone-top">
                  <strong>{milestone.label}</strong>
                  <button
                    type="button"
                    className="chronicle-time-button"
                    onClick={() => onJumpYear(yearForTick(milestone.tick))}
                    title={`到第 ${yearForTick(milestone.tick)} 年的全史查看`}
                  >
                    {milestone.timeLabel} →
                  </button>
                </div>
                <p>{milestone.detail}</p>
                <RefButtons refs={milestoneRefs.slice(0, 6)} onOpenRef={onOpenRef} canOpenRef={canOpenRef} />
                {milestoneRefs.length > 6 && (
                  <p className="chronicle-more-refs">另有 {n(milestoneRefs.length - 6)} 位在册者，点上方时刻到全史里看。</p>
                )}
              </li>
              );
            })}
          </ol>
        )}
      </section>

      <p className="civic-footnote">
        概况中的数字是此刻的截面；全史才按时刻列出发生过的事。它们只做只读投影，不改动这个河谷。
        一个人、一个聚落或一块田的名字，出现在哪里都可以点回去。
      </p>
    </div>
  );
}

function EntryCard({
  entry,
  onOpenRef,
  canOpenRef
}: {
  entry: CivilizationChronicleEntry;
  onOpenRef: (ref: ChronicleRef) => void;
  canOpenRef: (ref: ChronicleRef) => boolean;
}) {
  return (
    <article className={`chronicle-entry is-${entry.volume}`} data-entry-id={entry.id}>
      <header className="chronicle-entry-head">
        <span className="chronicle-entry-volume">{VOLUME_NAME[entry.volume] ?? '其他记录'}</span>
        <span className="chronicle-entry-time">{entry.timeLabel}</span>
        <span className={`chronicle-entry-certainty is-${entry.certainty}`}>
          {entry.certainty === 'recorded' ? '录' : '推'}
        </span>
      </header>
      <h4>{entry.title}</h4>
      <p>{entry.text}</p>
      <footer className="chronicle-entry-foot">
        <span>来源 · {entry.sourceLabel}</span>
        <RefButtons refs={entry.refs} onOpenRef={onOpenRef} canOpenRef={canOpenRef} />
      </footer>
    </article>
  );
}

export function CivilizationChronicle({ revision, tick, onOpenRef, canOpenRef = () => true }: CivilizationChronicleProps) {
  const [sub, setSub] = useState<ChronicleSub>('summary');
  const [query, setQuery] = useState<ChronicleQueryState>(BASE_QUERY);
  const [draft, setDraft] = useState('');
  const [data, setData] = useState<WorldChronicle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState('1');

  const seqRef = useRef(0);
  const subRef = useRef<ChronicleSub>('summary');
  const queryRef = useRef<ChronicleQueryState>(BASE_QUERY);
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  subRef.current = sub;
  queryRef.current = query;

  const load = useCallback(async (nextQuery: ChronicleQueryState, scrollToTop?: boolean) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getChronicle({
        ...(nextQuery.year !== null ? { year: nextQuery.year } : {}),
        ...(nextQuery.volume !== 'all' ? { volume: nextQuery.volume } : {}),
        ...(nextQuery.q ? { q: nextQuery.q } : {}),
        ...(nextQuery.page > 1 ? { page: nextQuery.page } : {})
      });
      if (seq !== seqRef.current) return;
      setData(res);
      // The server clamps invalid years/pages. Keep our next request aligned with
      // the canonical page it answered so the controls and URL agree.
      const canonical: ChronicleQueryState = {
        year: nextQuery.year === null ? null : res.query.year,
        volume: res.query.volume,
        q: res.query.q,
        page: res.query.page
      };
      setQuery(canonical);
      setPageDraft(String(res.query.page));
      if (scrollToTop) isScrollableToTop();
    } catch (caught) {
      if (seq === seqRef.current) setError(errorText(caught));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  // A ticking world only refreshes the open view's own read model. Changing
  // filter controls does not hit the network until the user commits them.
  useEffect(() => {
    const next = subRef.current === 'summary' ? BASE_QUERY : queryRef.current;
    void load(next);
  }, [revision, load]);

  const changeSub = (nextSub: ChronicleSub) => {
    if (nextSub === sub) return;
    setSub(nextSub);
    if (nextSub === 'summary') {
      const base = BASE_QUERY;
      setQuery(base);
      setDraft('');
      const freshBase = data
        && data.revision === revision
        && isBaseResponse(data);
      if (!freshBase) void load(base);
    } else if (!data || data.revision !== revision) {
      void load(queryRef.current);
    }
  };

  const commitQuery = (patch: Partial<ChronicleQueryState>, scrollToTop = true) => {
    const next: ChronicleQueryState = { ...queryRef.current, ...patch };
    setQuery(next);
    void load(next, scrollToTop);
  };

  const goHistory = (next: Partial<ChronicleQueryState>) => {
    const target: ChronicleQueryState = { ...BASE_QUERY, ...next };
    setSub('history');
    setQuery(target);
    setDraft(target.q);
    void load(target, true);
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = draft.trim();
    setDraft(q);
    commitQuery({ q, page: 1 }, true);
  };

  const submitPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || totalPages <= 0) return;
    const parsed = Number(pageDraft.trim());
    if (!Number.isFinite(parsed)) {
      setPageDraft(String(page));
      return;
    }
    const target = Math.min(totalPages, Math.max(1, Math.trunc(parsed)));
    setPageDraft(String(target));
    if (target !== page) commitQuery({ page: target });
  };

  const clearSearch = () => {
    setDraft('');
    commitQuery({ q: '', page: 1 }, true);
  };

  const onJumpYear = (year: number) => {
    setSub('history');
    setDraft('');
    const next: ChronicleQueryState = { ...BASE_QUERY, year };
    setQuery(next);
    void load(next, true);
  };

  const onPickVolume = (volume: ChronicleVolumeFilter) => {
    setSub('history');
    setDraft('');
    const next: ChronicleQueryState = { ...BASE_QUERY, year: data?.currentYear ?? null, volume };
    setQuery(next);
    void load(next, true);
  };

  const fromFirstYear = () => {
    setSub('history');
    setDraft('');
    const next: ChronicleQueryState = { ...BASE_QUERY, year: 1 };
    setQuery(next);
    void load(next, true);
  };

  const summaryReady = data && isBaseResponse(data);
  const shownYear = data?.query.year ?? data?.currentYear ?? 1;
  const shownVolume = data?.query.volume ?? 'all';
  const effectiveVolumeCounts = data?.volumes ?? [];
  const allVolumeCount = effectiveVolumeCounts.reduce((sum, row) => sum + row.count, 0);
  const page = data?.query.page ?? 1;
  const totalPages = data?.totalPages ?? 0;
  const shownYearTotal = data?.years.find((row) => row.year === shownYear)?.total ?? 0;

  return (
    <div className="dossier-scroll chronicle-scroll" aria-busy={loading}>
      <div className="civic-header chronicle-header">
        <div className="eyebrow">
          文明史 <span className="eyebrow-mark">THE VALLEY CHRONICLE</span>
        </div>
        <h2>河谷的来处</h2>
        <p className="civic-lede">
          先把这条河谷走过的路看个大概，再按年份翻账。这里没有评分，也不替谁下结论；每一件写出来的事，都能回到留下它的人或地方。
        </p>
        <p className="chronicle-header-time">卷面时间 · {data?.summary.timeLabel ?? formatTick(tick)}</p>
        <div className="chronicle-subtabs" role="tablist" aria-label="文明史视图">
          <button
            type="button"
            role="tab"
            aria-selected={sub === 'summary'}
            className={`chronicle-subtab ${sub === 'summary' ? 'is-active' : ''}`}
            onClick={() => changeSub('summary')}
          >
            概要 <span>先看此刻</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sub === 'history'}
            className={`chronicle-subtab ${sub === 'history' ? 'is-active' : ''}`}
            onClick={() => changeSub('history')}
          >
            全史 <span>逐条翻账</span>
          </button>
        </div>
      </div>

      {loading && (
        <div className="chronicle-loading" role="status" aria-live="polite">
          {data ? '正在翻到新的一页……' : '正在翻开卷宗……'}
        </div>
      )}
      {error && (
        <div className="chronicle-error" role="alert">
          <span>这一页暂时没有翻开：{error}</span>
          <button type="button" onClick={() => void load(queryRef.current)} disabled={loading}>重试</button>
        </div>
      )}

      {sub === 'summary' ? (
        summaryReady ? (
          <SummaryView
            data={data}
            onJumpYear={onJumpYear}
            onOpenRef={onOpenRef}
            canOpenRef={canOpenRef}
            onPickVolume={onPickVolume}
          />
        ) : !error ? (
          <p className="chronicle-empty">正在整理此刻的河谷……</p>
        ) : null
      ) : (
        <>
          <section className="chronicle-filters" aria-label="筛选全史">
            <div className="chronicle-filter-row">
              <label htmlFor="chronicle-year">年份</label>
              <select
                id="chronicle-year"
                value={shownYear}
                onChange={(event) => commitQuery({ year: Number(event.target.value), page: 1 })}
              >
                {(data?.years ?? []).map((year) => (
                  <option key={year.year} value={year.year}>{year.label} · {n(year.total)} 条</option>
                ))}
              </select>
              <span className="chronicle-year-total">该年共 {n(shownYearTotal)} 条</span>
            </div>
            <div className="chronicle-volume-chips" role="group" aria-label="按卷筛选">
              <button
                type="button"
                aria-pressed={shownVolume === 'all'}
                className={`chronicle-chip ${shownVolume === 'all' ? 'is-active' : ''}`}
                onClick={() => commitQuery({ volume: 'all', page: 1 })}
              >
                全部 <b>{n(allVolumeCount)}</b>
              </button>
              {effectiveVolumeCounts.map((volume) => (
                <button
                  key={volume.volume}
                  type="button"
                  aria-pressed={shownVolume === volume.volume}
                  className={`chronicle-chip is-${volume.volume} ${shownVolume === volume.volume ? 'is-active' : ''}`}
                  onClick={() => commitQuery({ volume: volume.volume, page: 1 })}
                >
                  {volume.label} <b>{n(volume.count)}</b>
                </button>
              ))}
            </div>
            <form className="chronicle-search" onSubmit={submitSearch} role="search">
              <input
                type="search"
                aria-label="在全史中搜索"
                placeholder="搜一个名字、聚落或发生过的事"
                value={draft}
                maxLength={80}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button type="submit" disabled={loading}>搜索</button>
              {(draft.length > 0 || (data?.query.q ?? '').length > 0) && (
                <button type="button" className="chronicle-clear" onClick={clearSearch} disabled={loading}>清除</button>
              )}
            </form>
            <button type="button" className="chronicle-first-year" onClick={fromFirstYear}>翻到第 1 年</button>
          </section>

          <div id="chronicle-records-top" className="chronicle-records-top" />
          {data && (
            <div className="chronicle-result-meta" role="status">
              {data.query.q ? `搜索“${data.query.q}” · ` : ''}
              第 {data.query.year} 年 · 共 {n(data.total)} 条
              {data.totalPages > 0 ? ` · 第 ${data.query.page} / ${data.totalPages} 页` : ''}
            </div>
          )}
          {data && data.entries.length === 0 ? (
            <div className="chronicle-empty">
              <p>这一年、这个卷目下没有留下能对上的记录。</p>
              <p className="chronicle-empty-hint">可以换一个卷、换一年，或者清掉搜索词再看看。</p>
            </div>
          ) : (
            <div className="chronicle-entry-list">
              {(data?.entries ?? []).map((entry) => (
        <EntryCard key={entry.id} entry={entry} onOpenRef={onOpenRef} canOpenRef={canOpenRef} />
              ))}
            </div>
          )}
          {data && data.totalPages > 0 && (
            <nav className="chronicle-pagination" aria-label="全史分页">
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => commitQuery({ page: 1 })}
              >
                « 首页
              </button>
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => commitQuery({ page: page - 1 })}
              >
                ← 上一页
              </button>
              <span>第 {page} / {totalPages} 页</span>
              <button
                type="button"
                disabled={loading || page >= totalPages}
                onClick={() => commitQuery({ page: page + 1 })}
              >
                下一页 →
              </button>
              <button
                type="button"
                disabled={loading || page >= totalPages}
                onClick={() => commitQuery({ page: totalPages })}
              >
                末页 »
              </button>
              <form className="chronicle-page-jump" onSubmit={submitPage}>
                <label htmlFor="chronicle-page-input">跳至</label>
                <input
                  id="chronicle-page-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={totalPages}
                  step={1}
                  aria-label="跳转到页码"
                  value={pageDraft}
                  disabled={loading}
                  onChange={(event) => setPageDraft(event.target.value)}
                />
                <span>页</span>
                <button type="submit" disabled={loading}>前往</button>
              </form>
            </nav>
          )}
          <p className="civic-footnote chronicle-footnote">
            每条记录都从原账或原史册翻出。「录」是原账里写下的时刻与事实；「推」是由原始记录换算出日期、身份或关系的条目。
            这里按自然年分页，不按页面的滑动窗口截断。
          </p>
        </>
      )}
    </div>
  );
}
