import { useEffect, useState } from 'react';
import type {
  CivicEvidence,
  CivicFieldView,
  CivicLedgerView,
  CivicOverview,
  CivicSettlementDetail,
  CivicStageId,
  CivicStageReport,
  CivicSummary,
  KinshipOverview
} from '../src/core/contracts.js';
import { api } from './api.js';

type CivicDossierProps = {
  civic: CivicOverview;
  kinship?: KinshipOverview;
  focusSettlementId: string | null;
  revision: number;
  onSelectSettlement: (id: string) => void;
  onClearFocus: () => void;
};

const STAGE_STEPS: Array<{ id: CivicStageId; label: string }> = [
  { id: 'S0', label: '游居采集' },
  { id: 'S1', label: '定居村社' },
  { id: 'S2', label: '剩余粮仓' },
  { id: 'S3', label: '依附劳役' },
  { id: 'S4', label: '早期公权雏形' }
];

function stageRank(stage: CivicStageId): number {
  return STAGE_STEPS.findIndex((step) => step.id === stage);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '发生了意料之外的错误';
}

function StageLadder({ report }: { report: CivicStageReport }) {
  const current = stageRank(report.stage);
  return (
    <ol className="stage-ladder" aria-label={`阶段阶梯，当前 ${report.stage} ${report.label}`}>
      {STAGE_STEPS.map((step, index) => {
        const state = index < current ? 'is-past' : index === current ? 'is-current' : 'is-future';
        return (
          <li
            key={step.id}
            className={`stage-step ${state}`}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className="stage-step-id">{step.id}</span>
            <span className="stage-step-name">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function EvidenceList({ evidence }: { evidence: CivicEvidence[] }) {
  return (
    <ul className="civic-evidence-list">
      {evidence.map((item) => (
        <li key={item.key} className={`civic-evidence ${item.met ? 'is-met' : 'is-open'}`}>
          <span className="civic-evidence-mark" aria-hidden="true">
            {item.met ? '✓' : '○'}
          </span>
          <div className="civic-evidence-body">
            <div className="civic-evidence-line">
              <span className="civic-evidence-label">{item.label}</span>
              <span className="civic-evidence-state">{item.met ? '已满足' : '尚缺'}</span>
            </div>
            <p>{item.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SummaryMetrics({ summary }: { summary: CivicSummary }) {
  const metrics = [
    { label: '家户', value: summary.households, note: `有田 ${summary.landholdingHouseholds} 户` },
    {
      label: '田块',
      value: summary.fields,
      note: `已播 ${summary.sownFields} · 成熟 ${summary.ripeFields}`
    },
    { label: '最高户仓', value: summary.maxGranary, note: `余粮户 ${summary.surplusHouseholds} 户` },
    { label: '家户仓合计', value: summary.totalGranary, note: `累计入仓 ${summary.harvestedGrain} 份` },
    { label: '在役债劳', value: summary.bondedPeople, note: `在役债据 ${summary.activeBonds} 笔` },
    {
      label: '借粮账',
      value: summary.openDebts,
      note: `已还 ${summary.repaidDebts} · 逾期 ${summary.defaultedDebts}`
    },
    {
      label: '裁断者',
      value: summary.authorities,
      note: `公仓 ${summary.publicGranary} 份`
    },
    {
      label: '账本行',
      value: summary.ledgerLines,
      note: `免役 ${summary.freedBonds} 人 · 旱败 ${summary.droughtFailures}`
    }
  ];
  return (
    <div className="civic-metrics">
      {metrics.map((metric) => (
        <div className="civic-metric" key={metric.label}>
          <span className="civic-metric-label">{metric.label}</span>
          <span className="civic-metric-value">{metric.value.toLocaleString('en-US')}</span>
          <span className="civic-metric-note">{metric.note}</span>
        </div>
      ))}
    </div>
  );
}

function LedgerList({ lines }: { lines: CivicLedgerView[] }) {
  if (lines.length === 0) {
    return <p className="empty-note">账本还是空的。第一笔借粮、收成或征收会先落在这里。</p>;
  }
  return (
    <ol className="civic-ledger-list">
      {lines.map((line) => (
        <li key={line.id} className={`civic-ledger-row reason-${line.reason}`}>
          <div className="civic-ledger-top">
            <span className="civic-ledger-time">{line.timeLabel}</span>
            <span className="civic-ledger-reason">{line.reasonLabel}</span>
            <span className="civic-ledger-amount">{line.amount.toLocaleString('en-US')} 份</span>
          </div>
          <div className="civic-ledger-flow">
            <span className="civic-ledger-party">{line.fromLabel}</span>
            <span className="civic-ledger-arrow" aria-hidden="true">
              →
            </span>
            <span className="civic-ledger-party">{line.toLabel}</span>
          </div>
          {line.note && <p className="civic-ledger-note">{line.note}</p>}
        </li>
      ))}
    </ol>
  );
}

function KinshipSection({
  kinship,
  focusSettlementId
}: {
  kinship: KinshipOverview | undefined;
  focusSettlementId: string | null;
}) {
  if (!kinship) return null;
  const groups = kinship.communities
    .filter((group) => !focusSettlementId || group.settlementId === focusSettlementId)
    .sort(
      (a, b) =>
        b.adults - a.adults ||
        b.generations - a.generations ||
        b.households - a.households ||
        a.id.localeCompare(b.id)
    );
  const shown = groups.slice(0, focusSettlementId ? 4 : 6);
  return (
    <section className="civic-section kinship-section" aria-label="母系亲缘组">
      <div className="civic-section-head">
        <h3>母系亲缘组</h3>
        <span className="civic-section-meta">
          观察层 · {groups.length} 组
        </span>
      </div>
      <div className="kin-overview">
        <div>
          <b>{kinship.maternalRoots.toLocaleString('en-US')}</b>
          <span>全谷现存母系根</span>
        </div>
        <div>
          <b>{kinship.coResidentParentChildLinks.toLocaleString('en-US')}</b>
          <span>全谷同聚落亲子链</span>
        </div>
      </div>
      <p className="kin-caveat">
        只按活的母系记录与同聚落共居回溯：这里称“亲缘组”。没有成员权、共同财产或议事会的记录，不把它叫作氏族公社，也不设阶段。
      </p>
      {shown.length === 0 ? (
        <p className="empty-note">
          {focusSettlementId
            ? '这个聚落还没有两户同根成人住得足够近。'
            : '还没有观测到两户同根成人相邻共居。'}
        </p>
      ) : (
        <>
          <ul className="kin-group-list">
            {shown.map((group) => (
              <li className="kin-group-card" key={group.id}>
                <div className="kin-group-top">
                  <div className="kin-group-title">
                    <strong>{group.displayName}</strong>
                    <span>
                      {focusSettlementId ? `母系 ${group.generations} 代` : `${group.settlementName} · 母系 ${group.generations} 代`}
                    </span>
                  </div>
                  <div className="kin-group-counts">
                    <span>
                      <b>{group.adults}</b> 成人
                    </span>
                    <span>
                      <b>{group.households}</b> 户
                    </span>
                    <span>
                      <b>{group.minors}</b> 同根未成年
                    </span>
                  </div>
                </div>
                <ul className="kin-group-evidence">
                  {group.evidence.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <div className="kin-group-feed">
                  {group.recentFeedings > 0 ? (
                    <>
                      近 72 时辰：{group.recentFeedings} 笔户仓供粮 · 惠及 {group.fedMinors} 名同根未成年人
                      {group.firstFedTick !== null ? ` · 最早 T+${group.firstFedTick}` : ''}
                    </>
                  ) : (
                    '近 72 时辰未见以户仓为同根未成年人供粮的记录'
                  )}
                </div>
              </li>
            ))}
          </ul>
          {groups.length > shown.length && (
            <p className="kin-more-note">另有 {groups.length - shown.length} 组未在首屏列出。</p>
          )}
        </>
      )}
    </section>
  );
}

export const FIELD_CARD_LIMIT = 6;

/**
 * Field cards read the same climate source as sowing and harvest; they never call
 * these numbers a forecast. Exported as a pure component so the displayed copy can
 * be checked directly against fieldClimate(climateAt(...)).
 */
export function FieldSection({ fields, total }: { fields: CivicFieldView[]; total: number }) {
  const shown = fields.slice(0, FIELD_CARD_LIMIT);
  return (
    <section className="civic-section civic-fields" aria-label="田块地力">
      <div className="civic-section-head">
        <h3>田块</h3>
        <span className="civic-section-meta">共 {total} 块 · 按农时排列</span>
      </div>
      <p className="civic-fields-note">
        地力与旱歉基线只看这块田所在的格子，和播种、收成、歉收用的是同一份气候。旱歉基线是每次收割遇到旱歉的几率，不是对将来收成的承诺；尚未有气候数据的世界按中性值显示。
      </p>
      {shown.length === 0 ? (
        <p className="empty-note">这个聚落还没有开垦的田块。</p>
      ) : (
        <ul className="civic-field-list">
          {shown.map((field) => (
            <li key={field.id} className={`civic-field-card is-${field.status}`}>
              <div className="civic-field-top">
                <span className="civic-field-id">{field.id}</span>
                <span className="civic-field-status">{field.statusLabel}</span>
              </div>
              <div className="civic-field-main">
                <span className="civic-field-household">{field.householdName} 家</span>
                <span className="civic-field-cell">格 {field.cell}</span>
              </div>
              <span className="civic-field-climate">
                地力 {field.cropSuitability.toFixed(2)} · 旱歉基线 {Math.round(field.droughtRisk * 100)}%
              </span>
            </li>
          ))}
        </ul>
      )}
      {total > shown.length && (
        <p className="civic-fields-more">另有 {total - shown.length} 块未在首屏列出。</p>
      )}
    </section>
  );
}

export function CivicDossier({
  civic,
  kinship,
  focusSettlementId,
  revision,
  onSelectSettlement,
  onClearFocus
}: CivicDossierProps) {
  const [detail, setDetail] = useState<CivicSettlementDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!focusSettlementId) {
      setDetail(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .civicDetail(focusSettlementId)
      .then((next) => {
        if (!cancelled) setDetail(next);
      })
      .catch((reason) => {
        if (!cancelled) setError(errorText(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [focusSettlementId, revision, retryNonce]);

  const focusedDetail = focusSettlementId && detail?.id === focusSettlementId ? detail : null;
  const report = focusSettlementId ? focusedDetail?.stage ?? null : civic.stage;
  const summary = focusSettlementId ? focusedDetail?.summary ?? null : civic.summary;
  const ledger = focusSettlementId ? focusedDetail?.recentLedger ?? [] : civic.recentLedger;
  const focusedName = focusSettlementId
    ? focusedDetail?.name ?? civic.settlements.find((item) => item.id === focusSettlementId)?.name ?? focusSettlementId
    : null;
  const rankedSettlements = [...civic.settlements].sort(
    (a, b) =>
      stageRank(b.stage.stage) - stageRank(a.stage.stage) ||
      b.population - a.population ||
      a.id.localeCompare(b.id)
  );

  return (
    <div className="dossier-scroll civic-scroll" aria-busy={loading}>
      <div className="civic-header">
        <div className="eyebrow">
          文明志 <span className="eyebrow-mark">CIVILIZATION</span>
        </div>
        <div className="civic-scope-row">
          <div className="civic-scope-main">
            <h2>{focusedName ?? '全河谷'}</h2>
            <span className="civic-scope-meta">
              {focusSettlementId ? `聚落 ${focusSettlementId}` : '按最靠前的聚落观其阶段 · 摘要为全谷合计'}
            </span>
          </div>
          {focusSettlementId && (
            <button
              type="button"
              className="civic-inline-button"
              onClick={onClearFocus}
              aria-label="返回全河谷文明志"
            >
              ← 全河谷
            </button>
          )}
        </div>
        <p className="civic-lede">阶段只由发生过的事推导。这里没有升级按钮，只有已经写在账上、地上的证据。</p>
      </div>

      {focusSettlementId && !focusedDetail ? (
        loading ? (
          <div className="civic-loading" role="status">
            <span className="civic-loading-line" />
            <span className="civic-loading-line short" />
            <span>正在翻看这册聚落账……</span>
          </div>
        ) : error ? (
          <div className="civic-fetch-error" role="alert">
            <p>没能读到 {focusSettlementId} 的文明志：{error}</p>
            <button type="button" className="civic-inline-button" onClick={() => setRetryNonce((n) => n + 1)}>
              再试一次
            </button>
          </div>
        ) : null
      ) : report && summary ? (
        <>
          <section className={`civic-stage-hero is-${report.stage}`} aria-label="当前阶段">
            <div className="civic-stage-heading">
              <span className="civic-stage-badge">{report.stage}</span>
              <div className="civic-stage-heading-text">
                <h3>{report.label}</h3>
                <p>{report.summary}</p>
              </div>
            </div>
            <StageLadder report={report} />
            {loading && <span className="civic-sync-note">账页正在刷新……</span>}
          </section>

          <section className="civic-section">
            <div className="civic-section-head">
              <h3>证据</h3>
              <span className="civic-section-meta">
                {report.evidence.filter((item) => item.met).length} / {report.evidence.length} 已满足
              </span>
            </div>
            <EvidenceList evidence={report.evidence} />
          </section>

          <section className="civic-section">
            <div className="civic-section-head">
              <h3>仓廪与人事</h3>
              <span className="civic-section-meta">只读摘要</span>
            </div>
            <SummaryMetrics summary={summary} />
          </section>

          <KinshipSection kinship={kinship} focusSettlementId={focusSettlementId} />

          {focusedDetail ? (
            <>
              {focusedDetail.authority && (
                <section className="civic-authority">
                  <span className="civic-authority-mark" aria-hidden="true">
                    ／
                  </span>
                  <div>
                    <strong>{focusedDetail.authority.mediatorName}</strong> 是同聚落的裁断者
                    <span> · {focusedDetail.authority.sinceLabel} 起</span>
                  </div>
                </section>
              )}

              <section className="civic-section">
                <div className="civic-section-head">
                  <h3>户册</h3>
                  <span className="civic-section-meta">粮仓前五户</span>
                </div>
                {focusedDetail.households.length === 0 ? (
                  <p className="empty-note">这个聚落还没有人家分户立灶。</p>
                ) : (
                  <ol className="civic-household-list">
                    {focusedDetail.households.slice(0, 5).map((household, index) => (
                      <li className="civic-household-row" key={household.id}>
                        <span className="civic-household-rank">{String(index + 1).padStart(2, '0')}</span>
                        <div className="civic-household-main">
                          <strong>{household.headName}</strong>
                          <span>
                            {household.id} · 户主 {household.headId}
                          </span>
                        </div>
                        <div className="civic-household-stats">
                          <b>{household.granary.toLocaleString('en-US')} 份</b>
                          <span>
                            {household.members} 人 · {household.fields} 田
                          </span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <FieldSection fields={focusedDetail.fields ?? []} total={focusedDetail.summary.fields} />

              <section className="civic-section">
                <div className="civic-section-head">
                  <h3>债据</h3>
                  <span className="civic-section-meta">
                    在册 {focusedDetail.debts.length} 笔
                  </span>
                </div>
                {focusedDetail.debts.length === 0 ? (
                  <p className="empty-note">还没有借粮。缺粮之家等不到人伸手时，才会有第一张债据。</p>
                ) : (
                  <ul className="civic-obligation-list">
                    {focusedDetail.debts.slice(0, 4).map((debt) => (
                      <li key={debt.id} className={`civic-obligation is-${debt.status}`}>
                        <div className="civic-obligation-top">
                          <span>{debt.id}</span>
                          <span className="civic-obligation-status">{debt.statusLabel}</span>
                        </div>
                        <p>
                          {debt.debtorName} 欠 {debt.creditorName} {debt.amount} 份
                          <span> · {debt.dueLabel} 到期</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {focusedDetail.bonds.length > 0 && (
                <section className="civic-section">
                  <div className="civic-section-head">
                    <h3>劳役簿</h3>
                    <span className="civic-section-meta">
                      在役 {focusedDetail.bonds.filter((bond) => bond.active).length} · 已抵满{' '}
                      {focusedDetail.bonds.filter((bond) => !bond.active).length}
                    </span>
                  </div>
                  <ul className="civic-obligation-list">
                    {focusedDetail.bonds.slice(0, 4).map((bond) => (
                      <li key={bond.id} className={`civic-obligation ${bond.active ? 'is-active' : 'is-closed'}`}>
                        <div className="civic-obligation-top">
                          <span>{bond.id}</span>
                          <span className="civic-obligation-status">{bond.active ? `尚欠 ${bond.remainingHours} 时` : '已抵满'}</span>
                        </div>
                        <p>
                          {bond.personName} 为 {bond.creditorName} 抵工 {bond.rewardedHours} 时
                          <span> · {bond.startedLabel} 起</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <section className="civic-section">
              <div className="civic-section-head">
                <h3>各聚落</h3>
                <span className="civic-section-meta">{rankedSettlements.length} 个观测点</span>
              </div>
              {rankedSettlements.length === 0 ? (
                <p className="empty-note">还没有固定下来的聚落。先让时间走几步，再来看谁留下了第一块田。</p>
              ) : (
                <ul className="civic-settlement-list">
                  {rankedSettlements.map((settlement) => (
                    <li key={settlement.id}>
                      <button
                        type="button"
                        className="civic-settlement-row"
                        onClick={() => onSelectSettlement(settlement.id)}
                        aria-label={`查看 ${settlement.id} ${settlement.name} 聚落的文明志`}
                      >
                        <span className="civic-settlement-dot" style={{ background: 'var(--sage)' }} aria-hidden="true" />
                        <span className="civic-settlement-main">
                          <strong>{settlement.name}</strong>
                          <span>
                            {settlement.id} · {settlement.population} 人 · {settlement.stage.label}
                          </span>
                        </span>
                        <span className={`civic-settlement-stage is-${settlement.stage.stage}`}>
                          {settlement.stage.stage}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="civic-section">
            <div className="civic-section-head">
              <h3>最近账本</h3>
              <span className="civic-section-meta">
                {ledger.length} 笔 · 新的在上
              </span>
            </div>
            <LedgerList lines={ledger} />
          </section>

          <p className="civic-footnote">
            S0–S4 是本轮 demo 的校准口径，不是史实分期或普遍发展规律。所有阈值与判定在
            <code>src/core/civ.ts</code> 中公开可查。
          </p>
        </>
      ) : null}
    </div>
  );
}
