import { useEffect, useRef } from 'react';
import type {
  HabitationFieldView,
  HabitationFurnitureView,
  HabitationHouseView,
  HabitationView
} from '../src/core/contracts.js';
import { formatTick } from '../src/core/calendar.js';

type HabitationDossierProps = {
  view: HabitationView | null;
  selectedHouseId: string | null;
  onSelectHouse: (id: string | null) => void;
  onSelectPerson: (id: string) => void;
};

const HOUSE_ROSTER_LIMIT = 60;
const FIELD_STATUS_ORDER: HabitationFieldView['status'][] = ['growing', 'ripe', 'untilled', 'stubble'];
const FIELD_STATUS_LABEL: Record<HabitationFieldView['status'], string> = {
  untilled: '待垦',
  growing: '生长',
  ripe: '已熟',
  stubble: '残茬'
};
const FURNITURE_MARK: Record<HabitationFurnitureView['kind'], string> = {
  bedroll: '铺',
  hearth: '火',
  grainJar: '粮',
  materialRack: '料',
  raincoat: '蓑'
};

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function FieldRow({ field }: { field: HabitationFieldView }) {
  return (
    <li className={`habitation-field is-${field.status}`}>
      <div className="habitation-field-top">
        <span className="habitation-field-pill">{field.statusLabel}</span>
        <strong>{field.id}</strong>
        <span className="habitation-field-place">
          格 {Math.floor(field.x) + 1}, {Math.floor(field.z) + 1}
        </span>
      </div>
      <p>
        宜耕 <b>{percent(field.cropSuitability)}</b> · 热 {percent(field.cropThermal)} · 水{' '}
        {field.cropMoisture.toFixed(2)} · 旱歉风险 {percent(field.droughtRisk)}
      </p>
    </li>
  );
}

function HouseDetail({
  house,
  fields,
  onSelectHouse,
  onSelectPerson
}: {
  house: HabitationHouseView;
  fields: HabitationFieldView[];
  onSelectHouse: (id: string | null) => void;
  onSelectPerson: (id: string) => void;
}) {
  return (
    <section className="habitation-house-detail" aria-label={`房舍 ${house.id}`}>
      <div className="habitation-detail-head">
        <div>
          <div className="eyebrow">正在看的房舍 · {house.id}</div>
          <h3>{house.headName}户</h3>
          <p>
            {house.settlementName} · 户主 {house.headName} · 占地 {house.cells.length} 格 · 粮仓 {house.granary} 份
          </p>
        </div>
        <button type="button" className="habitation-close" onClick={() => onSelectHouse(null)}>
          收起
        </button>
      </div>

      <div className="habitation-subhead">
        <h4>同住的住户</h4>
        <span>{house.residents.length} 人</span>
      </div>
      {house.residents.length === 0 ? (
        <p className="empty-note">这户名册里暂时没有在册住户。</p>
      ) : (
        <div className="habitation-residents">
          {house.residents.map((resident) => (
            <button
              type="button"
              className="habitation-resident"
              key={resident.id}
              onClick={() => onSelectPerson(resident.id)}
              title={`打开 ${resident.name} 的人物档案`}
            >
              <span className={`habitation-resident-seal is-${resident.sex}`} aria-hidden="true">
                {resident.name.slice(-1)}
              </span>
              <span className="habitation-resident-name">{resident.name}</span>
              <span className="habitation-resident-meta">
                {resident.isHead ? '户主' : resident.relation} · {resident.sexLabel} · {resident.age}岁
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="habitation-subhead">
        <h4>屋里能看见的家当</h4>
        <span>{house.furniture.length} 类</span>
      </div>
      {house.furniture.length === 0 ? (
        <p className="empty-note">这户目前没有可投影的家当。</p>
      ) : (
        <ul className="habitation-furniture">
          {house.furniture.map((item) => (
            <li key={item.kind} className={`habitation-furniture-item is-${item.kind}`}>
              <span className="habitation-furniture-mark" aria-hidden="true">
                {FURNITURE_MARK[item.kind]}
              </span>
              <div>
                <strong>
                  {item.label}
                  {item.count > 1 ? <small> × {item.count}</small> : null}
                </strong>
                <p>{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="habitation-subhead">
        <h4>这户的田</h4>
        <span>{fields.length} 块</span>
      </div>
      {fields.length === 0 ? (
        <p className="empty-note">这户还没有在册田块。</p>
      ) : (
        <ul className="habitation-fields">
          {fields.map((field) => (
            <FieldRow key={field.id} field={field} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function HabitationDossier({
  view,
  selectedHouseId,
  onSelectHouse,
  onSelectPerson
}: HabitationDossierProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedHouseId) scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [selectedHouseId]);

  if (!view) {
    return (
      <div className="dossier-scroll habitation-dossier">
        <div className="dossier-skeleton" aria-label="正在读取人居投影">
          <p>正在展开屋舍与田块……</p>
        </div>
      </div>
    );
  }

  const selectedHouse = selectedHouseId ? view.houses.find((house) => house.id === selectedHouseId) ?? null : null;
  const selectedFields = selectedHouse ? view.fields.filter((field) => field.householdId === selectedHouse.householdId) : [];
  const roster = view.houses.slice(0, HOUSE_ROSTER_LIMIT);

  return (
    <div className="dossier-scroll habitation-dossier" ref={scrollRef}>
      <header className="habitation-head">
        <div className="eyebrow">人居 · 观察投影</div>
        <h2>屋舍、住户与耕地</h2>
        <p>
          房舍按家户住地落成 3×3 格。屋里的家当、田块与家户账本一致；这只是从已有状态读出的人居，不新建任何库存。
        </p>
        <div className="habitation-tick">
          <span>此刻</span>
          <strong>{formatTick(view.tick)}</strong>
          <span>点击地图房舍可查看这家</span>
        </div>
      </header>

      <section className="habitation-stats" aria-label="人居概览">
        <div>
          <span>有房家户</span>
          <strong>
            {view.stats.housedHouseholds.toLocaleString('en-US')}
            <small> / {view.stats.households.toLocaleString('en-US')}</small>
          </strong>
        </div>
        <div>
          <span>在册住户</span>
          <strong>{view.stats.residents.toLocaleString('en-US')}</strong>
        </div>
        <div>
          <span>未安置家户</span>
          <strong>{view.stats.unhousedHouseholds.toLocaleString('en-US')}</strong>
        </div>
        <div>
          <span>在册田块</span>
          <strong>{view.stats.fields.toLocaleString('en-US')}</strong>
        </div>
      </section>

      <section className="habitation-field-ledger" aria-label="耕地状态">
        <div className="habitation-field-ledger-head">
          <h3>耕地图</h3>
          <span>图例与地图同色</span>
        </div>
        <div className="habitation-status-row">
          {FIELD_STATUS_ORDER.map((status) => (
            <div className={`habitation-status is-${status}`} key={status}>
              <span className="habitation-status-dot" aria-hidden="true" />
              <span>{FIELD_STATUS_LABEL[status]}</span>
              <strong>{view.stats[status].toLocaleString('en-US')}</strong>
            </div>
          ))}
        </div>
        {view.stats.fields === 0 ? <p className="empty-note">这片河谷还没有开垦田块。</p> : null}
      </section>

      {selectedHouse ? (
        <HouseDetail
          house={selectedHouse}
          fields={selectedFields}
          onSelectHouse={onSelectHouse}
          onSelectPerson={onSelectPerson}
        />
      ) : (
        <section className="habitation-empty-card" aria-label="如何查看房舍">
          <span className="habitation-empty-mark" aria-hidden="true">⌂</span>
          <div>
            <h3>还没选房舍</h3>
            <p>在地图上点一间 3×3 的房舍，读这户的住户、家当和田块；从下方名册也能打开。</p>
          </div>
        </section>
      )}

      <section className="habitation-roster" aria-label="房舍名册">
        <div className="habitation-subhead">
          <h4>房舍名册</h4>
          <span>
            {roster.length < view.houses.length
              ? `列前 ${roster.length} 户 / 共 ${view.houses.length} 户`
              : `${view.houses.length} 户`}
          </span>
        </div>
        {view.houses.length === 0 ? (
          <p className="empty-note">还没有家户在地表找到连续干地落成房舍。</p>
        ) : (
          <>
            <div className="habitation-roster-list">
              {roster.map((house) => {
                const active = house.id === selectedHouseId;
                return (
                  <button
                    type="button"
                    key={house.id}
                    className={`habitation-roster-item${active ? ' is-active' : ''}`}
                    onClick={() => onSelectHouse(house.id)}
                    aria-pressed={active}
                  >
                    <strong>{house.headName}户</strong>
                    <span>
                      {house.residents.length} 人 · {house.fieldCount} 田 · {house.settlementName}
                    </span>
                  </button>
                );
              })}
            </div>
            {roster.length < view.houses.length ? (
              <p className="habitation-roster-note">
                其余房舍仍会显示在地图上。直接点地图上的房舍，可越过名册查看完整住户与家当。
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
