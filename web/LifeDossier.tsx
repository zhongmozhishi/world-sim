import type { LifeChronicleEntry, LifeLineageNode, PersonLifeView } from '../src/core/contracts.js';
import { formatTick } from '../src/core/calendar.js';
import { LineageTree } from './LineageTree.js';

const SOURCE_LABELS: Record<LifeChronicleEntry['source'], string> = {
  history: '亲历记录',
  household: '家户册',
  field: '田册',
  debt: '粮账',
  bond: '劳役册',
  outfit: '蓑衣',
  event: '河谷大事',
  affliction: '伤痛录',
  partner: '伴侣簿'
};

const GENERATION_LABELS: Record<string, string> = {
  '-2': '祖辈',
  '-1': '父辈',
  '0': '同辈',
  '1': '子女辈',
  '2': '孙辈'
};

const GENERATION_ORDER = [-2, -1, 0, 1, 2];

function LineageCard({
  node,
  onSelectPerson
}: {
  node: LifeLineageNode;
  onSelectPerson: (id: string) => void;
}) {
  const label = `${node.name} · ${node.relation} · 约 ${Math.round(node.ageYears)} 岁${node.alive ? '' : '（已故）'}`;
  const displayName = node.name.split('（', 1)[0];
  return (
    <button
      type="button"
      className={`life-kin-node ${node.focus ? 'is-focus' : ''} ${node.alive ? '' : 'is-dead'}`}
      data-life-person={node.id}
      disabled={node.focus}
      onClick={() => onSelectPerson(node.id)}
      title={
        node.deathCause
          ? `${node.name} · ${node.relation} · 已故：${node.deathCause}`
          : label
      }
    >
      <span className={`life-kin-mark is-${node.sex}`} aria-hidden="true">
        {displayName.slice(-1)}
      </span>
      <span className="life-kin-copy">
        <strong>{displayName}</strong>
        <span>
          {node.relation} · 约 {Math.round(node.ageYears)} 岁{node.alive ? '' : ' · 已故'}
        </span>
      </span>
    </button>
  );
}

export function LifeDossier({
  life,
  onSelectPerson
}: {
  life: PersonLifeView;
  onSelectPerson: (id: string) => void;
}) {
  const household = life.belongings.household;
  const parentEdges = life.lineage.edges.filter((e) => e.kind === 'parent').length;
  const partnerEdges = life.lineage.edges.filter((e) => e.kind === 'partner').length;
  return (
    <div className="life-pane" aria-label="人物生活史">
      <p className="life-note">
        这里只把已经记在各个册子上的人、事、账重新编排。没有记录的地方就留白，不替谁编经历。
      </p>

      <section className="life-section" aria-label="编年史">
        <div className="life-section-head">
          <h3>一生所历</h3>
          <span>{life.chronicle.length} 条记录</span>
        </div>
        {life.chronicle.length === 0 ? (
          <p className="empty-note">这个人的时间还没有留下痕迹。</p>
        ) : (
          <ol className="life-chronicle">
            {life.chronicle.map((entry) => (
              <li className={`life-entry source-${entry.source}`} key={entry.id}>
                <span className="life-entry-dot" aria-hidden="true" />
                <div className="life-entry-body">
                  <div className="life-entry-meta">
                    <span className="life-entry-time">{entry.timeLabel}</span>
                    <span className="life-entry-kind">{entry.title}</span>
                    <span
                      className={`life-entry-source ${entry.certainty === 'derived' ? 'is-derived' : ''}`}
                      title={
                        entry.certainty === 'recorded'
                          ? '直接取自已有的经历记录'
                          : '由已有册子里的记录换算或归并，不是新增事实'
                      }
                    >
                      {SOURCE_LABELS[entry.source]}
                      {entry.certainty === 'derived' ? ' · 转记' : ''}
                    </span>
                  </div>
                  <p className="life-entry-text">{entry.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="life-section" aria-label="世系">
        <div className="life-section-head">
          <h3>世系在册的人</h3>
          <span>
            {life.lineage.nodes.length} 人 · {parentEdges} 条亲子
            {partnerEdges > 0 ? ` · ${partnerEdges} 条伴侣` : ''}
          </span>
        </div>
        <div className="life-generation-grid">
          {GENERATION_ORDER.map((generation) => {
            const nodes = life.lineage.nodes.filter((n) => n.generation === generation);
            return (
              <div className="life-generation" key={generation}>
                <div className="life-generation-title">{GENERATION_LABELS[String(generation)]}</div>
                {nodes.length === 0 ? (
                  <span className="life-generation-empty">无记录</span>
                ) : (
                  nodes.map((node) => (
                    <LineageCard key={node.id} node={node} onSelectPerson={onSelectPerson} />
                  ))
                )}
              </div>
            );
          })}
        </div>
        <LineageTree lineage={life.lineage} onSelectPerson={onSelectPerson} />
        <p className="life-lineage-note">由已记下的亲子、伴侣和共育关系铺开；点击名字换看那个人的册子。</p>
      </section>

      <section className="life-section" aria-label="家当与负担">
        <div className="life-section-head">
          <h3>家当与负担</h3>
          <span>{household ? `${household.settlementName} · ${household.id}` : '无家户记录'}</span>
        </div>

        <div className="life-kpis">
          <div className="life-kpi">
            <span>随身干粮</span>
            <strong>{life.belongings.personal.carryingFood} 份</strong>
          </div>
          <div className="life-kpi">
            <span>{life.belongings.personal.outfit?.label ?? '外衣'}</span>
            <strong>
              {life.belongings.personal.outfit
                ? `余量 ${life.belongings.personal.outfit.condition}% · 防护 ${Math.round(
                    life.belongings.personal.outfit.protection * 100
                  )}%`
                : '没有'}
            </strong>
          </div>
        </div>

        {household ? (
          <div className="life-household">
            <div className="life-household-name">
              <strong>户主 {household.headName}</strong>
              <span>
                {household.isHead ? '你正是这户户主' : '你在册'} · {household.foundedLabel}立户
              </span>
            </div>
            <div className="life-kpis">
              <div className="life-kpi">
                <span>户仓余粮</span>
                <strong>{household.granary} 份</strong>
              </div>
              <div className="life-kpi">
                <span>田块累计产粮</span>
                <strong>{household.totalFieldGrain} 份</strong>
              </div>
              <div className="life-kpi">
                <span>同户名册</span>
                <strong>{household.memberCount} 人</strong>
              </div>
            </div>
            <div className="life-subhead">同户的人</div>
            <div className="life-members">
              {household.members.map((member) => (
                <button
                  type="button"
                  className="life-member"
                  key={member.id}
                  disabled={false}
                  onClick={() => member.id !== life.lineage.focusId && onSelectPerson(member.id)}
                  title={
                    member.id === life.lineage.focusId
                      ? '这是正在看的这个人'
                      : `点开 ${member.name} 的册子`
                  }
                >
                  {member.name}
                  {member.isHead ? ' · 户主' : ''}
                  {member.alive ? '' : ' · 已故'}
                </button>
              ))}
            </div>
            <div className="life-subhead">家户四材</div>
            <div className="life-materials">
              {household.materials.map((material) => (
                <span className="life-material" key={material.id}>
                  {material.label} <b>{material.amount}</b>
                </span>
              ))}
            </div>
            {household.fields.length > 0 && (
              <>
                <div className="life-subhead">户下的田</div>
                <div className="life-fields">
                  {household.fields.map((field) => (
                    <div className="life-field" key={field.id}>
                      <div>
                        <strong>{field.id}</strong>
                        <span className={`life-field-status is-${field.status}`}>{field.statusLabel}</span>
                      </div>
                      <p>
                        播过 {field.sowings} 次 · 收过 {field.harvests} 回 · 累计产粮 {field.grainProduced} 份
                      </p>
                      <p className="life-field-detail">
                        {field.lastHarvestTick !== null
                          ? `最近一季：${field.harvestedByName ?? '佚名'} 收割`
                          : field.lastSownTick !== null
                            ? `最近一季：${field.sowedByName ?? '佚名'} 在 ${formatTick(field.lastSownTick)} 播种`
                            : '这块田还没有播种记录'}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <p className="life-empty-block">这个人还没有立户或入册；户仓、田块和材料不记在个人名下。</p>
        )}

        <div className="life-subhead">从户仓取食</div>
        {life.belongings.meals.count === 0 ? (
          <p className="life-empty-block">还没有以这个人的名义记下的户仓取食。</p>
        ) : (
          <p className="life-meals">
            记下 {life.belongings.meals.count} 次取食，共 {life.belongings.meals.grain} 份粮；
            最早在 {life.belongings.meals.firstTick !== null ? formatTick(life.belongings.meals.firstTick) : '—'}，
            最近在 {life.belongings.meals.lastTick !== null ? formatTick(life.belongings.meals.lastTick) : '—'}。
          </p>
        )}

        <div className="life-subhead">家户借粮</div>
        {life.belongings.debts.length === 0 ? (
          <p className="life-empty-block">没有以所在家户为借方或贷方的借据在册。</p>
        ) : (
          <div className="life-debts">
            {life.belongings.debts.map((debt) => (
              <div className={`life-debt is-${debt.status}`} key={debt.id}>
                <div>
                  <span>{debt.direction === 'owe' ? '家户借入' : '家户放出'}</span>
                  <strong>{debt.amount} 份粮</strong>
                  <span>{debt.statusLabel}</span>
                </div>
                <p>{debt.counterpartyName}</p>
                <p className="life-debt-time">
                  {debt.issuedLabel}立据 · 约定 {debt.dueLabel} 前还
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="life-subhead">债劳记录</div>
        {life.belongings.bonds.length === 0 ? (
          <p className="life-empty-block">没有以这个人的名义记下的债劳。</p>
        ) : (
          <div className="life-bonds">
            {life.belongings.bonds.map((bond) => (
              <div className={`life-bond ${bond.active ? 'is-active' : ''}`} key={bond.id}>
                <div>
                  <span>{bond.active ? '仍在以工抵债' : '已结束'}</span>
                  <strong>{bond.creditorName}</strong>
                </div>
                <p className="life-bond-time">
                  {bond.startedLabel}开始{bond.endedLabel ? ` · ${bond.endedLabel}结束` : ''} · 已记酬{' '}
                  {bond.rewardedHours} 时辰 · 剩余 {bond.remainingHours} 时辰
                </p>
              </div>
            ))}
          </div>
        )}
        <p className="life-footnote">
          户仓和借据记在家户名下，不是个人财产；世系只照已录入的亲子与共育关系，不补写没有记下的亲戚。
        </p>
      </section>
    </div>
  );
}
