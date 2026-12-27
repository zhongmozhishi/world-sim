import type {
  AfflictionView,
  PersonGeneticsView,
  PersonLifecycleView,
  PersonNowView,
  PersonTagView,
  Sex
} from '../src/core/contracts.js';

function num(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

/** 剩余小时保留一位小数，整数不拖 .0；非有限值退回破折号。 */
function hourText(hours: number): string {
  if (!Number.isFinite(hours)) return '—';
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
}

/** 年龄同样保留至多一位小数。 */
function ageText(age: number): string {
  if (!Number.isFinite(age)) return '—';
  const rounded = Math.round(age * 10) / 10;
  return Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
}

function familyPersonRef(
  id: string,
  name: string,
  onSelectPerson?: (id: string) => void
) {
  if (!onSelectPerson) return <strong className="family-name">{name}</strong>;
  return (
    <button
      type="button"
      className="family-link"
      onClick={() => onSelectPerson(id)}
      title={`查看 ${name} 的人物档案`}
    >
      {name}
    </button>
  );
}

/**
 * 「家与新生」：只读投影 detail.lifecycle。
 * 旧 API 快照没有 lifecycle 时只留一行空态说明，不补写任何亲属。
 */
function FamilySection({
  alive,
  lifecycle,
  sex,
  neglect,
  onSelectPerson
}: {
  alive: boolean;
  lifecycle: PersonLifecycleView | undefined;
  sex?: Sex;
  neglect?: boolean;
  onSelectPerson?: (id: string) => void;
}) {
  if (!lifecycle) {
    return (
      <section className="now-section now-family" aria-label="家与新生">
        <div className="now-heading"><span>家与新生</span><small>伴侣、妊娠与血缘 · 只读</small></div>
        <p className="now-empty">
          这份档案来自没有「家与新生」记录的旧版快照，伴侣、妊娠、子女与父母暂无记录。
        </p>
      </section>
    );
  }
  const { partner, pregnancy, children, parents } = lifecycle;
  // 妊娠栏只对正在妊娠的人或女性出现：不要对男性说「此刻没有妊娠」。
  const showPregnancy = pregnancy !== null || (alive && sex === 'f');
  return (
    <section className="now-section now-family" aria-label="家与新生">
      <div className="now-heading">
        <span>家与新生</span>
        <small>{showPregnancy ? '伴侣、妊娠与血缘 · 只读' : '伴侣、子女与血缘 · 只读'}</small>
      </div>
      <dl className="family-list">
        <div className="family-row">
          <dt>伴侣</dt>
          <dd>
            {partner ? (
              <>
                <span className="family-line">
                  {familyPersonRef(partner.id, partner.name, onSelectPerson)}
                  {!partner.alive && <span className="family-state is-gone">已故</span>}
                </span>
                <span className="family-sub">
                  {partner.pairedLabel
                    ? `自 ${partner.pairedLabel} 起为伴侣`
                    : '开局已有伴侣 · 成对时刻无记录'}
                </span>
              </>
            ) : (
              <span className="family-none">尚未有伴侣</span>
            )}
          </dd>
        </div>

        {lifecycle.wedding !== undefined && (
          <div className="family-row">
            <dt>婚礼</dt>
            <dd>
              {lifecycle.wedding ? (
                <>
                  <span className="family-main">
                    已举行 · {lifecycle.wedding.tickLabel} · 见证 {lifecycle.wedding.witnesses} 人 · 喜粮{' '}
                    {lifecycle.wedding.feastGrain} 份
                  </span>
                  <span className="family-sub">与之成礼：{familyPersonRef(lifecycle.wedding.spouseId, lifecycle.wedding.spouseName, onSelectPerson)}</span>
                </>
              ) : (
                <span className="family-none">没有婚礼记录</span>
              )}
            </dd>
          </div>
        )}

        {lifecycle.infertility !== undefined && (
          <div className="family-row">
            <dt>不孕</dt>
            <dd>
              {lifecycle.infertility ? (
                <span className="family-main">
                  {lifecycle.infertility.cause} · 自 {lifecycle.infertility.sinceLabel} 起
                </span>
              ) : (
                <span className="family-none">没有不孕记录</span>
              )}
            </dd>
          </div>
        )}

        {lifecycle.caregiver && (
          <div className="family-row">
            <dt>照护人</dt>
            <dd>
              <span className="family-line">
                {familyPersonRef(lifecycle.caregiver.id, lifecycle.caregiver.name, onSelectPerson)}
                <span className={`family-state ${lifecycle.caregiver.alive ? 'is-alive' : 'is-gone'}`}>
                  {lifecycle.caregiver.alive ? '在世' : '已故'}
                </span>
              </span>
              <span className="family-sub">{lifecycle.caregiver.relation}照看 · 只记活到 6 岁前的照护关系</span>
            </dd>
          </div>
        )}
        {lifecycle.caregiver === null && neglect && (
          <div className="family-row">
            <dt>照护人</dt>
            <dd><span className="family-none">没有可照护的活着的亲人，正独自挨着</span></dd>
          </div>
        )}

        {lifecycle.multipleBirth && (
          <div className="family-row">
            <dt>多胎出身</dt>
            <dd>
              <span className="family-main">
                同一胎第 {lifecycle.multipleBirth.index} 个 · 共 {lifecycle.multipleBirth.count} 胎
              </span>
            </dd>
          </div>
        )}

        {showPregnancy && (
          <div className="family-row">
            <dt>妊娠</dt>
            <dd>
              {!alive ? (
                <span className="family-none">已故，不再把妊娠记为进行中</span>
              ) : pregnancy ? (
                <>
                  <span className="family-main">
                    正在妊娠 · 自 {pregnancy.conceivedLabel} 起 · 预产 {pregnancy.dueLabel} · 还剩{' '}
                    {hourText(pregnancy.remainingHours)} 小时
                    {pregnancy.fetalCount && pregnancy.fetalCount > 1
                      ? ` · ${pregnancy.fetalCount === 2 ? '双胎' : '三胎'}（${pregnancy.fetalCount} 胎）`
                      : ''}
                  </span>
                  <span className="family-sub">
                    另一亲本：
                    {familyPersonRef(pregnancy.otherParentId, pregnancy.otherParentName, onSelectPerson)}
                  </span>
                </>
              ) : (
                <span className="family-none">此刻没有妊娠</span>
              )}
            </dd>
          </div>
        )}

        <div className="family-row">
          <dt>子女</dt>
          <dd>
            {children.length === 0 ? (
              <span className="family-none">还没有子女记录</span>
            ) : (
              <ul className="family-members">
                {children.map((child) => (
                  <li key={child.id}>
                    <span className="family-line">
                      {familyPersonRef(child.id, child.name, onSelectPerson)}
                      <span className={`family-state ${child.alive ? 'is-alive' : 'is-gone'}`}>
                        {child.alive ? '在世' : '已故'}
                      </span>
                    </span>
                    <span className="family-sub">
                      约 {ageText(child.ageYears)} 岁 · 出生 {child.birthLabel || '时刻无记录'}
                      {child.multipleBirth
                        ? ` · 多胎第 ${child.multipleBirth.index}/${child.multipleBirth.count} 胎`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>

        <div className="family-row">
          <dt>父母</dt>
          <dd>
            {parents.length === 0 ? (
              <span className="family-none">没有父母的记录</span>
            ) : (
              <ul className="family-members">
                {parents.map((parent) => (
                  <li key={`${parent.kind}-${parent.id}`}>
                    <span className="family-line">
                      <span className={`family-kin is-${parent.kind}`}>
                        {parent.kind === 'mother' ? '母亲' : '父亲'}
                      </span>
                      {familyPersonRef(parent.id, parent.name, onSelectPerson)}
                      <span className={`family-state ${parent.alive ? 'is-alive' : 'is-gone'}`}>
                        {parent.alive ? '在世' : '已故'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      </dl>
      <p className="now-footnote">
        只读展示已记下的{showPregnancy ? '伴侣、妊娠与亲子关系' : '伴侣、子女与亲子关系'}；没有记录的亲属不会被补写。
      </p>
    </section>
  );
}

/**
 * 遗传与生育：只读投影 detail.genetics。旧快照缺省时留空态，不伪造任何基因。
 */
function GeneticsSection({ genetics }: { genetics: PersonGeneticsView | undefined }) {
  if (!genetics) {
    return (
      <section className="now-section now-genetics" aria-label="遗传与生育">
        <div className="now-heading"><span>遗传与生育</span><small>七个双等位位点 · 只读</small></div>
        <p className="now-empty">这份档案来自没有遗传记录的旧版快照。</p>
      </section>
    );
  }
  const m = genetics.modifiers;
  return (
    <section className="now-section now-genetics" aria-label="遗传与生育">
      <div className="now-heading"><span>遗传与生育</span><small>七个双等位位点 · 只读</small></div>
      <div className="gene-summary">
        <span>隐性病</span>
        <div className="gene-chips">
          {genetics.conditions.length > 0 ? (
            genetics.conditions.map((c) => (
              <span key={c.key} className={`gene-chip is-${c.kind}`}>
                {c.label} · {c.kind === 'affected' ? '患病' : '携带'}
              </span>
            ))
          ) : (
            <span className="now-footnote">没有患病或携带隐性病。</span>
          )}
        </div>
      </div>
      <div className="gene-summary">
        <span>数量性状</span>
        <div className="gene-chips">
          {genetics.traits.length > 0 ? (
            genetics.traits.map((t) => (
              <span key={t.key} className="gene-chip is-trait">
                {t.label} · {t.copies} 份变异等位
              </span>
            ))
          ) : (
            <span className="now-footnote">七个位点都是常见等位，没有可计数的数量效应。</span>
          )}
        </div>
      </div>
      <ul className="gene-loci">
        {genetics.loci.map((locus) => (
          <li key={locus.key}>
            <div className="gene-locus-head">
              <strong>{locus.label}</strong>
              <span className={`gene-status is-${locus.status}`}>{locus.statusLabel}</span>
            </div>
            <span className="gene-genotype">{locus.genotypeLabel}</span>
            <p>{locus.description}</p>
          </li>
        ))}
      </ul>
      <div className="gene-modifiers" aria-label="遗传效应倍率">
        <span>受寒损伤 ×{num(m.coldLossMultiplier, 3)}</span>
        <span>耗粮 ×{num(m.foodLossMultiplier, 3)}</span>
        <span>耗水 ×{num(m.thirstLossMultiplier, 3)}</span>
        <span>回血 ×{num(m.recoveryMultiplier, 3)}</span>
        <span>受孕 ×{num(m.conceptionMultiplier, 3)}</span>
        <span>多胎加成 +{num(m.multipleBirthBonus, 3)}</span>
      </div>
      <p className="now-footnote">
        {genetics.infertility
          ? `不孕：${genetics.infertility.cause} · 自 ${genetics.infertility.sinceLabel} 起`
          : '不孕记录：无。'}
      </p>
    </section>
  );
}

export function PersonNowDossier({
  now,
  afflictions,
  tags,
  lifecycle,
  genetics,
  sex,
  onSelectPerson
}: {
  now: PersonNowView | undefined;
  afflictions?: AfflictionView[];
  tags?: PersonTagView[];
  /** 家与生育的只读投影；旧 API 快照可能没有这一块。 */
  lifecycle?: PersonLifecycleView;
  /** 遗传与生育的只读投影；旧 API 快照可能没有这一块。 */
  genetics?: PersonGeneticsView;
  /** 由档案的 sex 传入，仅用于决定是否显示女性专属的「此刻没有妊娠」空态。 */
  sex?: Sex;
  onSelectPerson?: (id: string) => void;
}) {
  if (!now) {
    return <p className="empty-note">这份档案来自没有「此刻」投影的旧版快照，只能读取已有的档案字段。</p>;
  }
  const h = now.household;
  const afflictionList = afflictions ?? now.activeAfflictions ?? [];
  const tagList = tags ?? now.tags ?? [];
  return (
    <div className="now-pane">
      <div className="now-lede">
        <span className="now-eyebrow">此刻 · 只读投影</span>
        <strong>{now.alive ? '活着，正在河谷里' : '已故，不再记录存活体征'}</strong>
        <span>
          {now.timeLabel} · 第 {now.tick} tick · 格 {now.cell}（{now.x.toFixed(1)}, {now.z.toFixed(1)}）
        </span>
      </div>

      <section className="now-section">
        <div className="now-heading"><span>此刻所在</span><small>地形与当前天气</small></div>
        <div className="now-facts">
          <div><span>所在格</span><strong>{now.cell}</strong></div>
          <div><span>坐标</span><strong>{now.x.toFixed(1)} · {now.z.toFixed(1)}</strong></div>
          <div><span>群系</span><strong>{now.biome ?? '—'}</strong></div>
          <div><span>海拔</span><strong>{now.elevationMeters === null ? '—' : `${num(now.elevationMeters, 0)} m`}</strong></div>
          <div><span>年均温</span><strong>{now.annualTemperatureC === null ? '—' : `${num(now.annualTemperatureC)} °C`}</strong></div>
          <div><span>年降水</span><strong>{now.annualPrecipitationMm === null ? '—' : `${num(now.annualPrecipitationMm, 0)} mm`}</strong></div>
        </div>
        {now.climate ? (
          <p className="now-climate-line">
            此刻 {num(now.climate.temperatureC)} °C · 降水 {num(now.climate.precipitationMm)} mm/h
            {' · '}口渴 ×{num(now.climate.thirstMultiplier, 2)} · 耗粮 ×{num(now.climate.foodMultiplier, 2)}
            {' · '}受寒 {num(now.climate.coldIntensity, 2)} · 保护 {num(now.climate.protection, 2)}
          </p>
        ) : (
          <p className="now-climate-line">这个世界没有气候数组，只能显示位置与地形。</p>
        )}
        <p className="now-footnote">
          {now.home
            ? `住地：${now.home.label}（格 ${now.home.x}, ${now.home.z}）`
            : '住地：还没有固定居所。'}
        </p>
      </section>

      <section className="now-section">
        <div className="now-heading"><span>此刻身体</span><small>{now.alive ? '0 – 100' : '已故'}</small></div>
        {now.vitals ? (
          <>
            <div className="now-vitals">
              <div><span>饱食</span><b>{num(now.vitals.satiety)}</b><i className={now.critical.hungry ? 'is-warn' : ''}>{now.critical.hungry ? '腹中饥饿' : '尚有进食'}</i></div>
              <div><span>水分</span><b>{num(now.vitals.thirst)}</b><i className={now.critical.thirsty ? 'is-warn' : ''}>{now.critical.thirsty ? '正在缺水' : '水分尚够'}</i></div>
              <div><span>健康</span><b>{num(now.vitals.health)}</b><i>{now.vitals.health < 50 ? '偏虚弱' : '尚可'}</i></div>
            </div>
            <div className="now-loss-line">
              <span>每小时损血（触发时）</span>
              <span>饥饿 −{num(now.hourly.hungerLoss, 2)} · 缺水 −{num(now.hourly.thirstLoss, 2)} · 受寒 −{num(now.hourly.coldLoss, 3)}</span>
            </div>
          </>
        ) : (
          <p className="now-empty">已故，不再显示活人式的身体读数。</p>
        )}
      </section>

      <section className="now-section">
        <div className="now-heading"><span>随身</span><small>个人名下</small></div>
        <div className="now-personal">
          <span>干粮 <b>{num(now.personal.carryingFood, 0)}</b> 份</span>
          <span>
            {now.personal.outfit
              ? `${now.personal.outfit.label ?? '外衣'} ${num(now.personal.outfit.condition, 0)}% · 保护 ${num(now.personal.outfit.protection, 2)}`
              : '外衣：没有'}
          </span>
          {now.carry && (
            <span className="now-carry">
              负重 <b>{num(now.carry.load, 0)}</b> / {num(now.carry.capacity, 0)}（工具占 <b>{num(now.carry.toolWeight, 0)}</b> 份）
              <span className="now-carry-room">
                还能再带 <b>{num(Math.max(0, now.carry.foodRoom - now.carry.food), 0)}</b> 份
              </span>
            </span>
          )}
          {now.tools && (
            <span className="now-tools">
              {now.tools.length > 0
                ? `工具：${now.tools
                    .map((t) => `${t.label}（${num(t.durability, 0)}/${num(t.maxDurability, 0)}）`)
                    .join('· ')}`
                : '身上没有工具'}
            </span>
          )}
        </div>
        <p className="now-footnote">这只是随身携带物；下面的屋仓、四材和田块记在家户名下，不是个人背包。</p>
      </section>

      <section className="now-section">
        <div className="now-heading"><span>归属</span><small>名册与家户</small></div>
        <div className="now-facts">
          <div><span>状态</span><strong>{now.stateLabel}</strong></div>
          <div><span>主业</span><strong>{now.occupation ? `${now.occupation.label}` : '还没有主业'}</strong></div>
          <div><span>债劳</span><strong>{now.bondId ? `在役 · ${now.bondId}` : '没有在役债劳'}</strong></div>
          <div><span>家户</span><strong>{h ? h.id : '没有家户'}</strong></div>
          <div><span>家户户主</span><strong>{h ? `${h.headName}${h.isHead ? '（本人）' : ''}` : '—'}</strong></div>
        </div>
      </section>

      <section className="now-section">
        <div className="now-heading"><span>家户共用</span><small>不是个人背包</small></div>
        {h ? (
          <>
            <div className="now-facts">
              <div><span>家户</span><strong>{h.id}</strong></div>
              <div><span>在册人数</span><strong>{h.memberCount} 人</strong></div>
              <div><span>户仓粮</span><strong>{num(h.granary)} 份</strong></div>
              <div><span>田块</span><strong>{h.fieldCount} 块</strong></div>
            </div>
            <div className="now-materials">
              {h.materials.map((m) => (
                <span key={m.id}>{m.label} <b>{m.amount}</b></span>
              ))}
            </div>
            {h.fields.length > 0 ? (
              <div className="now-fields">
                {h.fields.map((f) => (
                  <div key={f.id}>
                    <strong>{f.id}</strong>
                    <span>格 {f.cell} · {f.statusLabel}</span>
                    <span>累计产粮 {num(f.grainProduced)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="now-footnote">这个家户还没有在册田块。</p>
            )}
          </>
        ) : (
          <p className="now-empty">还没有立户，所以没有户仓、四材或田块。</p>
        )}
      </section>

      <FamilySection
        alive={now.alive}
        lifecycle={lifecycle}
        sex={sex}
        neglect={tagList.some((t) => t.id === 'condition:neglect')}
        onSelectPerson={onSelectPerson}
      />

      <GeneticsSection genetics={genetics} />

      <section className="now-section">
        <div className="now-heading"><span>伤痛录</span><small>只记真实健康损耗，含已结束</small></div>
        {afflictionList.length > 0 ? (
          <div className="now-affliction-list">
            {afflictionList.map((a) => (
              <div key={a.id} className={`now-affliction is-${a.severity} is-${a.status}`}>
                <div className="now-affliction-head">
                  <strong>{a.label}</strong>
                  <em>{a.statusLabel}</em>
                </div>
                <span>
                  {a.severityLabel} · {a.status === 'active' ? `已持续 ${a.hours} 小时` : `共 ${a.hours} 小时`}
                  {' · '}累计损血 {num(a.totalLoss, 2)} · 最低健康 {num(a.minHealth, 1)}
                </span>
                <span>
                  {a.startedLabel} 起 · 最近受损 {a.lastDamagedLabel}
                  {a.status === 'ended' && a.endedLabel ? ` · ${a.endedLabel} 结束` : ''}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="now-footnote">还没有记下由受寒、饥饿或干渴造成的伤痛。</p>
        )}
      </section>

      <section className="now-section">
        <div className="now-heading"><span>观察者注记</span><small>由当前状态派生，不写入存档</small></div>
        {tagList.length > 0 ? (
          <div className="now-tags">
            {tagList.map((t) => (
              <span key={t.id} className={`now-tag is-${t.category}`} title={t.detail}>{t.label}</span>
            ))}
          </div>
        ) : (
          <p className="now-footnote">没有足够记录生出词条。</p>
        )}
      </section>
    </div>
  );
}
