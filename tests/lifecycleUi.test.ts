import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  PersonGeneticsView,
  PersonLifecycleView,
  PersonNowView
} from '../src/core/contracts.js';
import { LifecycleStats } from '../web/App.js';
import { PersonNowDossier } from '../web/PersonNowDossier.js';

/** 足够渲染「此刻」页签的最小投影；不依赖模拟核心，也不读取任何真实人物。 */
function makeNow(overrides: Partial<PersonNowView> = {}): PersonNowView {
  return {
    tick: 720,
    timeLabel: '第 1 年 · 第 30 天 12:00',
    alive: true,
    stateLabel: '定居',
    settled: true,
    cell: 42,
    x: 1.5,
    z: 2.5,
    biome: '河谷',
    elevationMeters: 12,
    annualTemperatureC: 16.5,
    annualPrecipitationMm: 800,
    climate: null,
    home: null,
    householdId: null,
    householdName: null,
    isHead: false,
    bondId: null,
    carryingFood: 0,
    outfit: null,
    personal: { carryingFood: 0, outfit: null },
    vitals: { satiety: 70, thirst: 70, health: 80 },
    hourly: { hungerLoss: 1, thirstLoss: 1, coldLoss: 0 },
    critical: { hungry: false, thirsty: false, cold: false },
    household: null,
    activeAfflictions: [],
    tags: [],
    ...overrides
  };
}

function makeLifecycle(overrides: Partial<PersonLifecycleView> = {}): PersonLifecycleView {
  return {
    partner: {
      id: 'P-0002',
      name: '阿禾',
      alive: true,
      pairedTick: 120,
      pairedLabel: '第 1 年 · 第 5 天'
    },
    pregnancy: {
      conceivedTick: 600,
      dueTick: 6900,
      conceivedLabel: '第 1 年 · 第 25 天',
      dueLabel: '第 1 年 · 第 287 天',
      remainingHours: 258,
      otherParentId: 'P-0002',
      otherParentName: '阿禾'
    },
    children: [
      {
        id: 'P-0003',
        name: '小满',
        sex: 'f',
        alive: true,
        birthTick: 100,
        birthLabel: '第 1 年 · 第 4 天',
        ageYears: 1.8
      },
      {
        id: 'P-0004',
        name: '谷生',
        sex: 'm',
        alive: false,
        birthTick: 400,
        birthLabel: '第 1 年 · 第 12 天',
        ageYears: 2
      }
    ],
    parents: [
      { id: 'P-0005', name: '阿桑', kind: 'mother', alive: true },
      { id: 'P-0006', name: '石川', kind: 'father', alive: false }
    ],
    ...overrides
  };
}

/** 去掉 React SSR 的注释分隔符与标签，把可见文案压成一行便于做语义断言。 */
function plain(markup: string): string {
  return markup
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('lifecycle read-only UI', () => {
  it('omits the births/pregnancies/pairs row for old snapshots and prints all three for new ones', () => {
    const old = renderToStaticMarkup(createElement(LifecycleStats, {}));
    expect(old).toBe('');

    const full = renderToStaticMarkup(
      createElement(LifecycleStats, { births: 1234, pregnancies: 17, pairs: 154 })
    );
    expect(full).toContain('stat-strip stat-strip-triple lifecycle-strip');
    expect(plain(full)).toContain(
      '新生 1,234 这一局里出生 妊娠 17 此刻怀着孩子 伴侣 154 此刻在世的伴侣对'
    );

    const zero = plain(
      renderToStaticMarkup(createElement(LifecycleStats, { births: 0, pregnancies: 0, pairs: 0 }))
    );
    expect(zero).toContain('新生 0 这一局里出生 妊娠 0 此刻怀着孩子 伴侣 0 此刻在世的伴侣对');

    const partial = plain(
      renderToStaticMarkup(createElement(LifecycleStats, { pregnancies: 3 }))
    );
    expect(partial).toContain('新生 — 这一局里出生');
    expect(partial).toContain('妊娠 3 此刻怀着孩子');
    expect(partial).toContain('伴侣 — 此刻在世的伴侣对');
  });

  it('shows the whole family block without throwing when an old snapshot has no lifecycle', () => {
    const markup = renderToStaticMarkup(
      createElement(PersonNowDossier, { now: makeNow(), sex: 'f' })
    );
    const text = plain(markup);
    expect(text).toContain('家与新生');
    expect(text).toContain('没有「家与新生」记录的旧版快照');
    expect(text).toContain('此刻所在');
    expect(markup).not.toContain('family-row');
    expect(markup).not.toContain('family-link');

    const noNow = renderToStaticMarkup(createElement(PersonNowDossier, { now: undefined }));
    expect(plain(noNow)).toContain('没有「此刻」投影的旧版快照');
  });

  it('renders partner, ongoing pregnancy, children and parents from lifecycle', () => {
    const markup = renderToStaticMarkup(
      createElement(PersonNowDossier, {
        now: makeNow(),
        lifecycle: makeLifecycle(),
        sex: 'f',
        onSelectPerson: () => {}
      })
    );
    const text = plain(markup);

    // 伴侣：runtime 婚配的成对时刻来自 pairedLabel，不写成「开局已有」。
    expect(text).toContain('伴侣 阿禾 自 第 1 年 · 第 5 天 起为伴侣');
    expect(text).not.toContain('开局已有伴侣');

    // 妊娠：自 / 预产 / 剩余小时与另一亲本。
    expect(text).toContain(
      '正在妊娠 · 自 第 1 年 · 第 25 天 起 · 预产 第 1 年 · 第 287 天 · 还剩 258 小时'
    );
    expect(text).toMatch(/另一亲本：\s*阿禾/);

    // 子女：在世/已故、约 N 岁、出生时刻。
    expect(text).toContain('小满 在世 约 1.8 岁 · 出生 第 1 年 · 第 4 天');
    expect(text).toContain('谷生 已故 约 2 岁 · 出生 第 1 年 · 第 12 天');

    // 父母：母亲/父亲、姓名、在世/已故。
    expect(text).toContain('母亲 阿桑 在世');
    expect(text).toContain('父亲 石川 已故');

    // 传入 onSelectPerson 时，亲属姓名渲染为可点的按钮并带上人物 id 标题。
    expect(markup).toContain('class="family-link"');
    expect(markup).toContain('title="查看 阿禾 的人物档案"');
    expect(markup).toContain('title="查看 小满 的人物档案"');
    expect(markup).toContain('title="查看 石川 的人物档案"');
    // 阿禾出现两次（伴侣 + 另一亲本），小满、谷生、阿桑、石川各一次。
    expect((markup.match(/class="family-link"/g) ?? []).length).toBe(6);
  });

  it('renders plain names when no person-selection callback is supplied', () => {
    const markup = renderToStaticMarkup(
      createElement(PersonNowDossier, {
        now: makeNow(),
        lifecycle: makeLifecycle(),
        sex: 'f'
      })
    );
    const text = plain(markup);
    expect(text).toContain('伴侣 阿禾');
    expect(markup).not.toContain('family-link');
    expect(markup).toContain('class="family-name"');
  });

  it('marks a dead partner and uses the start-of-game wording when pairedLabel is null', () => {
    const lifecycle = makeLifecycle({
      partner: {
        id: 'P-0009',
        name: '旧伴',
        alive: false,
        pairedTick: null,
        pairedLabel: null
      }
    });
    const text = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, { now: makeNow(), lifecycle, sex: 'f' })
      )
    );
    expect(text).toContain('旧伴 已故 开局已有伴侣 · 成对时刻无记录');
  });

  it('shows an explicit female not-pregnant state but never tells a man he is not pregnant', () => {
    const empty = makeLifecycle({ partner: null, pregnancy: null, children: [], parents: [] });

    const female = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, { now: makeNow(), lifecycle: empty, sex: 'f' })
      )
    );
    expect(female).toContain('尚未有伴侣');
    expect(female).toContain('此刻没有妊娠');
    expect(female).toContain('还没有子女记录');
    expect(female).toContain('没有父母的记录');

    const maleMarkup = renderToStaticMarkup(
      createElement(PersonNowDossier, { now: makeNow(), lifecycle: empty, sex: 'm' })
    );
    const male = plain(maleMarkup);
    expect(male).toContain('伴侣 尚未有伴侣');
    expect(male).not.toContain('妊娠');
    expect(male).toContain('还没有子女记录');
    expect(male).toContain('没有父母的记录');
  });

  it('keeps a stale pregnancy out of the ongoing state once the person is dead', () => {
    const text = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, {
          now: makeNow({ alive: false }),
          lifecycle: makeLifecycle(),
          sex: 'f'
        })
      )
    );
    expect(text).toContain('已故，不再把妊娠记为进行中');
    expect(text).not.toContain('正在妊娠');
    expect(text).not.toContain('还剩');
    expect(text).not.toContain('此刻没有妊娠');
  });

  it('renders fractional remaining hours with one decimal and whole hours without a trailing .0', () => {
    const fractional = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, {
          now: makeNow(),
          lifecycle: makeLifecycle({
            pregnancy: {
              ...makeLifecycle().pregnancy!,
              remainingHours: 12.34
            }
          }),
          sex: 'f'
        })
      )
    );
    expect(fractional).toContain('还剩 12.3 小时');

    const whole = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, {
          now: makeNow(),
          lifecycle: makeLifecycle({
            pregnancy: {
              ...makeLifecycle().pregnancy!,
              remainingHours: 11.96
            }
          }),
          sex: 'f'
        })
      )
    );
    expect(whole).toContain('还剩 12 小时');
  });
});

describe('第五阶段只读档案：生息账本、婚礼与遗传读法', () => {
  it('adds the five counters as a separate strip, and still hides for an empty old snapshot', () => {
    expect(renderToStaticMarkup(createElement(LifecycleStats, {}))).toBe('');
    const markup = renderToStaticMarkup(
      createElement(LifecycleStats, {
        weddings: 30,
        maternalDeaths: 1,
        infantDeaths: 2,
        multipleBirths: 3,
        infertile: 4
      })
    );
    expect(markup).toContain('stat-strip-five lifecycle-strip lifecycle-strip-ledger');
    expect(markup).not.toContain('stat-strip-triple');
    const text = plain(markup);
    expect(text).toContain(
      '婚礼 30 已举行场次 难产 1 因难产离世 幼殇 2 未满一岁离世 多胎 3 双胎或三胎的胎次 不孕 4 在册的活人'
    );
  });

  it('renders wedding, infertility, caregiver, multiple-birth origin and twin pregnancy', () => {
    const lifecycle = makeLifecycle({
      wedding: {
        tick: 360,
        tickLabel: '第 1 年 · 第 15 天',
        witnesses: 4,
        feastGrain: 1,
        spouseId: 'P-0002',
        spouseName: '阿禾'
      },
      infertility: { sinceTick: 360, sinceLabel: '第 1 年 · 第 15 天', cause: '产后' },
      caregiver: { id: 'P-0005', name: '阿桑', relation: '母亲', alive: true },
      multipleBirth: { groupId: 'F:100:7', count: 2, index: 1 },
      pregnancy: { ...makeLifecycle().pregnancy!, fetalCount: 2 }
    });
    const markup = renderToStaticMarkup(
      createElement(PersonNowDossier, {
        now: makeNow(),
        lifecycle,
        sex: 'f',
        onSelectPerson: () => {}
      })
    );
    const text = plain(markup);
    expect(text).toContain('婚礼 已举行 · 第 1 年 · 第 15 天 · 见证 4 人 · 喜粮 1 份');
    expect(text).toMatch(/与之成礼：\s*阿禾/);
    expect(text).toContain('不孕 产后 · 自 第 1 年 · 第 15 天 起');
    expect(text).toContain('照护人 阿桑 在世 母亲照看 · 只记活到 6 岁前的照护关系');
    expect(text).toContain('多胎出身 同一胎第 1 个 · 共 2 胎');
    expect(text).toContain('双胎（2 胎）');
    // 旧世系列表仍然存在：阿禾是伴侣、另一亲本与婚礼对象，共出现三次，均可点击。
    expect((markup.match(/title="查看 阿禾 的人物档案"/g) ?? []).length).toBe(3);
  });

  it('uses null/empty wording for a new record without inventing a spouse, illness or caregiver', () => {
    const lifecycle = makeLifecycle({
      partner: null,
      pregnancy: null,
      children: [],
      parents: [],
      wedding: null,
      infertility: null,
      caregiver: null,
      multipleBirth: null
    });
    const text = plain(
      renderToStaticMarkup(
        createElement(PersonNowDossier, {
          now: makeNow(),
          lifecycle,
          sex: 'f',
          tags: [{ id: 'condition:neglect', label: '无人照护', category: 'condition', detail: '无监护成人' }]
        })
      )
    );
    expect(text).toContain('婚礼 没有婚礼记录');
    expect(text).toContain('不孕 没有不孕记录');
    expect(text).toContain('照护人 没有可照护的活着的亲人，正独自挨着');
    expect(text).not.toContain('寒脉症');
  });

  it('renders explicit loci, conditions, traits, modifiers and infertility without writing back', () => {
    const genetics: PersonGeneticsView = {
      tick: 720,
      loci: [
        {
          key: 'cold',
          label: '寒脉症',
          kind: 'condition',
          genotypeLabel: '变异等位、变异等位（纯合）',
          status: 'affected',
          statusLabel: '患病',
          description: '纯合时受寒损伤 ×1.8，是隐性病。'
        },
        {
          key: 'fecund',
          label: '多育',
          kind: 'trait',
          genotypeLabel: '变异等位、常用等位',
          status: 'minor',
          statusLabel: '一份变异等位',
          description: '每份变异等位受孕概率 ×1.1。'
        }
      ],
      conditions: [{ key: 'cold', label: '寒脉症', kind: 'affected' }],
      traits: [{ key: 'fecund', label: '多育', copies: 1, description: '受孕概率更高' }],
      modifiers: {
        coldLossMultiplier: 1.8,
        foodLossMultiplier: 1,
        thirstLossMultiplier: 1,
        recoveryMultiplier: 1,
        conceptionMultiplier: 1.1,
        multipleBirthBonus: 0.018
      },
      infertility: { cause: '先天', sinceTick: 0, sinceLabel: '第 1 年 · 第 1 天' }
    };
    const markup = renderToStaticMarkup(
      createElement(PersonNowDossier, { now: makeNow(), genetics, lifecycle: makeLifecycle(), sex: 'f' })
    );
    const text = plain(markup);
    expect(text).toContain('遗传与生育 七个双等位位点 · 只读');
    expect(text).toContain('寒脉症 · 患病');
    expect(text).toContain('多育 · 1 份变异等位');
    expect(text).toContain('寒脉症 患病 变异等位、变异等位（纯合） 纯合时受寒损伤 ×1.8，是隐性病。');
    expect(text).toContain('受寒损伤 ×1.800');
    expect(text).toContain('受孕 ×1.100');
    expect(text).toContain('多胎加成 +0.018');
    expect(text).toContain('不孕：先天 · 自 第 1 年 · 第 1 天 起');

    const oldText = plain(
      renderToStaticMarkup(createElement(PersonNowDossier, { now: makeNow(), lifecycle: makeLifecycle(), sex: 'f' }))
    );
    expect(oldText).toContain('这份档案来自没有遗传记录的旧版快照。');
    expect(oldText).not.toContain('寒脉症');
  });
});
