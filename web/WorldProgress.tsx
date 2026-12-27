import type {
  CivicSettlementReport,
  CivicStageId,
  CivicSummary,
  WorldProgress as WorldProgressData,
  WorldRef
} from '../src/core/contracts.js';
import { formatTick } from '../src/core/calendar.js';

type WorldProgressProps = {
  progress: WorldProgressData;
  summary: CivicSummary;
  stats: { population: number; settled: number };
  settlements: CivicSettlementReport[];
  onOpenSettlement: (id: string) => void;
  onSelectRef: (ref: WorldRef) => void;
};

const STAGE_ORDER: CivicStageId[] = ['S0', 'S1', 'S2', 'S3', 'S4'];

function n(value: number): string {
  return value.toLocaleString('en-US');
}

function StageBars({ progress }: { progress: WorldProgressData }) {
  const maxPopulation = Math.max(1, ...progress.distribution.map((row) => row.population));
  return (
    <div className="progress-stage-bars" aria-label="此刻各阶段聚落分布">
      {progress.distribution.map((row) => {
        const width = row.population === 0 ? 0 : Math.max(2, (row.population / maxPopulation) * 100);
        return (
          <div className="progress-stage-row" key={row.stage}>
            <span className={`progress-stage-code is-${row.stage}`}>{row.stage}</span>
            <span className="progress-stage-name">{row.label}</span>
            <span className="progress-stage-bar" aria-hidden="true">
              <i style={{ width: `${width}%` }} />
            </span>
            <span className="progress-stage-count">
              {n(row.settlements)} 聚落 · {n(row.population)} 人
            </span>
          </div>
        );
      })}
    </div>
  );
}

function NextGates({ progress }: { progress: WorldProgressData }) {
  const leader = progress.leader;
  if (!leader) {
    return <p className="empty-note">还没有聚落留下判定记录。先让时间走几步，再看第一道门槛。</p>;
  }
  if (!progress.next) {
    return (
      <div className="progress-top-message">
        <span className="progress-stage-code is-S4">S4</span>
        <div>
          <strong>已到当前口径的最高阶</strong>
          <p>{leader.name} 此刻的记录满足了 S4 的全部证据。这里没有 S5，也不把上述阶段当成必然的编年史。</p>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="progress-next-heading">
        <span className={`progress-stage-code is-${leader.stage.stage}`}>{leader.stage.stage}</span>
        <span className="progress-next-arrow" aria-hidden="true">→</span>
        <span className={`progress-stage-code is-${progress.next.to}`}>{progress.next.to}</span>
        <strong>{progress.next.label}</strong>
      </div>
      <p className="progress-scope-note">
        只列 {leader.name} 此刻仍缺的条件，不是完成度。别的聚落可能走在前面。
      </p>
      <ul className="progress-gate-list">
        {progress.next.gates.map((gate) => (
          <li key={gate.key} className={`progress-gate ${gate.met ? 'is-met' : 'is-open'}`}>
            <span className="progress-gate-mark" aria-hidden="true">{gate.met ? '✓' : '○'}</span>
            <div>
              <div className="progress-gate-line">
                <strong>{gate.label}</strong>
                <span>{gate.met ? gate.timeLabel : '尚缺'}</span>
              </div>
              <p>{gate.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="progress-scope-note">
        {progress.next.missing > 0
          ? `还缺 ${progress.next.missing} 条硬条件。它们都是观测式：条件变了，判定也会跟着变。`
          : '这些条件在账面上已经齐了，刷新后阶段会按证据重新判定。'}
      </p>
    </>
  );
}

function Milestones({
  progress,
  onSelectRef
}: {
  progress: WorldProgressData;
  onSelectRef: (ref: WorldRef) => void;
}) {
  if (progress.milestones.length === 0) {
    return <p className="empty-note">账本里还没有留下可核对的第一次。</p>;
  }
  return (
    <ol className="progress-timeline">
      {progress.milestones.map((milestone) => (
        <li key={`${milestone.key}-${milestone.tick}`}>
          <span className="progress-timeline-mark" aria-hidden="true" />
          <div>
            <div className="progress-timeline-top">
              <strong>{milestone.label}</strong>
              <span>{milestone.timeLabel}</span>
            </div>
            <p>{milestone.detail}</p>
            {milestone.refs && milestone.refs.length > 0 && (
              <div className="progress-milestone-refs">
                {milestone.refs.map((ref, index) => (
                  <button
                    key={`${ref.kind}:${ref.id}:${index}`}
                    type="button"
                    className="progress-ref-button"
                    onClick={() => onSelectRef(ref)}
                  >
                    {ref.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function RecentRecord({ progress }: { progress: WorldProgressData }) {
  const recent = progress.recent;
  if (recent.elapsedTicks === 0) {
    return <p className="empty-note">还没有走过一日，账本上没有最近流水。</p>;
  }
  const rows = [
    { label: '收成入仓', value: `${n(recent.harvests)} 笔 · ${n(recent.harvestedGrain)} 份` },
    { label: '播种', value: `${n(recent.sownCount)} 次 · ${n(recent.sownGrain)} 份` },
    { label: '借出粮食', value: `${n(recent.loans)} 笔 · ${n(recent.loanedGrain)} 份` },
    { label: '偿还借粮', value: `${n(recent.repayments)} 笔 · ${n(recent.repaidGrain)} 份` },
    { label: '公仓征收', value: `${n(recent.titheCount)} 笔 · ${n(recent.tithedGrain)} 份` },
    { label: '债劳折粮', value: `${n(recent.rewardHours)} 工时` },
    { label: '逾期欠粮', value: `${n(recent.defaults)} 笔` }
  ];
  return (
    <div className="progress-recent-grid">
      {rows.map((row) => (
        <div className="progress-recent-item" key={row.label}>
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

export function WorldProgress({ progress, summary, stats, settlements, onOpenSettlement, onSelectRef }: WorldProgressProps) {
  const leader = progress.leader;
  const recentLabel = progress.recent.elapsedTicks < progress.recent.windowTicks
    ? `开局以来 · ${progress.recent.elapsedTicks} 小时`
    : `最近 7 日 · ${progress.recent.windowTicks} 小时`;
  const inRegisteredSettlements = progress.distribution.reduce((sum, row) => sum + row.population, 0);
  const outsideRegisteredSettlements = Math.max(0, stats.settled - inRegisteredSettlements);
  const withoutSettlementRecord = Math.max(0, stats.population - stats.settled);

  return (
    <div className="dossier-scroll progress-scroll">
      <div className="civic-header">
        <div className="eyebrow">
          世界进度 <span className="eyebrow-mark">WORLD PROGRESS</span>
        </div>
        <div className="progress-title-row">
          <h2>河谷走到了哪一步</h2>
          <span className="progress-tick">{formatTick(progress.tick)}</span>
        </div>
        <p className="civic-lede">只看此刻留下的证据。这里没有进度百分比，也没有“还需要几天”的预计；阶段会随聚落变化。</p>
      </div>

      {leader ? (
        <section className={`civic-stage-hero progress-leader is-${leader.stage.stage}`} aria-label="此刻最靠前的聚落">
          <div className="progress-leader-label">此刻最靠前 · 不是全谷统一阶段</div>
          <div className="civic-stage-heading">
            <span className="civic-stage-badge">{leader.stage.stage}</span>
            <div className="civic-stage-heading-text">
              <h3>{leader.name}</h3>
              <p>{leader.stage.label} · {leader.population} 人</p>
            </div>
          </div>
          <p className="progress-leader-summary">{leader.stage.summary}</p>
          <button type="button" className="civic-inline-button" onClick={() => onOpenSettlement(leader.id)}>
            打开它的文明志 →
          </button>
          <button
            type="button"
            className="civic-inline-button progress-map-button"
            onClick={() => onSelectRef({ kind: 'settlement', id: leader.id, label: leader.name })}
          >
            在地图上找到它 →
          </button>
        </section>
      ) : (
        <p className="empty-note">此刻还没有固定下来的聚落。河谷里只有人，世界进度还等他们自己留下第一笔记录。</p>
      )}

      <section className="civic-section progress-settlement-section" aria-label="各聚落与裁断者">
        <div className="civic-section-head">
          <h3>各聚落与裁断者</h3>
          <span className="civic-section-meta">{n(settlements.length)} 个聚落</span>
        </div>
        <p className="progress-scope-note">按在册聚落逐个列出。点聚落名字定位到地图；点裁断者名字翻看这个人的档案。</p>
        {settlements.length === 0 ? (
          <p className="empty-note">还没有聚落留下在册记录。</p>
        ) : (
          <ul className="progress-settlement-list">
            {settlements.map((settlement) => (
              <li key={settlement.id} className="progress-settlement-row">
                <div className="progress-settlement-top">
                  <button
                    type="button"
                    className="progress-entity-button progress-settlement-name"
                    onClick={() => onSelectRef({
                      kind: 'settlement',
                      id: settlement.id,
                      label: settlement.name
                    })}
                    title={`在地图上定位 ${settlement.name}`}
                  >
                    {settlement.name}
                  </button>
                  <span className={`progress-stage-code is-${settlement.stage.stage}`}>{settlement.stage.stage}</span>
                  <span className="progress-settlement-pop">{n(settlement.population)} 人</span>
                  <button
                    type="button"
                    className="progress-civic-link"
                    onClick={() => onOpenSettlement(settlement.id)}
                    title={`打开 ${settlement.name} 的文明志`}
                  >
                    志 →
                  </button>
                </div>
                <div className="progress-settlement-official">
                  <span>裁断者</span>
                  {settlement.authority ? (
                    <>
                      <button
                        type="button"
                        className="progress-entity-button progress-official-name"
                        onClick={() => onSelectRef({
                          kind: 'person',
                          id: settlement.authority!.mediatorId,
                          label: settlement.authority!.mediatorName
                        })}
                        title={`查看裁断者 ${settlement.authority.mediatorName}`}
                      >
                        {settlement.authority.mediatorName}
                      </button>
                      <small>· {settlement.authority.sinceLabel} 起</small>
                    </>
                  ) : <em>此刻没有在册裁断者</em>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="progress-scope-note">裁断者以这个聚落此刻的记录为准。没有名字的人，这里不补写。</p>
      </section>

      <section className="civic-section">
        <div className="civic-section-head">
          <h3>此刻分布</h3>
          <span className="civic-section-meta">按每个聚落自己的判定</span>
        </div>
        <p className="progress-scope-note">这不是一条所有人都必须依次走过的阶梯；同一个河谷里，可以有人还在游居，也有人已有余粮。</p>
        <StageBars progress={progress} />
      </section>

      <section className="civic-section">
        <div className="civic-section-head">
          <h3>下一道门槛</h3>
          <span className="civic-section-meta">只读证据</span>
        </div>
        <NextGates progress={progress} />
      </section>

      <section className="civic-section">
        <div className="civic-section-head">
          <h3>全谷此刻</h3>
          <span className="civic-section-meta">截面数字 · 不是完成度</span>
        </div>
        <div className="progress-metrics">
          <div className="progress-metric">
            <span>有定居记录</span>
            <strong>{n(stats.settled)}<small> / {n(stats.population)} 人</small></strong>
            <p>
              {n(inRegisteredSettlements)} 人在册聚落
              {outsideRegisteredSettlements > 0 ? ` · ${n(outsideRegisteredSettlements)} 人不在任何在册聚落` : ''}
              {withoutSettlementRecord > 0 ? ` · ${n(withoutSettlementRecord)} 人尚未留下定居记录` : ''}
            </p>
          </div>
          <div className="progress-metric">
            <span>有田家户</span>
            <strong>{n(summary.landholdingHouseholds)}<small> / {n(summary.households)} 户</small></strong>
            <p>共 {n(summary.fields)} 块田在账</p>
          </div>
          <div className="progress-metric">
            <span>户仓有余粮</span>
            <strong>{n(summary.surplusHouseholds)}<small> 户</small></strong>
            <p>最高户仓 {n(summary.maxGranary)} 份</p>
          </div>
          <div className="progress-metric">
            <span>裁断者</span>
            <strong>{n(summary.authorities)}<small> 位</small></strong>
            <p>公仓现存 {n(summary.publicGranary)} 份</p>
          </div>
        </div>
      </section>

      <section className="civic-section">
        <div className="civic-section-head">
          <h3>有记录以来</h3>
          <span className="civic-section-meta">{progress.milestones.length} 个可核对锚点</span>
        </div>
        <p className="progress-scope-note">只列账上最早的几笔；不是完整编年史，也不证明这些事恰好只在那时发生。</p>
        <Milestones progress={progress} onSelectRef={onSelectRef} />
      </section>

      <section className="civic-section">
        <div className="civic-section-head">
          <h3>最近流水</h3>
          <span className="civic-section-meta">{recentLabel}</span>
        </div>
        <RecentRecord progress={progress} />
      </section>

      <p className="civic-footnote">
        “世界进度”只是把此刻已经记录的阶段证据、账本流水和历史锚点翻给你看。它不会改变世界，也不会替你给河谷打分。
      </p>
    </div>
  );
}
