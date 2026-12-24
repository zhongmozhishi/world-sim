#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 world-sim 首版资源基线，并可生成 Markdown 报告。

用法（在项目根目录）：
    python -X utf8 scripts/validate_resources.py
    python -X utf8 scripts/validate_resources.py --report data/resources/validation_report.md

只读 data/resources/resources.jsonl、data/resources/tech_resource_inputs.jsonl
和 data/knowledge/tech_tools.jsonl；不修改知识图谱或资源数据。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RESOURCE_DIR = ROOT / "data" / "resources"
DEFAULT_KNOWLEDGE = ROOT / "data" / "knowledge" / "tech_tools.jsonl"
SCHEMA_VERSION = "0.1"

RESOURCE_FIELDS = [
    "id", "name", "category", "category_zh", "unit", "renewability",
    "renewal_note", "occurrence", "spatial_form", "world_hint", "notes",
    "schema_version",
]
MAP_FIELDS = [
    "tech_id", "tech_name", "domain", "inputs", "outputs", "note",
    "has_direct_resource_inputs", "schema_version",
]
INPUT_FIELDS = ["resource_id", "resource_name", "role", "necessity", "note"]

CATEGORY_ZH = {
    "land_water_condition": "土地/水域条件",
    "ambient_energy": "环境能量流",
    "natural_renewable": "天然可再生生物资源",
    "natural_nonrenewable": "天然不可再生矿藏与化石能源",
    "managed_bio": "驯化/栽培生物资源",
    "derived_intermediate": "中间材料/加工品/能源载体",
}
RENEWABILITY = {"derived", "stock_renewable", "stock_nonrenewable", "condition", "flow"}
SPATIAL_FORMS = {
    "库存/加工品", "矿脉/矿床", "生态种群/林分", "农牧地块", "地块", "水域",
    "流量场", "场地/设施", "全球介质",
}
ROLES = {"material", "tool_material", "energy", "auxiliary", "condition"}
ROLE_ZH = {
    "material": "原材料", "tool_material": "工具/设施材料", "energy": "能源",
    "auxiliary": "辅料/助剂", "condition": "土地/水/环境条件",
}
NECESSITY = {"core", "common", "optional", "uncertain"}
NECESSITY_ZH = {
    "core": "核心/必要", "common": "常见", "optional": "可选/替代", "uncertain": "不确定",
}


def load_jsonl(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open("r", encoding="utf-8") as fh:
        for lineno, line in enumerate(fh, 1):
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as exc:
                raise SystemExit(f"{path}:{lineno}: JSON 解析失败：{exc}") from exc
            if not isinstance(obj, dict):
                raise SystemExit(f"{path}:{lineno}: 每行应为 JSON object")
            rows.append(obj)
    return rows


def nonempty_str(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    ap = argparse.ArgumentParser(description="校验资源目录与技术—资源需求映射")
    ap.add_argument("--resources-dir", type=Path, default=DEFAULT_RESOURCE_DIR)
    ap.add_argument("--knowledge", type=Path, default=DEFAULT_KNOWLEDGE)
    ap.add_argument("--report", type=Path, default=None, help="写入 Markdown 报告路径")
    args = ap.parse_args()

    res_path = args.resources_dir / "resources.jsonl"
    map_path = args.resources_dir / "tech_resource_inputs.jsonl"
    resources = load_jsonl(res_path)
    mappings = load_jsonl(map_path)
    techs = load_jsonl(args.knowledge)

    checks: list[dict] = []
    errors: list[str] = []

    def check(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail})
        if not ok:
            errors.append(f"{name}：{detail}")

    # ---------- 资源目录 ----------
    r_bad_cols = [r.get("id") for r in resources if set(r) != set(RESOURCE_FIELDS)]
    check("资源记录列集合一致", not r_bad_cols,
          f"{len(resources)} 条，字段为 {', '.join(RESOURCE_FIELDS)}" if not r_bad_cols
          else f"异常行：{r_bad_cols[:10]}")
    r_empty = [(r.get("id"), f) for r in resources for f in RESOURCE_FIELDS
               if not nonempty_str(r.get(f))]
    check("资源无空字段/空名", not r_empty,
          "全部字段非空字符串" if not r_empty else f"空值：{r_empty[:10]}")
    r_ids = [r.get("id") for r in resources]
    r_dupes = sorted(k for k, n in Counter(r_ids).items() if n > 1)
    check("资源 ID 唯一", not r_dupes, f"{len(set(r_ids))} 个不同 ID" if not r_dupes else f"重复：{r_dupes}")
    r_bad_id = [x for x in r_ids if not re.fullmatch(r"R\d{4}", str(x))]
    check("资源 ID 格式为 R####", not r_bad_id,
          f"全部符合，共 {len(set(r_ids))} 个" if not r_bad_id else f"异常：{r_bad_id[:10]}")
    r_names = [r.get("name") for r in resources]
    dup_names = sorted(k for k, n in Counter(r_names).items() if n > 1)
    check("资源名称不重复", not dup_names, f"重名：{dup_names}" if dup_names else f"{len(set(r_names))} 个名称")
    r_bad_cat = [r.get("id") for r in resources if r.get("category") not in CATEGORY_ZH]
    check("类别枚举合法", not r_bad_cat, "6 类" if not r_bad_cat else f"异常：{r_bad_cat[:10]}")
    r_bad_cat_zh = [r.get("id") for r in resources
                    if r.get("category") in CATEGORY_ZH
                    and r.get("category_zh") != CATEGORY_ZH[r["category"]]]
    check("category 与 category_zh 一致", not r_bad_cat_zh,
          f"异常：{r_bad_cat_zh[:10]}" if r_bad_cat_zh else "一致")
    r_bad_renew = [r.get("id") for r in resources if r.get("renewability") not in RENEWABILITY]
    check("renewability 枚举合法", not r_bad_renew,
          f"异常：{r_bad_renew[:10]}" if r_bad_renew else f"{len(RENEWABILITY)} 种")
    r_bad_spatial = [r.get("id") for r in resources if r.get("spatial_form") not in SPATIAL_FORMS]
    check("spatial_form 枚举合法", not r_bad_spatial,
          f"异常：{r_bad_spatial[:10]}" if r_bad_spatial else f"{len(SPATIAL_FORMS)} 种")
    r_bad_ver = [r.get("id") for r in resources if r.get("schema_version") != SCHEMA_VERSION]
    check("资源 schema_version 一致", not r_bad_ver,
          f"异常：{r_bad_ver[:10]}" if r_bad_ver else SCHEMA_VERSION)
    check("资源非空", bool(resources), f"{len(resources)} 条")

    res_by_id = {r.get("id"): r for r in resources}

    # ---------- 技术—资源需求映射 ----------
    m_bad_cols = [m.get("tech_id") for m in mappings if set(m) != set(MAP_FIELDS)]
    check("技术映射记录列集合一致", not m_bad_cols,
          f"{len(mappings)} 条，字段为 {', '.join(MAP_FIELDS)}" if not m_bad_cols
          else f"异常行：{m_bad_cols[:10]}")
    m_ids = [m.get("tech_id") for m in mappings]
    m_id_counts = Counter(m_ids)
    m_dupes = sorted(k for k, n in m_id_counts.items() if n > 1)
    check("每行一个 tech_id（不重复）", not m_dupes,
          f"{len(set(m_ids))} 个不同 tech_id" if not m_dupes else f"重复：{m_dupes[:10]}")

    tech_by_id = {t.get("id"): t for t in techs}
    knowledge_ids = set(tech_by_id)
    mapped_ids = set(m_ids)
    missing = sorted(knowledge_ids - mapped_ids)
    unknown = sorted(mapped_ids - knowledge_ids)
    check("技术映射覆盖全部知识节点", not missing and len(mapped_ids) == len(knowledge_ids),
          f"{len(mapped_ids & knowledge_ids)}/{len(knowledge_ids)}" +
          (f"；缺失 {missing[:10]}" if missing else ""))
    check("映射中没有未知 tech_id", not unknown, f"未知：{unknown[:10]}" if unknown else "0 个")

    m_bad_meta = [m.get("tech_id") for m in mappings
                  if m.get("tech_id") in tech_by_id and
                  (m.get("tech_name") != tech_by_id[m["tech_id"]].get("name") or
                   m.get("domain") != tech_by_id[m["tech_id"]].get("domain"))]
    check("tech_name/domain 与知识节点一致", not m_bad_meta,
          f"异常：{m_bad_meta[:10]}" if m_bad_meta else "一致")
    m_bad_ver = [m.get("tech_id") for m in mappings if m.get("schema_version") != SCHEMA_VERSION]
    check("映射 schema_version 一致", not m_bad_ver,
          f"异常：{m_bad_ver[:10]}" if m_bad_ver else SCHEMA_VERSION)
    m_bad_note = [m.get("tech_id") for m in mappings if not nonempty_str(m.get("note"))]
    check("映射行 note 非空", not m_bad_note,
          f"异常：{m_bad_note[:10]}" if m_bad_note else f"{len(mappings)} 条")

    bad_inputs_structure: list[str] = []
    missing_refs: list[str] = []
    mismatched_names: list[str] = []
    bad_roles: list[str] = []
    bad_necessity: list[str] = []
    bad_input_notes: list[str] = []
    dup_inputs: list[str] = []
    empty_inputs: list[str] = []
    bad_flag: list[str] = []
    bad_outputs: list[str] = []
    all_inputs: list[dict] = []
    used_resources: set[str] = set()

    for m in mappings:
        tid = m.get("tech_id")
        inputs = m.get("inputs")
        if not isinstance(inputs, list):
            bad_inputs_structure.append(str(tid))
            continue
        if not inputs:
            empty_inputs.append(str(tid))
        if m.get("has_direct_resource_inputs") is not bool(inputs):
            bad_flag.append(str(tid))
        outputs = m.get("outputs")
        if not isinstance(outputs, list) or any(not nonempty_str(x) for x in outputs):
            bad_outputs.append(str(tid))
        seen_for_tech: set[str] = set()
        for inp in inputs:
            if not isinstance(inp, dict) or set(inp) != set(INPUT_FIELDS):
                bad_inputs_structure.append(str(tid))
                continue
            all_inputs.append(inp)
            rid = inp.get("resource_id")
            if rid in seen_for_tech:
                dup_inputs.append(f"{tid}:{rid}")
            seen_for_tech.add(rid)
            if rid not in res_by_id:
                missing_refs.append(f"{tid}:{rid}")
            else:
                used_resources.add(rid)
                if inp.get("resource_name") != res_by_id[rid].get("name"):
                    mismatched_names.append(f"{tid}:{rid}")
            if inp.get("role") not in ROLES:
                bad_roles.append(f"{tid}:{rid}:{inp.get('role')}")
            if inp.get("necessity") not in NECESSITY:
                bad_necessity.append(f"{tid}:{rid}:{inp.get('necessity')}")
            if not nonempty_str(inp.get("note")):
                bad_input_notes.append(f"{tid}:{rid}")

    check("inputs 结构为合法数组且每项键一致", not bad_inputs_structure,
          f"异常：{bad_inputs_structure[:10]}" if bad_inputs_structure else
          f"{len(all_inputs)} 个 input 条目")
    check("所有引用的 resource_id 均存在", not missing_refs,
          f"悬空引用：{missing_refs[:10]}" if missing_refs else "0 个悬空引用")
    check("input.resource_name 与资源目录一致", not mismatched_names,
          f"不一致：{mismatched_names[:10]}" if mismatched_names else "一致")
    check("role 枚举合法", not bad_roles,
          f"异常：{bad_roles[:10]}" if bad_roles else f"{len(ROLES)} 种")
    check("necessity 枚举合法", not bad_necessity,
          f"异常：{bad_necessity[:10]}" if bad_necessity else f"{len(NECESSITY)} 种")
    check("每个 input 的 note 非空", not bad_input_notes,
          f"异常：{bad_input_notes[:10]}" if bad_input_notes else f"{len(all_inputs)} 条")
    check("同一 tech 内无重复 resource_id", not dup_inputs,
          f"重复：{dup_inputs[:10]}" if dup_inputs else "0 个重复")
    check("has_direct_resource_inputs 与 inputs 一致", not bad_flag,
          f"不一致：{bad_flag[:10]}" if bad_flag else "一致")
    check("outputs 为字符串数组（允许空数组）", not bad_outputs,
          f"异常：{bad_outputs[:10]}" if bad_outputs else "格式合法")

    ok = not errors
    n_res = len(resources)
    n_tech = len(knowledge_ids)
    n_maps = len(mappings)
    n_with = sum(1 for m in mappings if isinstance(m.get("inputs"), list) and m["inputs"])
    n_empty = n_maps - n_with
    n_inputs = len(all_inputs)
    avg_all = n_inputs / n_maps if n_maps else 0.0
    avg_nonempty = n_inputs / n_with if n_with else 0.0
    core_counts = Counter(i["necessity"] for i in all_inputs)
    role_counts = Counter(i["role"] for i in all_inputs)
    avg_core = core_counts["core"] / n_maps if n_maps else 0.0
    avg_core_common = (core_counts["core"] + core_counts["common"]) / n_maps if n_maps else 0.0
    len_counts = Counter(len(m.get("inputs", [])) for m in mappings if isinstance(m.get("inputs"), list))
    max_len = max(len_counts) if len_counts else 0
    min_nonempty = min((n for n in len_counts if n > 0), default=0)
    max_techs = [f'{m.get("tech_id")} {m.get("tech_name")}' for m in mappings if len(m.get("inputs", [])) == max_len]
    min_techs = [f'{m.get("tech_id")} {m.get("tech_name")}' for m in mappings
                 if len(m.get("inputs", [])) == min_nonempty]
    unused = [r for r in resources if r.get("id") not in used_resources]
    uncertain = [(m.get("tech_id"), m.get("tech_name"), i.get("resource_id"), i.get("resource_name"))
                 for m in mappings for i in m.get("inputs", []) if i.get("necessity") == "uncertain"]
    no_inputs = [(m.get("tech_id"), m.get("tech_name"), m.get("domain")) for m in mappings if not m.get("inputs")]
    cat_counts = Counter(r.get("category") for r in resources)
    renew_counts = Counter(r.get("renewability") for r in resources)
    spatial_counts = Counter(r.get("spatial_form") for r in resources)

    # ---------- 控制台摘要 ----------
    print("资源基线校验：" + ("PASS" if ok else "FAIL"))
    print(f"  resources={n_res}  categories={len(cat_counts)}  tech_rows={n_maps}/{n_tech}")
    print(f"  inputs={n_inputs}  with_inputs={n_with}  no_direct_inputs={n_empty}  avg={avg_all:.2f}")
    print(f"  referenced_resources={len(used_resources)}/{n_res}  dangling_refs={len(missing_refs)}")
    for c in checks:
        if not c["ok"]:
            print(f"  FAIL {c['name']}: {c['detail']}")
    print(f"  checks={sum(1 for c in checks if c['ok'])}/{len(checks)} passed")

    # ---------- Markdown 报告 ----------
    if args.report is not None:
        L: list[str] = []
        add = L.append
        add("# 资源基线校验报告（首版）")
        add("")
        add("> 由 `scripts/validate_resources.py` 生成；数据只读。重跑：")
        add("> `python -X utf8 scripts/validate_resources.py --report data/resources/validation_report.md`")
        add("")
        add("## 结论")
        add("")
        add(f"**{'全部通过' if ok else '存在失败项'}**：{sum(1 for c in checks if c['ok'])}/{len(checks)} 项检查通过。")
        add("")
        add(f"- 资源目录 **{n_res}** 条，**{len(cat_counts)}** 个类别；资源 ID 唯一、无空名/空字段。")
        add(f"- 技术—资源映射 **{n_maps}** 行；对 `data/knowledge/tech_tools.jsonl` 的覆盖为 **{len(mapped_ids & knowledge_ids)}/{n_tech}**，缺失 {len(missing)}，未知 ID {len(unknown)}，悬空资源引用 {len(missing_refs)}。")
        add(f"- 共 **{n_inputs}** 个资源投入条目；{n_with} 个 tech 有至少一个物质/能量/土地条件条目，{n_empty} 个 tech 标为无直接物质资源投入。")
        add(f"- 平均每个 tech **{avg_all:.2f}** 个条目（按全部 {n_maps} 行）；有投入的 tech 平均 {avg_nonempty:.2f} 个。平均 `core` {avg_core:.2f} 个、`core`+`common` {avg_core_common:.2f} 个。")
        add("")
        add("## 检查结果")
        add("")
        add("| # | 检查项 | 结果 | 观测 |")
        add("|---:|---|:---:|---|")
        for i, c in enumerate(checks, 1):
            detail = str(c["detail"]).replace("|", "\\|").replace("\n", " ")
            add(f"| {i} | {c['name']} | {'通过' if c['ok'] else '失败'} | {detail} |")
        add("")
        if errors:
            add("### 失败明细")
            add("")
            for e in errors:
                add(f"- {e}")
            add("")
        add("## 资源统计")
        add("")
        add("### 类别")
        add("")
        add("| category | category_zh | 资源数 |")
        add("|---|---|---:|")
        for k, v in sorted(cat_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            add(f"| `{k}` | {CATEGORY_ZH.get(k, '?')} | {v} |")
        add("")
        add("### 可再生性（renewability）")
        add("")
        add("| 值 | 含义提示 | 资源数 |")
        add("|---|---|---:|")
        renew_hint = {
            "derived": "加工品/中间材料，本身不适用天然再生",
            "stock_renewable": "存量可耗竭、可再生（需时间/生态过程）",
            "stock_nonrenewable": "存量不可再生（矿产/化石能源）",
            "condition": "地块/土地条件，不是库存",
            "flow": "流量型能源/介质",
        }
        for k, v in sorted(renew_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            add(f"| `{k}` | {renew_hint.get(k, '?')} | {v} |")
        add("")
        add("### 空间形态（spatial_form）")
        add("")
        add("| 值 | 资源数 |")
        add("|---|---:|")
        for k, v in sorted(spatial_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            add(f"| {k} | {v} |")
        add("")
        add("## 技术—资源需求统计")
        add("")
        add("### role 与 necessity")
        add("")
        add("| role | 中文提示 | 条目数 |")
        add("|---|---|---:|")
        for k, v in sorted(role_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            add(f"| `{k}` | {ROLE_ZH.get(k, '?')} | {v} |")
        add("")
        add("| necessity | 中文提示 | 条目数 |")
        add("|---|---|---:|")
        for k in ["core", "common", "optional", "uncertain"]:
            add(f"| `{k}` | {NECESSITY_ZH[k]} | {core_counts.get(k, 0)} |")
        add("")
        add(f"- 每个 tech 的 inputs 条数：最少 {min_nonempty}（非空行；如 {', '.join(min_techs[:8])}{' 等' if len(min_techs) > 8 else ''}），最多 {max_len}（{', '.join(max_techs)}）。")
        add("- 条数分布：" + "，".join(f"{k} 条 → {v} 个" for k, v in sorted(len_counts.items())) + "。")
        add(f"- 被至少一个 input 引用的资源：{len(used_resources)}/{n_res}；未被引用的资源 {len(unused)} 个（见下）。")
        add("")
        add("### 无直接物质资源投入的 tech（" + str(len(no_inputs)) + " 个）")
        add("")
        add("这些行的 `inputs` 为 `[]`、`has_direct_resource_inputs=false`；主要是制度、组织、知识、软件/信息流程等，**不表示这些技术不需要知识、社会条件或基础设施**。")
        add("")
        by_domain: dict[str, list[str]] = defaultdict(list)
        for tid, name, domain in no_inputs:
            by_domain[str(domain)].append(f"{tid} {name}")
        for domain, items in sorted(by_domain.items(), key=lambda kv: (-len(kv[1]), kv[0])):
            add(f"- **{domain}**（{len(items)}）：" + "；".join(items))
        add("")
        add("### 未被任何 input 引用的资源（" + str(len(unused)) + " 个）")
        add("")
        add("未被引用 ≠ 错误：部分可作为地形/世界生成层条件、科技直接产出的上游/中间品，或留待后续扩展。")
        add("")
        if unused:
            add("| ID | 名称 | 类别 | 空间形态 |")
            add("|---|---|---|---|")
            for r in unused:
                add(f"| {r.get('id')} | {r.get('name')} | `{r.get('category')}` | {r.get('spatial_form')} |")
        add("")
        add("### 标为 uncertain 的投入（" + str(len(uncertain)) + " 条）")
        add("")
        add("这些条目是首版中特意保留的不确定/近似上游，不应被当作已证实的原料关系。")
        add("")
        if uncertain:
            add("| tech | 名称 | 资源 | 名称 |")
            add("|---|---|---|---|")
            for tid, tname, rid, rname in uncertain:
                add(f"| {tid} | {tname} | {rid} | {rname} |")
        add("")
        add("## 解释边界")
        add("")
        add("- 这是**首版生产资料常识整理**，不是经过严谨考证的史实数据库；没有标定产量、储量、单耗、再生速度、成本或年代阈值。`unit` 只是后续建模建议的计量口径，不能当作已有定量参数。")
        add("- `necessity` 是编辑判断：`core` 表示该条目下最不可省的物质/能量/条件，不等于所有路线都必需，更不代表已证明的充分条件。`optional` 是替代或附加；`uncertain` 是明确存疑。")
        add("- 映射的 `inputs` 是技术—工具节点的资源侧视图，**不是科技前置树**；前置关系仍在 `data/knowledge/graph.json`。条目也混合了直接投入与上游代理（如 `derived_intermediate` 氧化铝、钢），用于给模拟提供资源依赖，不是严格的物料清单/BOM，不能做质量平衡。")
        add("- `outputs` 是人类可读的代表性产出，并非规范化 resource_id；加工品→资源、资源→资源的生产配方仍待世界运行层设计。")
        add("- 未引用资源、无 inputs 的 tech 均不自动构成数据错误；本脚本只检查结构、枚举、引用、覆盖和统计，**不验证历史事实**。")
        add("")
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text("\n".join(L) + "\n", encoding="utf-8")
        print(f"  report written: {args.report}")

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
