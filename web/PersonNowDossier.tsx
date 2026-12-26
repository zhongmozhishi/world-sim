import type { AfflictionView, PersonNowView, PersonTagView } from '../src/core/contracts.js';

function num(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function PersonNowDossier({
  now,
  afflictions,
  tags
}: {
  now: PersonNowView | undefined;
  afflictions?: AfflictionView[];
  tags?: PersonTagView[];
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
              ? `蓑衣 ${num(now.personal.outfit.condition, 0)}% · 保护 ${num(now.personal.outfit.protection, 2)}`
              : '蓑衣：没有'}
          </span>
        </div>
        <p className="now-footnote">这只是随身携带物；下面的屋仓、四材和田块记在家户名下，不是个人背包。</p>
      </section>

      <section className="now-section">
        <div className="now-heading"><span>归属</span><small>名册与家户</small></div>
        <div className="now-facts">
          <div><span>状态</span><strong>{now.stateLabel}</strong></div>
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
