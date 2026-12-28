import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChronicleRef,
  GlobalEvent,
  HabitationView,
  Overview,
  PersonDetail,
  PersonLite,
  WorldRef,
  WorldData
} from '../src/core/contracts.js';
import { formatTick } from '../src/core/calendar.js';
import { seasonAt, type WeatherState } from '../src/core/weather.js';
import { api, type Health } from './api.js';
import { CivicDossier } from './CivicDossier.js';
import { CivilizationChronicle } from './CivilizationChronicle.js';
import { HabitationDossier } from './HabitationDossier.js';
import { LifeDossier } from './LifeDossier.js';
import { PersonNowDossier } from './PersonNowDossier.js';
import { WorldProgress } from './WorldProgress.js';
import { WorldView, type MapFocusRequest } from './WorldView.js';
import { describeClimateLine } from './terrainHover.js';
import { MONTH_DAYS, monthProgressLabel, monthStepPlan } from './monthStep.js';

const SETTLEMENT_COLORS = [
  '#f2cc8c',
  '#84cdb7',
  '#9bb9e6',
  '#d8a8d1',
  '#eda48d',
  '#b1cf7e',
  '#f0bf90',
  '#82c1d6',
  '#c6b1e8',
  '#e4da9a'
];

type BusyKind = 'step' | 'save' | 'reset' | null;
type ToastTone = 'ok' | 'error';
type DossierTab = 'traits' | 'skills' | 'timeline' | 'life' | 'now';
type RailView = 'person' | 'civic' | 'chronicle' | 'progress' | 'habitation';

interface ToastState {
  text: string;
  tone: ToastTone;
  nonce: number;
}

function settlementColor(id: string | null | undefined): string {
  if (!id) return '#f0dcb8';
  const numeric = Number.parseInt(id.replace(/\D/g, ''), 10) || 0;
  return SETTLEMENT_COLORS[numeric % SETTLEMENT_COLORS.length];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '发生了意料之外的错误';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '刚刚';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** 生息统计数字：未提供时显示破折号，避免把「旧快照没有该字段」误读成 0。 */
function countText(value: number | undefined): string {
  return value === undefined ? '—' : value.toLocaleString('en-US');
}

function pickInitialPerson(people: PersonLite[]): PersonLite | undefined {
  return (
    people.find((p) => p.age >= 26 && p.age <= 40 && p.state === 'wander') ??
    people.find((p) => p.age >= 18) ??
    people[0]
  );
}

function attributeGroupClass(group: string): string {
  if (group === '身体') return 'body';
  if (group === '心智') return 'mind';
  return 'social';
}

function PlayGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 2.4 13 8l-9 5.6z" fill="currentColor" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3.3" y="2.6" width="3.4" height="10.8" rx="0.8" fill="currentColor" />
      <rect x="9.3" y="2.6" width="3.4" height="10.8" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function BrandGlyph() {
  return (
    <svg width="25" height="25" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 22.5 10.6 10l4.2 6.8L17.3 12 25 22.5Z" fill="currentColor" opacity="0.95" />
      <circle cx="20.5" cy="7.2" r="2.4" fill="currentColor" />
      <path d="M2.5 25h23" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

function EventRow({ event, onSelect }: { event: GlobalEvent; onSelect: (id: string) => void }) {
  const actor = event.actorIds[0];
  const kindClass =
    event.kind === 'settlement' || event.kind === 'settlement_stage'
      ? 'is-settlement'
      : event.kind === 'death'
        ? 'is-death'
        : '';
  return (
    <button
      type="button"
      className="event-row"
      disabled={!actor}
      onClick={() => actor && onSelect(actor)}
      title={actor ? `${event.text}\n点击查看相关人物` : event.text}
    >
      <span className={`event-dot ${kindClass}`} aria-hidden="true" />
      <span className="event-body">
        <span className="event-title">{event.title}</span>
        <span className="event-time">{formatTick(event.tick)}</span>
        <span className="event-text">{event.text}</span>
      </span>
    </button>
  );
}

function DossierLoading() {
  return (
    <div className="dossier-scroll">
      <div className="eyebrow">
        人物档案 <span className="eyebrow-mark">PERSON</span>
      </div>
      <div className="dossier-skeleton" aria-label="正在读取人物档案">
        <div className="skeleton-seal" />
        <div className="skeleton-name" />
        <div className="skeleton-line wide" />
        <div className="skeleton-line" />
        <div className="skeleton-grid">
          {Array.from({ length: 6 }).map((_, index) => (
            <span key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}

function PersonDossier({
  detail,
  loading,
  error,
  onRetry,
  onSelect,
  onRandom
}: {
  detail: PersonDetail | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (id: string) => void;
  onRandom: () => void;
}) {
  const [tab, setTab] = useState<DossierTab>('traits');
  const preserveTabFor = useRef<string | null>(null);

  useEffect(() => {
    if (!detail) return;
    if (preserveTabFor.current === detail.id) {
      preserveTabFor.current = null;
      return;
    }
    preserveTabFor.current = null;
    setTab('traits');
  }, [detail?.id]);

  if (!detail) {
    if (loading) return <DossierLoading />;
    if (error) {
      return (
        <div className="dossier-scroll">
          <div className="person-fetch-error" role="alert">
            <div className="empty-dossier-mark" aria-hidden="true">
              !
            </div>
            <h2>这页人物档案暂时没有翻开</h2>
            <p>{error}</p>
            <div className="person-fetch-actions">
              <button type="button" className="button button-quiet" onClick={onRetry}>
                再试一次
              </button>
              <button type="button" className="button button-quiet" onClick={onRandom}>
                换一个人
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="dossier-empty">
        <div className="eyebrow">
          人物档案 <span className="eyebrow-mark">PERSON</span>
        </div>
        <div className="empty-dossier-mark" aria-hidden="true">
          ◌
        </div>
        <h2>还没有展开谁的档案</h2>
        <p>转一转河谷，点一个方块小人；或者让钟摆替你挑一个。</p>
        <button type="button" className="button button-quiet" onClick={onRandom}>
          随手遇见一个人
        </button>
      </div>
    );
  }

  const statusClass = !detail.alive
    ? 'is-dead'
      : detail.stateLabel === '定居'
        ? 'is-settled'
        : 'is-wandering';
  const shortName = detail.name.split('（', 1)[0];

  return (
    <div className="dossier-scroll">
      <div className="dossier-top">
        <div className="eyebrow">
          人物档案 <span className="eyebrow-mark">PERSON</span>
        </div>
        <div className="dossier-identity">
          <div className={`dossier-seal is-${detail.sex}`} aria-hidden="true">
            {shortName.slice(-1)}
          </div>
          <div className="dossier-name-wrap">
            <h2 className="dossier-name">{detail.name}</h2>
            <div className="dossier-id-line">
              <span className="dossier-id">{detail.id}</span>
              <span className={`status-tag ${statusClass}`}>{detail.alive ? detail.stateLabel : '已故'}</span>
            </div>
          </div>
          <button
            type="button"
            className="dossier-random"
            onClick={onRandom}
            title="随机看一个人"
            aria-label="随机看一个人"
          >
            换
          </button>
        </div>
        <div className="dossier-facts">
          <span className="fact-chip">{detail.sexLabel}</span>
          <span className="fact-chip">{detail.ageYears.toFixed(1)} 岁</span>
          <span className="fact-chip">{detail.birthText}</span>
        </div>

        <div className="vitals">
          <div className={`vital ${detail.satiety < 28 ? 'low' : ''}`}>
            <div className="vital-head">
              <span>饱食</span>
              <span className="vital-value">{detail.satiety.toFixed(1)}</span>
            </div>
            <div className="vital-track">
              <div className="vital-fill sat" style={{ width: `${clampPercent(detail.satiety)}%` }} />
            </div>
          </div>
          <div className={`vital ${detail.thirst < 28 ? 'low' : ''}`}>
            <div className="vital-head">
              <span>水分</span>
              <span className="vital-value">{detail.thirst.toFixed(1)}</span>
            </div>
            <div className="vital-track">
              <div className="vital-fill thirst" style={{ width: `${clampPercent(detail.thirst)}%` }} />
            </div>
          </div>
          <div className={`vital ${detail.health < 28 ? 'low' : ''}`}>
            <div className="vital-head">
              <span>康健</span>
              <span className="vital-value">{detail.health.toFixed(1)}</span>
            </div>
            <div className="vital-track">
              <div className="vital-fill health" style={{ width: `${clampPercent(detail.health)}%` }} />
            </div>
          </div>
        </div>

        {!detail.alive && (
          <div className="death-banner">
            <span className="death-mark">†</span>
            <span>
              这个人已经不在人世{detail.deathCause ? `，死于${detail.deathCause}` : '了'}。档案和因果仍在。
            </span>
          </div>
        )}

        <div className="dossier-home">
          <span className="home-pin" style={{ background: detail.settlementName ? 'var(--sage)' : 'var(--gold)' }} />
          <span className="home-main">
            <span className="home-title">{detail.settlementName ?? (detail.alive ? '还没有固定居所' : '未留下固定居所')}</span>
            {detail.home && (
              <span className="home-sub">
                {detail.home.label} · X {Math.round(detail.home.x)} / Z {Math.round(detail.home.z)}
              </span>
            )}
          </span>
          {detail.carryingFood > 0 && <span className="home-food">身上带着 {detail.carryingFood.toFixed(1)} 份食物</span>}
        </div>

        {detail.climate && (
          <section className="dossier-climate" aria-label="此刻所在格生境">
            <div className="dossier-climate-label">此刻所在格</div>
            <div className="dossier-climate-line">{describeClimateLine(detail.climate, detail.climate.protection)}</div>
          </section>
        )}

        <div className={`dossier-outfit${detail.outfit ? ' is-worn' : ''}`} aria-label="外衣">
          {detail.outfit
            ? `${detail.outfit.item === 'furcoat' ? '皮裘' : '蓑衣'} · 剩余 ${Math.round(detail.outfit.condition * 100)}%（受寒防护 ${Math.round(detail.outfit.protection * 100)}%）`
            : '无外衣'}
        </div>

        {detail.kin && (
          <div className="kin-brief" aria-label="母系亲缘">
            <span className="kin-brief-mark" aria-hidden="true">
              ⌇
            </span>
            <span className="kin-brief-body">
              <strong>
                母系世系 · {detail.kin.rootGivenName}之后 · 第 {detail.kin.generation + 1} 代
              </strong>
              <span>
                {detail.kin.communityId
                  ? '与同聚落的同根成人相邻共居，已列入母系亲缘组'
                  : '尚未形成两户相邻共居的母系亲缘组'}
              </span>
            </span>
          </div>
        )}

        <div className="trait-strip" aria-label="最突出的四项禀赋">
          {detail.topTraits.map((trait) => (
            <span className="trait-chip" key={trait}>
              {trait}
            </span>
          ))}
        </div>
      </div>

      <div className="dossier-tabs" role="tablist" aria-label="人物档案分页">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'traits'}
          className={`dossier-tab ${tab === 'traits' ? 'is-active' : ''}`}
          onClick={() => setTab('traits')}
        >
          禀赋与心绪
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'skills'}
          className={`dossier-tab ${tab === 'skills' ? 'is-active' : ''}`}
          onClick={() => setTab('skills')}
        >
          技能与关系
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'timeline'}
          className={`dossier-tab ${tab === 'timeline' ? 'is-active' : ''}`}
          onClick={() => setTab('timeline')}
        >
          生平 <span className="tab-count">{detail.timeline.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'life'}
          className={`dossier-tab ${tab === 'life' ? 'is-active' : ''}`}
          onClick={() => setTab('life')}
        >
          生活史 <span className="tab-count">{detail.life?.chronicle.length ?? 0}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'now'}
          className={`dossier-tab ${tab === 'now' ? 'is-active' : ''}`}
          onClick={() => setTab('now')}
        >
          此刻
        </button>
      </div>

      {tab === 'traits' && (
        <div className="tab-pane" role="tabpanel">
          <div className="tab-subhead">
            <span>二十四项禀赋</span>
            <span>身体 {detail.attributes.filter((a) => a.group === '身体').length} · 心智 {detail.attributes.filter((a) => a.group === '心智').length} · 社会 {detail.attributes.filter((a) => a.group === '社会').length}</span>
          </div>
          <div className="attr-grid">
            {detail.attributes.map((attribute) => (
              <div
                className={`attr-tile group-${attributeGroupClass(attribute.group)}`}
                key={attribute.key}
                title={`${attribute.group} · ${attribute.label} ${attribute.value}（修正 ${attribute.modifier >= 0 ? '+' : ''}${attribute.modifier}）`}
              >
                <span className="attr-label">{attribute.label}</span>
                <span className="attr-value">{attribute.value}</span>
                <span className="attr-mod">{attribute.modifier >= 0 ? `+${attribute.modifier}` : attribute.modifier}</span>
              </div>
            ))}
          </div>

          <div className="tab-subhead emotion-heading">
            <span>此刻的心绪</span>
            <span>0 – 100</span>
          </div>
          <div className="emotion-grid">
            {detail.emotions.map((emotion) => (
              <div className="emotion" key={emotion.label}>
                <div className="emotion-top">
                  <span>{emotion.label}</span>
                  <span className="emotion-value">{emotion.display}</span>
                </div>
                <div className="emotion-track">
                  <div className="emotion-fill" style={{ width: `${clampPercent(emotion.q / 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'skills' && (
        <div className="tab-pane" role="tabpanel">
          <div className="tab-subhead">
            <span>已经学会的手艺</span>
            <span>{detail.skills.length} 项</span>
          </div>
          {detail.skills.length === 0 ? (
            <p className="empty-note">还没有记录任何一门手艺。</p>
          ) : (
            <div className="skill-list">
              {detail.skills.map((skill) => (
                <div className="skill-row" key={skill.id}>
                  <div className="skill-top">
                    <span className="skill-name">{skill.name}</span>
                    <span className="skill-domain">
                      {skill.domain} · {skill.id}
                    </span>
                    <span className="skill-grade">{skill.grade.toFixed(1)}</span>
                  </div>
                  <div className="skill-track">
                    <div className="skill-fill" style={{ width: `${clampPercent(skill.grade)}%` }} />
                  </div>
                  <div className="skill-xp">累积经验 {Math.round(skill.xp)}</div>
                </div>
              ))}
            </div>
          )}

          <div className="tab-subhead relation-heading">
            <span>身边被记下的人</span>
            <span>{detail.relations.length} 条</span>
          </div>
          <p className="relation-note">伴侣来自开局配对或后来运行时结成的婚配；共育者按共同生育的子女列出，不等同于伴侣，可以不止一人。</p>
          {detail.relations.length === 0 ? (
            <p className="empty-note">没有记录下任何亲属、伴侣或共育关系。</p>
          ) : (
            <div className="relation-list">
              {detail.relations.map((relation) => (
                <button
                  type="button"
                  className={`relation-row relation-${relation.kind}`}
                  key={`${relation.kind}-${relation.otherId}`}
                  onClick={() => {
                    preserveTabFor.current = relation.otherId;
                    onSelect(relation.otherId);
                  }}
                  title={
                    relation.kind === 'co-parent'
                      ? `共同生育 ${relation.sharedChildren} 名子女 · 点击查看 ${relation.otherName}`
                      : `${relation.sharedChildren ? `共育 ${relation.sharedChildren} 名子女 · ` : ''}关系强度 ${relation.intensity} · 点击查看 ${relation.otherName}`
                  }
                >
                  <span className={`relation-kind kind-${relation.kind}`}>{relation.label}</span>
                  <span className="relation-name">{relation.otherName}</span>
                  {!relation.otherAlive && <span className="relation-gone">已故</span>}
                  <span className="relation-meta">
                    {relation.sharedChildren !== undefined && (
                      <span className="relation-shared">共育 {relation.sharedChildren} 名子女</span>
                    )}
                    {relation.kind !== 'co-parent' && (
                      <span className="relation-strength">{Math.round(relation.intensity)}</span>
                    )}
                  </span>
                  <span className="relation-id">{relation.otherId}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'timeline' && (
        <div className="tab-pane" role="tabpanel">
          {detail.timeline.length === 0 ? (
            <p className="empty-note">这个人的时间还没有留下痕迹。</p>
          ) : (
            <ol className="timeline-list">
              {detail.timeline.map((entry, index) => (
                <li className={`timeline-item kind-${entry.kind}`} key={`${entry.tick}-${index}`}>
                  <span className="timeline-dot" aria-hidden="true" />
                  <div className="timeline-body">
                    <span className="timeline-time">{entry.timeLabel}</span>
                    <p className="timeline-text">{entry.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {tab === 'life' && (
        <div className="tab-pane life-tab-pane" role="tabpanel">
          {detail.life ? (
            <LifeDossier
              life={detail.life}
              onSelectPerson={(id) => {
                if (id === detail.id) return;
                preserveTabFor.current = id;
                onSelect(id);
              }}
            />
          ) : (
            <p className="empty-note">这份人物档案来自没有生活史内容的旧版快照。</p>
          )}
        </div>
      )}

      {tab === 'now' && (
        <div className="tab-pane now-tab-pane" role="tabpanel">
          <PersonNowDossier
            now={detail.now}
            afflictions={detail.afflictions}
            tags={detail.tags}
            lifecycle={detail.lifecycle}
            genetics={detail.genetics}
            sex={detail.sex}
            onSelectPerson={(id) => {
              if (id === detail.id) return;
              preserveTabFor.current = id;
              onSelect(id);
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * 「此刻的河谷」顶部的生息小条：新生 · 妊娠 · 伴侣。
 * 三个字段全是 undefined 的旧快照整行不渲染；缺其中某个时显示破折号。
 */
export function LifecycleStats({
  births,
  pregnancies,
  pairs,
  weddings,
  maternalDeaths,
  infantDeaths,
  multipleBirths,
  infertile
}: {
  births?: number;
  pregnancies?: number;
  pairs?: number;
  weddings?: number;
  maternalDeaths?: number;
  infantDeaths?: number;
  multipleBirths?: number;
  infertile?: number;
}) {
  const hasCohort = births !== undefined || pregnancies !== undefined || pairs !== undefined;
  const hasLedger =
    weddings !== undefined ||
    maternalDeaths !== undefined ||
    infantDeaths !== undefined ||
    multipleBirths !== undefined ||
    infertile !== undefined;
  if (!hasCohort && !hasLedger) return null;
  return (
    <>
      {hasCohort && (
        <div
          className="stat-strip stat-strip-triple lifecycle-strip"
          role="group"
          aria-label="新生、妊娠与伴侣"
        >
          <div className="stat-cell">
            <span className="stat-label">新生</span>
            <span className="stat-value gold">{countText(births)}</span>
            <span className="stat-sub">这一局里出生</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">妊娠</span>
            <span className="stat-value sage">{countText(pregnancies)}</span>
            <span className="stat-sub">此刻怀着孩子</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">伴侣</span>
            <span className="stat-value">{countText(pairs)}</span>
            <span className="stat-sub">此刻在世的伴侣对</span>
          </div>
        </div>
      )}
      {hasLedger && (
        <div
          className="stat-strip stat-strip-five lifecycle-strip lifecycle-strip-ledger"
          role="group"
          aria-label="婚礼、难产、幼殇、多胎与不孕"
        >
          <div className="stat-cell">
            <span className="stat-label">婚礼</span>
            <span className="stat-value gold">{countText(weddings)}</span>
            <span className="stat-sub">已举行场次</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">难产</span>
            <span className="stat-value rose">{countText(maternalDeaths)}</span>
            <span className="stat-sub">因难产离世</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">幼殇</span>
            <span className="stat-value rose">{countText(infantDeaths)}</span>
            <span className="stat-sub">未满一岁离世</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">多胎</span>
            <span className="stat-value sage">{countText(multipleBirths)}</span>
            <span className="stat-sub">双胎或三胎的胎次</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">不孕</span>
            <span className="stat-value">{countText(infertile)}</span>
            <span className="stat-sub">在册的活人</span>
          </div>
        </div>
      )}
    </>
  );
}

export default function App() {
  const [state, setState] = useState<Overview | null>(null);
  const [world, setWorld] = useState<WorldData | null>(null);
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [railView, setRailView] = useState<RailView>('person');
  const [civicFocusId, setCivicFocusId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [monthProgress, setMonthProgress] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [seedInput, setSeedInput] = useState('20261224');
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [weather, setWeather] = useState<WeatherState | null>(null);
  const [weatherEpoch, setWeatherEpoch] = useState(0);
  const [habitation, setHabitation] = useState<HabitationView | null>(null);
  const [habitationEpoch, setHabitationEpoch] = useState(0);
  const [selectedHouseId, setSelectedHouseId] = useState<string | null>(null);
  const [mapFocus, setMapFocus] = useState<MapFocusRequest | null>(null);

  const selectedIdRef = useRef<string | null>(null);
  const railViewRef = useRef<RailView>('person');
  const busyRef = useRef(false);
  const detailSeq = useRef(0);
  const weatherSeq = useRef(0);
  const habitationSeq = useRef(0);
  const loadedRef = useRef(false);
  loadedRef.current = state !== null;
  railViewRef.current = railView;

  const showToast = useCallback((text: string, tone: ToastTone = 'ok') => {
    setToast({ text, tone, nonce: Date.now() + Math.random() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchDetailFor = useCallback(
    async (id: string, spinner: boolean) => {
      const seq = ++detailSeq.current;
      if (spinner) {
        setDetailLoading(true);
        setDetailError(null);
      }
      try {
        const nextDetail = await api.person(id);
        if (seq !== detailSeq.current) return;
        if (selectedIdRef.current === id) {
          setDetail(nextDetail);
          setDetailError(null);
          setDetailLoading(false);
        }
      } catch (error) {
        if (seq !== detailSeq.current) return;
        setDetailLoading(false);
        if (selectedIdRef.current === id) setDetailError(errorText(error));
        showToast(errorText(error), 'error');
      }
    },
    [showToast]
  );

  const selectPerson = useCallback(
    (id: string) => {
      // Same person already open in the person tab: true no-op. From a
      // chronicle/progress ref the click must still change tabs or refresh.
      if (id === selectedIdRef.current && railViewRef.current === 'person') return;
      selectedIdRef.current = id;
      setSelectedId(id);
      setSelectedHouseId(null);
      setRailView('person');
      setDetail(null);
      setDetailError(null);
      void fetchDetailFor(id, true);
    },
    [fetchDetailFor]
  );

  // First paint: restore or create the world and open one adult's dossier.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [healthRes, stateRes, worldRes] = await Promise.all([
          api.health(),
          api.state(),
          api.world()
        ]);
        if (cancelled) return;
        setHealth(healthRes);
        setState(stateRes);
        setWorld(worldRes);
        setSeedInput(String(stateRes.seed));
        const first = pickInitialPerson(stateRes.people);
        if (first) {
          selectedIdRef.current = first.id;
          setSelectedId(first.id);
          setDetailLoading(true);
          setDetailError(null);
          void api.person(first.id).then(
            (nextDetail) => {
              if (cancelled) return;
              setDetail(nextDetail);
              setDetailError(null);
              setDetailLoading(false);
            },
            (error: unknown) => {
              if (cancelled) return;
              setDetailError(errorText(error));
              setDetailLoading(false);
            }
          );
        }
        setBooting(false);
      } catch (error) {
        if (!cancelled) {
          setBootError(errorText(error));
          setBooting(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the full weather grid in step with the world clock. Only the newest
  // request may update the observer: older in-flight replies are dropped so a
  // slow fetch can never overwrite the latest tick's field. A failed refresh
  // only warns and keeps the last good field instead of blanking the maps.
  const weatherTick = state?.tick;
  const weatherSeed = state?.seed;
  useEffect(() => {
    if (weatherTick === undefined || weatherSeed === undefined) return;
    const seq = ++weatherSeq.current;
    let cancelled = false;
    void api.weather().then(
      (next) => {
        if (cancelled || seq !== weatherSeq.current) return;
        setWeather(next);
      },
      (error: unknown) => {
        if (cancelled || seq !== weatherSeq.current) return;
        console.warn('天气场刷新失败，继续显示上一份观测。', error);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [weatherTick, weatherSeed, weatherEpoch]);

  // The habitation layer is a read-only projection of the current tick. Fetch it
  // with the same newest-request-wins guard as weather. Keep the last completed
  // projection on screen while the next one is in flight: collapsing it to null
  // on every tick made a running world blank and repaint all houses each hour.
  const habitationTick = state?.tick;
  const habitationSeed = state?.seed;
  useEffect(() => {
    if (habitationTick === undefined || habitationSeed === undefined) return;
    const seq = ++habitationSeq.current;
    let cancelled = false;
    void api.habitation().then(
      (next) => {
        if (cancelled || seq !== habitationSeq.current) return;
        setHabitation(next);
      },
      (error: unknown) => {
        if (cancelled || seq !== habitationSeq.current) return;
        console.warn('人居投影刷新失败，继续显示上一份观测。', error);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [habitationTick, habitationSeed, habitationEpoch]);

  const doStep = useCallback(
    async (ticks: number): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy('step');
      try {
        const result = await api.step(ticks);
        setState(result.state);
        if (result.saved) setLastSaved(result.saved.savedAt);
        if (result.saveError) showToast(`这一步走完了，但自动存档失败：${result.saveError}`, 'error');
        const id = selectedIdRef.current;
        if (id) await fetchDetailFor(id, false);
        return true;
      } catch (error) {
        showToast(errorText(error), 'error');
        setRunning(false);
        return false;
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [fetchDetailFor, showToast]
  );

  // ＋1 月 = 30 日。前四块只推演、不落盘，最后一块才让服务端写一次存档。
  const doMonth = useCallback(async (): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setRunning(false);
    setBusy('step');
    setMonthProgress(0);
    let doneDays = 0;
    try {
      for (const chunk of monthStepPlan()) {
        const result = await api.step(chunk.ticks, { autosave: chunk.autosave });
        setState(result.state);
        if (result.saved) setLastSaved(result.saved.savedAt);
        if (result.saveError) showToast(`这个月走完了，但自动存档失败：${result.saveError}`, 'error');
        doneDays = chunk.doneDays;
        setMonthProgress(doneDays);
        const id = selectedIdRef.current;
        if (id) await fetchDetailFor(id, false);
      }
      // 让最后一块 30/30 的进度在画面上停一下，再收掉进度行回到普通界面。
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      return true;
    } catch (error) {
      showToast(`跨月停在 ${doneDays} / ${MONTH_DAYS} 日，未确认最终存档：${errorText(error)}`, 'error');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
      setMonthProgress(null);
    }
  }, [fetchDetailFor, showToast]);

  // The river keeps moving on its own: one hour per heartbeat, only while requested.
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer = 0;
    const loop = async () => {
      if (cancelled) return;
      if (!busyRef.current) await doStep(1);
      if (!cancelled) timer = window.setTimeout(loop, 380);
    };
    timer = window.setTimeout(loop, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [running, doStep]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || !loadedRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      event.preventDefault();
      setRunning((value) => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSave = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy('save');
    try {
      const result = await api.save();
      setLastSaved(result.saved.savedAt);
      showToast(`已将 ${formatTick(result.saved.tick)} 的河谷存入本地。`, 'ok');
    } catch (error) {
      showToast(errorText(error), 'error');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const handleReset = async () => {
    if (busyRef.current) return;
    const entered = seedInput.trim();
    let seed: number | undefined;
    if (entered.length > 0) {
      const parsed = Number(entered);
      if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0 || parsed > Number.MAX_SAFE_INTEGER) {
        showToast('种子要是一个非负整数；留空则随机。', 'error');
        return;
      }
      seed = parsed;
    }
    setRunning(false);
    busyRef.current = true;
    setBusy('reset');
    try {
      const result = await api.reset(seed);
      const nextWorld = await api.world();
      setState(result.state);
      setWorld(nextWorld);
      // A new seed may reuse the same tick (usually 0): clear the previous
      // world's field and force a fresh weather request even when tick is equal.
      setWeather(null);
      setWeatherEpoch((value) => value + 1);
      setHabitation(null);
      setHabitationEpoch((value) => value + 1);
      setSelectedHouseId(null);
      setSeedInput(String(result.state.seed));
      setLastSaved(null);
      setDetail(null);
      setDetailLoading(false);
      setDetailError(null);
      setHealth((prev) =>
        prev
          ? {
              ...prev,
              tick: result.state.tick,
              revision: result.state.revision,
              population: result.state.stats.population,
              restoredFromSave: false
            }
          : prev
      );
      const first = pickInitialPerson(result.state.people);
      selectedIdRef.current = first?.id ?? null;
      setSelectedId(first?.id ?? null);
      setRailView('person');
      setCivicFocusId(null);
      setMapFocus(null);
      if (first) {
        setDetailLoading(true);
        await fetchDetailFor(first.id, true);
      }
      showToast(`另一片河谷展开了，种子是 ${result.state.seed}。`, 'ok');
    } catch (error) {
      showToast(errorText(error), 'error');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const handleRandom = () => {
    if (!state || state.people.length === 0) return;
    const pool = state.people.filter((person) => person.id !== selectedIdRef.current);
    const chosen = pool[Math.floor(Math.random() * pool.length)] ?? state.people[0];
    if (chosen) selectPerson(chosen.id);
  };

  const retrySelectedPerson = () => {
    const id = selectedIdRef.current;
    if (!id) return;
    setDetail(null);
    void fetchDetailFor(id, true);
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <BrandGlyph />
        </div>
        <div className="boot-kicker">UNVM NAMED VALLEY · OBSERVATION 01</div>
        <h1>未名河谷</h1>
        <p className="boot-sub">正在展开第一个小时……</p>
        <div className="boot-pulse" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  if (bootError || !state || !world) {
    return (
      <div className="fatal-screen">
        <div className="eyebrow">未名河谷 · 连接中断</div>
        <h1>这片世界暂时没有回应</h1>
        <p>{bootError ?? '没有读到世界状态。'}</p>
        <p className="fatal-hint">
          课堂版请重新双击「2-启动课堂展示.cmd」；开发时确认 <code>npm start</code> 仍在运行。等页面提示已经启动后再重试。
        </p>
        <button type="button" className="button button-quiet" onClick={() => window.location.reload()}>
          重新连接
        </button>
      </div>
    );
  }

  const cal = state.calendar;
  const season = seasonAt(state.tick);
  const isDaylight = cal.hour >= 6 && cal.hour < 18;
  const { stats } = state;
  const settlements = [...state.settlements].sort((a, b) => b.population - a.population || a.id.localeCompare(b.id));
  const events = state.events.slice(0, 6);
  const settledPercent = stats.population > 0 ? (stats.settled / stats.population) * 100 : 0;
  const activeDetail = detail && detail.id === selectedId ? detail : null;
  const civic = state.civic;
  // The last completed projection stays up until its replacement arrives, so the
  // layer can trail the clock by a fraction of a tick but never disappears.
  const currentHabitation = habitation;

  const openSettlementCivic = (id: string) => {
    setCivicFocusId(id);
    setRailView('civic');
  };
  const selectHouse = (id: string | null) => {
    setSelectedHouseId(id);
    if (id) {
      // One primary subject at a time: opening a house releases the person dossier.
      selectedIdRef.current = null;
      detailSeq.current += 1;
      setSelectedId(null);
      setDetail(null);
      setRailView('habitation');
    }
  };
  const fieldFor = (id: string) => currentHabitation?.fields.find((field) => field.id === id);
  const houseForHousehold = (householdId: string) =>
    currentHabitation?.houses.find((house) => house.householdId === householdId);

  const focusMapForRef = (ref: WorldRef | ChronicleRef) => {
    let x = ref.x;
    let z = ref.z;
    if (ref.kind === 'settlement') {
      const settlement = state.settlements.find((item) => item.id === ref.id);
      if (settlement) {
        x = settlement.x;
        z = settlement.z;
      }
    } else if (ref.kind === 'person') {
      const person = state.people.find((item) => item.id === ref.id);
      if (person) {
        x = person.x;
        z = person.z;
      }
    } else if (ref.kind === 'household') {
      const house = houseForHousehold(ref.id);
      if (house) {
        x = house.x;
        z = house.z;
      }
    } else {
      const field = fieldFor(ref.id);
      if (field) {
        x = field.x;
        z = field.z;
      }
    }
    if (x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z)) {
      showToast('这条记载没有留下可以定位的地图坐标。', 'error');
      return;
    }
    setMapFocus((previous) => ({
      nonce: (previous?.nonce ?? 0) + 1,
      x,
      z,
      kind: ref.kind,
      ...(ref.kind === 'field' ? { fieldId: ref.id, mapMode: 'farmland' as const } : { mapMode: 'terrain' as const })
    }));
  };

  const openFieldFromChronicle = (ref: ChronicleRef | WorldRef) => {
    const field = fieldFor(ref.id);
    if (!field) {
      showToast('这块田已不在当前人居账册里。', 'error');
      return;
    }
    const house = houseForHousehold(field.householdId);
    if (house) {
      selectHouse(house.id);
    } else {
      if (selectedIdRef.current !== null) {
        selectedIdRef.current = null;
        detailSeq.current += 1;
        setSelectedId(null);
        setDetail(null);
      }
      setSelectedHouseId(null);
      setRailView('habitation');
    }
    focusMapForRef(ref);
  };

  const openChronicleRef = (ref: ChronicleRef) => {
    if (ref.kind === 'person') {
      selectPerson(ref.id);
    } else if (ref.kind === 'settlement') {
      openSettlementCivic(ref.id);
    } else if (ref.kind === 'household') {
      const house = houseForHousehold(ref.id);
      if (house) selectHouse(house.id);
      else showToast('这一户今天已经不在人居账册里。', 'error');
    } else if (ref.kind === 'field') {
      openFieldFromChronicle(ref);
    }
  };

  const canOpenChronicleRef = (ref: ChronicleRef): boolean => {
    if (ref.kind === 'person') return true;
    if (ref.kind === 'settlement') {
      return state.settlements.some((item) => item.id === ref.id) || civic.settlements.some((item) => item.id === ref.id);
    }
    if (ref.kind === 'household') return houseForHousehold(ref.id) !== undefined;
    return fieldFor(ref.id) !== undefined;
  };

  // World progress keeps its own page: settling a name lights the map without
  // switching tabs; people open their dossier so the existing gold ring follows.
  const locateFromProgress = (ref: WorldRef) => {
    if (ref.kind === 'person') {
      focusMapForRef(ref);
      selectPerson(ref.id);
    } else if (ref.kind === 'settlement') {
      focusMapForRef(ref);
    } else if (ref.kind === 'household') {
      const house = houseForHousehold(ref.id);
      if (house) {
        selectHouse(house.id);
        focusMapForRef(ref);
      } else {
        showToast('这一户今天已经不在人居账册里。', 'error');
      }
    } else if (ref.kind === 'field') {
      openFieldFromChronicle(ref);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <BrandGlyph />
          </span>
          <div>
            <div className="brand-name">未名河谷</div>
            <div className="brand-sub">WORLD OBSERVATORY · 第一片天地</div>
          </div>
        </div>

        <div className="timepiece" aria-label="当前世界时间">
          <div className="timepiece-caption">
            <span className="live-dot" aria-hidden="true" />
            世界时
          </div>
          <div className="timepiece-main">
            <span className="timepiece-date">
              {cal.year} 年 {pad2(cal.month)} 月 {pad2(cal.day)} 日
            </span>
            <span className="timepiece-season" title={`${season.name}季 · 年内第 ${season.dayOfYear + 1} 日`}>
              · {season.name}
            </span>
            <span
              className={`timepiece-daypart ${isDaylight ? 'is-day' : 'is-night'}`}
              title={isDaylight ? '昼 · 06:00–18:00' : '夜 · 18:00–06:00'}
            >
              {isDaylight ? '昼' : '夜'}
            </span>
          </div>
          <div className="timepiece-hour">
            {pad2(cal.hour)}:00 <span>· T+{String(state.tick).padStart(4, '0')}</span>
          </div>
        </div>

        <div className="topbar-actions">
          <span className="seed-pill" title="这片河谷的随机种子">
            SEED <b>{state.seed}</b>
          </span>
          <span
            className={`save-pill ${lastSaved ? 'is-saved' : ''}`}
            title={health?.persistence ? '每跨过一个日界会自动存入本地 SQLite' : '当前服务没有开启本地存档'}
          >
            <span className="save-dot" aria-hidden="true" />
            {lastSaved
              ? `已存 ${formatClock(lastSaved)}`
              : health?.restoredFromSave
                ? '已接续上次存档'
                : health?.persistence
                  ? '每日子夜自动存'
                  : '内存模式'}
          </span>
          <button type="button" className="button button-quiet" onClick={() => void handleSave()} disabled={busy !== null}>
            保存
          </button>
        </div>
      </header>

      <main className="workspace">
        <aside className="left-rail panel" aria-label="河谷概览与推演控制">
          <div className="rail-scroll">
            <section className="overview-section">
              <div className="eyebrow">
                此刻的河谷 <span className="eyebrow-mark">OBSERVATION</span>
              </div>
              <div className="population-line">
                <span className="population-number">{stats.population.toLocaleString('en-US')}</span>
                <span className="population-unit">个正在活着的人</span>
              </div>
              <div className="stat-strip">
                <div className="stat-cell">
                  <span className="stat-label">已经停下来</span>
                  <span className="stat-value sage">{stats.settled.toLocaleString('en-US')}</span>
                  <span className="stat-sub">占活着的人 {settledPercent.toFixed(1)}%</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-label">被观测为聚落</span>
                  <span className="stat-value gold">{stats.settlements}</span>
                  <span className="stat-sub">不是预先划定的部落</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-label">平均饱食</span>
                  <span className="stat-value">{stats.satietyAvg.toFixed(1)}</span>
                  <span className="stat-sub">0 到 100 的此刻切片</span>
                </div>
                <div className="stat-cell">
                  <span className="stat-label">已经离世</span>
                  <span className="stat-value rose">{stats.deaths.toLocaleString('en-US')}</span>
                  <span className="stat-sub">每一个都曾经在算</span>
                </div>
              </div>
              <div className="mini-line">
                <span>成年 {stats.adults.toLocaleString('en-US')}</span>
                <span>孩子 {stats.children.toLocaleString('en-US')}</span>
                <span>地表采集存量 {Math.max(0, stats.forage).toLocaleString('en-US')}</span>
              </div>
              <LifecycleStats
                births={stats.births}
                pregnancies={stats.pregnancies}
                pairs={stats.pairs}
                weddings={stats.weddings}
                maternalDeaths={stats.maternalDeaths}
                infantDeaths={stats.infantDeaths}
                multipleBirths={stats.multipleBirths}
                infertile={stats.infertile}
              />
            </section>

            <section className="rail-section control-section">
              <div className="eyebrow">推演控制</div>
              <button
                type="button"
                className={`run-button ${running ? 'is-running' : ''}`}
                onClick={() => setRunning((value) => !value)}
                aria-pressed={running}
              >
                {running ? <PauseGlyph /> : <PlayGlyph />}
                <span>
                  {running
                    ? '正在推演 · 点击暂停'
                    : busy === 'step'
                      ? monthProgress !== null
                        ? '正在跨过这个月……'
                        : '这一小时正在展开……'
                      : '让世界继续走'}
                </span>
                <kbd>空格</kbd>
              </button>
              <div className="step-row">
                <button
                  type="button"
                  className="step-button"
                  disabled={busy !== null || running}
                  onClick={() => void doStep(1)}
                >
                  +1 时
                </button>
                <button
                  type="button"
                  className="step-button"
                  disabled={busy !== null || running}
                  onClick={() => void doStep(24)}
                >
                  +1 日
                </button>
                <button
                  type="button"
                  className="step-button"
                  disabled={busy !== null || running}
                  onClick={() => void doStep(168)}
                >
                  +7 日
                </button>
                <button
                  type="button"
                  className="step-button"
                  disabled={busy !== null || running}
                  onClick={() => void doMonth()}
                  title="固定推进 30 日（720 小时）；整月只存档一次"
                >
                  +1 月
                </button>
              </div>
              {monthProgress !== null && (
                <p className="step-progress" role="status" aria-live="polite">
                  {monthProgressLabel(monthProgress)}
                </p>
              )}
              <p className="control-note">1 次点击，推着一整个世界往前走。不会有结果弹窗，只有发生过的事。「＋1 月」走 30 日，中间只在内存里推演，整月走完才存档一次。</p>
            </section>

            <section className="rail-section">
              <div className="section-head">
                <span className="eyebrow">聚落</span>
                <span className="count-badge">{settlements.length}</span>
              </div>
              {settlements.length === 0 ? (
                <p className="empty-note">还没有人固定下来。所有人都在走，聚落尚未成形。</p>
              ) : (
                <div className="settlement-list">
                  {settlements.map((settlement) => (
                    <div className="settlement-item" key={settlement.id}>
                      <button
                        type="button"
                        className="settlement-row"
                        onClick={() => selectPerson(settlement.founderId)}
                        title={`查看创建者 ${settlement.founderId} 的档案`}
                      >
                        <span
                          className="settlement-dot"
                          style={{ background: settlementColor(settlement.id), boxShadow: `0 0 9px ${settlementColor(settlement.id)}66` }}
                          aria-hidden="true"
                        />
                        <span className="settlement-main">
                          <span className="settlement-name">{settlement.name}</span>
                          <span className="settlement-meta">
                            {settlement.stage} · 成形于 {formatTick(settlement.foundedTick)}
                          </span>
                        </span>
                        <span className="settlement-pop">{settlement.population}</span>
                      </button>
                      <button
                        type="button"
                        className="settlement-civic-button"
                        onClick={() => openSettlementCivic(settlement.id)}
                        aria-label={`打开 ${settlement.name} 的文明志`}
                        title={`${settlement.name} 的文明志`}
                      >
                        志
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="section-foot">聚落只是「同一片地方有足够多的人固定住下」这一观测事实。</p>
            </section>

            <section className="rail-section">
              <div className="section-head">
                <span className="eyebrow">最近发生</span>
                <span className="count-badge">{events.length}</span>
              </div>
              {events.length === 0 ? (
                <p className="empty-note">世界还没有发生值得写下来的事。先让时间走几步。</p>
              ) : (
                <div className="event-list">
                  {events.map((event) => (
                    <EventRow key={event.id} event={event} onSelect={selectPerson} />
                  ))}
                </div>
              )}
            </section>

            <section className="rail-section reseed-block">
              <label className="eyebrow" htmlFor="seed-input">
                另开一片河谷
              </label>
              <div className="seed-row">
                <input
                  id="seed-input"
                  className="seed-input"
                  value={seedInput}
                  onChange={(event) => setSeedInput(event.target.value)}
                  placeholder="留空则随机"
                  inputMode="numeric"
                  spellCheck={false}
                  autoComplete="off"
                />
                <button type="button" className="seed-button" onClick={() => void handleReset()} disabled={busy !== null}>
                  新生
                </button>
              </div>
              <p className="reseed-hint">换一个种子会重开 5,000 人的第一日；旧河谷被覆盖，不能回头。</p>
            </section>
          </div>
        </aside>

        <section className="viewport-panel" aria-label="三维河谷">
          <WorldView
            world={world}
            overview={state}
            selectedId={selectedId}
            onSelect={selectPerson}
            weather={weather}
            weatherSummary={state.weather ?? null}
            habitation={currentHabitation}
            selectedHouseId={selectedHouseId}
            onSelectHouse={selectHouse}
            focusRequest={mapFocus}
          />
          {running && (
            <div className="sim-running-pill" aria-live="polite">
              <span className="running-pulse" aria-hidden="true" />
              世界正在自己往前走
            </div>
          )}
          {busy === 'reset' && (
            <div className="coarse-overlay" aria-live="polite">
              <div className="coarse-card">
                <span className="coarse-spinner" aria-hidden="true" />
                正在重新展开一片河谷……
              </div>
            </div>
          )}
        </section>

        <aside className="right-rail panel" aria-label="观测档案">
          <div className="rail-body">
            <div className="rail-tabs" role="tablist" aria-label="右栏档案切换">
              <button
                type="button"
                role="tab"
                id="rail-tab-person"
                className={`rail-tab ${railView === 'person' ? 'is-active' : ''}`}
                aria-selected={railView === 'person'}
                aria-controls="rail-panel"
                onClick={() => setRailView('person')}
              >
                人物档案
              </button>
              <button
                type="button"
                role="tab"
                id="rail-tab-civic"
                className={`rail-tab ${railView === 'civic' ? 'is-active' : ''}`}
                aria-selected={railView === 'civic'}
                aria-controls="rail-panel"
                onClick={() => setRailView('civic')}
              >
                文明志
                <span className={`rail-tab-stage is-${civic.stage.stage}`}>{civic.stage.stage}</span>
              </button>
              <button
                type="button"
                role="tab"
                id="rail-tab-chronicle"
                className={`rail-tab ${railView === 'chronicle' ? 'is-active' : ''}`}
                aria-selected={railView === 'chronicle'}
                aria-controls="rail-panel"
                onClick={() => setRailView('chronicle')}
              >
                文明史
              </button>
              <button
                type="button"
                role="tab"
                id="rail-tab-progress"
                className={`rail-tab ${railView === 'progress' ? 'is-active' : ''}`}
                aria-selected={railView === 'progress'}
                aria-controls="rail-panel"
                onClick={() => setRailView('progress')}
              >
                世界进度
              </button>
              <button
                type="button"
                role="tab"
                id="rail-tab-habitation"
                className={`rail-tab ${railView === 'habitation' ? 'is-active' : ''}`}
                aria-selected={railView === 'habitation'}
                aria-controls="rail-panel"
                onClick={() => setRailView('habitation')}
              >
                人居
              </button>
            </div>
            <div
              className="rail-tab-content"
              id="rail-panel"
              role="tabpanel"
              aria-labelledby={
                railView === 'person'
                  ? 'rail-tab-person'
                  : railView === 'civic'
                    ? 'rail-tab-civic'
                    : railView === 'chronicle'
                      ? 'rail-tab-chronicle'
                      : railView === 'progress'
                        ? 'rail-tab-progress'
                        : 'rail-tab-habitation'
              }
            >
              {railView === 'person' ? (
                <PersonDossier
                  detail={activeDetail}
                  loading={detailLoading}
                  error={detailError}
                  onRetry={retrySelectedPerson}
                  onSelect={selectPerson}
                  onRandom={handleRandom}
                />
              ) : railView === 'civic' ? (
                <CivicDossier
                  civic={civic}
                  kinship={state.kinship}
                  focusSettlementId={civicFocusId}
                  revision={state.revision}
                  onSelectSettlement={setCivicFocusId}
                  onClearFocus={() => setCivicFocusId(null)}
                  onSelectPerson={selectPerson}
                />
              ) : railView === 'chronicle' ? (
                <CivilizationChronicle
                  revision={state.revision}
                  tick={state.tick}
                  onOpenRef={openChronicleRef}
                  canOpenRef={canOpenChronicleRef}
                />
              ) : railView === 'progress' ? (
                <WorldProgress
                  progress={state.progress}
                  summary={civic.summary}
                  stats={{ population: state.stats.population, settled: state.stats.settled }}
                  settlements={civic.settlements}
                  onOpenSettlement={openSettlementCivic}
                  onSelectRef={locateFromProgress}
                />
              ) : (
                <HabitationDossier
                  view={currentHabitation}
                  selectedHouseId={selectedHouseId}
                  onSelectHouse={selectHouse}
                  onSelectPerson={selectPerson}
                />
              )}
            </div>
          </div>
        </aside>
      </main>

      {toast && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="关闭提示">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
