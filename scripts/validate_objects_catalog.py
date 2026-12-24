# -*- coding: utf-8 -*-
"""只读校验 data/objects 设计数据；默认不写任何文件。

用法：
  python -X utf8 scripts/validate_objects_catalog.py                 # 纯只读
  python -X utf8 scripts/validate_objects_catalog.py --report PATH  # 可选写入报告
通过标准：硬错误（断链、重复 ID、空必填字段、非法引用等）为 0。
资源候选、技术泛称、尚未入目录的实体是“已知 TODO”，不伪装成最终联结，也不计为硬错误。
"""
from __future__ import annotations

import argparse
import collections
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "objects"
REPORT = DATA / "validation_report.md"
ap = argparse.ArgumentParser(description="只读校验物件目录设计数据；默认不写盘")
ap.add_argument("--report", type=Path, default=None, help="可选写入 Markdown 报告的路径")
ap.add_argument("--no-report", action="store_true", help="即使给了 --report 也不写报告")
args = ap.parse_args()
KNOW = ROOT / "data" / "knowledge"
RES = ROOT / "data" / "resources"
sys.path.insert(0, str(ROOT / "scripts"))
from objects_catalog_src.taxonomy import KIND_VOCAB, PORTABILITY_VOCAB, SCOPE_VOCAB  # noqa: E402

errors: list[str] = []
warnings: list[str] = []
checks: list[tuple[str, bool, str]] = []


def err(msg: str) -> None:
    errors.append(msg)


def check(name: str, ok: bool, detail: str = "") -> None:
    checks.append((name, bool(ok), detail))
    if not ok:
        err(f"{name}：{detail}")


def load(path: Path):
    try:
        with path.open("r", encoding="utf-8") as f:
            text = f.read()
        if path.suffix == ".jsonl":
            return [json.loads(x) for x in text.splitlines() if x.strip() and not x.startswith("#")]
        return json.loads(text)
    except Exception as e:  # noqa: BLE001
        err(f"无法读取/解析 {path.relative_to(ROOT)}：{e!r}")
        return []


def nonempty(v) -> bool:
    if v is None:
        return False
    if isinstance(v, str):
        return bool(v.strip())
    if isinstance(v, (list, tuple, set, dict)):
        return bool(v)
    return True


objects = load(DATA / "objects.jsonl")
recipes = load(DATA / "object_recipes.jsonl")
processes = load(DATA / "craft_processes.jsonl")
links = load(DATA / "object_tech_links.jsonl")
coverage = load(DATA / "tech_entity_coverage.jsonl")
material_rows = load(DATA / "material_resource_candidates.jsonl")
meta = load(DATA / "catalog_meta.json")
tech_nodes = load(KNOW / "tech_tools.jsonl")
skills_doc = load(KNOW / "skills.json")
skills = skills_doc.get("skills", []) if isinstance(skills_doc, dict) else []
resources = load(RES / "resources.jsonl")

if errors:
    print("读取阶段失败：", *errors, sep="\n")
    sys.exit(1)

tech_by_id = {t["id"]: t for t in tech_nodes}
skill_by_id = {s["id"]: s for s in skills}
res_by_id = {r["id"]: r for r in resources}
obj_by_id = {o["id"]: o for o in objects}
rec_by_id = {r["recipe_id"]: r for r in recipes}
proc_by_id = {p["process_id"]: p for p in processes}
link_by_obj = {l["object_id"]: l for l in links}


def unique_ids(rows, key, label, pattern):
    vals = [r.get(key) for r in rows]
    check(f"{label} {key} 唯一", len(vals) == len(set(vals)), f"{len(vals)} 条，去重 {len(set(vals))}")
    bad = [v for v in vals if not isinstance(v, str) or not re.fullmatch(pattern, v)]
    check(f"{label} {key} 编号格式", not bad, f"非法：{bad[:10]}")


unique_ids(objects, "id", "物件", r"O\d{4}")
unique_ids(recipes, "recipe_id", "配方", r"R\d{4}")
unique_ids(processes, "process_id", "工艺", r"P\d{4}")

# ---- 物件必填 ----
required_obj = ["id", "name", "aliases", "category", "scope", "kind", "description",
                "functions", "portability", "typical_owner", "materials", "parameters", "era",
                "confidence", "recipe_ids", "process_ids"]
missing = []
badshape = []
for o in objects:
    for k in required_obj:
        if k not in o or (k not in ("aliases", "functions", "scope", "materials", "parameters", "recipe_ids", "process_ids") and not nonempty(o.get(k))):
            missing.append(f"{o.get('id')}.{k}")
    for k in ("aliases", "scope", "materials", "recipe_ids", "process_ids"):
        if not isinstance(o.get(k), list) or not o.get(k) or not all(isinstance(x, str) and x.strip() for x in o.get(k)):
            badshape.append(f"{o.get('id')}.{k}")
    if not isinstance(o.get("functions"), list) or not o["functions"] or any(
            not isinstance(f, dict) or any(not nonempty(f.get(x)) for x in ("type", "effect", "note")) for f in o["functions"]):
        badshape.append(f"{o.get('id')}.functions")
    if not isinstance(o.get("parameters"), dict) or not o["parameters"]:
        badshape.append(f"{o.get('id')}.parameters")
    if o.get("confidence") not in ("高", "中", "低"):
        badshape.append(f"{o.get('id')}.confidence")
check("物件必填字段非空", not missing, f"缺失 {len(missing)}：{missing[:12]}")
check("物件字段类型/嵌套必填", not badshape, f"异常 {len(badshape)}：{badshape[:12]}")
check("物件名称唯一", len({o["name"] for o in objects}) == len(objects),
      "重名：" + "、".join(k for k, v in collections.Counter(o["name"] for o in objects).items() if v > 1))
check("物件全部有别名", all(o["aliases"] for o in objects), "")
check("物件数量>=180", len(objects) >= 180, f"实际 {len(objects)}")
scope_bad = [(o.get("id"), o.get("scope")) for o in objects
             if not isinstance(o.get("scope"), list) or any(x not in SCOPE_VOCAB for x in o.get("scope", []))]
port_bad = [(o.get("id"), o.get("portability")) for o in objects
            if o.get("portability") not in PORTABILITY_VOCAB]
kind_bad = [(o.get("id"), o.get("kind")) for o in objects if o.get("kind") not in KIND_VOCAB]
check("scope 为受控词表子集", not scope_bad, f"异常 {scope_bad[:8]}")
check("portability 为受控词表枚举", not port_bad, f"异常 {port_bad[:8]}")
check("kind 为受控词表枚举", not kind_bad, f"异常 {kind_bad[:8]}")
check("portability_detail 保留原输入", all(nonempty(o.get("portability_detail")) for o in objects), "")


def input_ok(inp, ctx, is_alt=False):
    if not isinstance(inp, dict):
        err(f"{ctx} 输入不是对象")
        return
    typ, name = inp.get("type"), inp.get("name")
    if typ not in ("material", "object"):
        err(f"{ctx} 非法输入类型 {typ!r}")
        return
    if not nonempty(name):
        err(f"{ctx} 输入名称为空")
    lo, hi = inp.get("min"), inp.get("max")
    if not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (lo, hi)) or not (0 < lo <= hi):
        err(f"{ctx} 输入数量区间非法：{name} {lo}..{hi}")
    if not nonempty(inp.get("unit")):
        err(f"{ctx} 输入单位为空：{name}")
    if typ == "object":
        if inp.get("object_id") not in obj_by_id:
            err(f"{ctx} 同表物件引用不存在：{name}->{inp.get('object_id')}")
        elif obj_by_id[inp["object_id"]]["name"] != name:
            err(f"{ctx} 同表物件 ID/name 不一致：{name}->{inp.get('object_id')}")


# ---- 配方 ----
check("配方 {recipe_id} 唯一", len(rec_by_id) == len(recipes), f"{len(recipes)} 条")
rec_owner = {}
for r in recipes:
    rid = r.get("recipe_id")
    oid = r.get("output_object")
    if oid not in obj_by_id:
        err(f"{rid} output_object 不存在：{oid}")
    else:
        if r.get("output_name") and r["output_name"] != obj_by_id[oid]["name"]:
            err(f"{rid} output_name 与物件名不一致")
        rec_owner.setdefault(oid, []).append(rid)
    if not (isinstance(r.get("quantity"), (int, float)) and r["quantity"] > 0):
        err(f"{rid} quantity 非法")
    for k in ("recipe_id", "output_object", "unit", "yield"):
        if not nonempty(r.get(k)):
            err(f"{rid} 缺 {k}")
    if not isinstance(r.get("inputs"), list) or not r["inputs"]:
        err(f"{rid} inputs 为空")
    else:
        for i, inp in enumerate(r["inputs"]):
            input_ok(inp, f"{rid}.inputs[{i}]")
    if not isinstance(r.get("alternatives"), list):
        err(f"{rid} alternatives 不是列表")
        continue
    for ai, alt in enumerate(r["alternatives"]):
        if not nonempty(alt.get("label")):
            err(f"{rid}.alternatives[{ai}] 缺 label")
        if not isinstance(alt.get("inputs"), list) or not alt["inputs"]:
            err(f"{rid}.alternatives[{ai}] inputs 为空")
        else:
            for i, inp in enumerate(alt["inputs"]):
                input_ok(inp, f"{rid}.alternatives[{ai}].inputs[{i}]")
check("每件物件至少 1 条配方", all(o["id"] in rec_owner for o in objects),
      "缺配方：" + "、".join(o["id"] for o in objects if o["id"] not in rec_owner))
check("物件↔配方双向一致",
      all(rec_by_id.get(rid, {}).get("output_object") == o["id"] for o in objects for rid in o["recipe_ids"]) and
      all(rec_owner.get(o["id"]) == o["recipe_ids"] for o in objects), "")
check("配方没有孤立项", set(rec_owner) == set(obj_by_id), f"配方 {len(rec_owner)} 个对象，目录 {len(obj_by_id)} 个对象")
empty_notes = [r["recipe_id"] for r in recipes if not r.get("note")]
if empty_notes:
    warnings.append("以下配方 note 为空（不影响追溯）：" + "、".join(empty_notes))

# ---- 工艺 ----
proc_owner = {}
skill_used = collections.Counter()
tech_used = collections.Counter()
for p in processes:
    pid = p.get("process_id")
    oid, rid = p.get("object_id"), p.get("recipe_id")
    if oid not in obj_by_id:
        err(f"{pid} object_id 不存在：{oid}")
    else:
        proc_owner.setdefault(oid, []).append(pid)
        if p.get("object_name") != obj_by_id[oid]["name"]:
            err(f"{pid} object_name 与物件名不一致")
    if rid not in rec_by_id:
        err(f"{pid} recipe_id 不存在：{rid}")
    elif rec_by_id[rid]["output_object"] != oid:
        err(f"{pid} recipe/object 不匹配")
    for k in ("process_name", "workstation", "site_conditions"):
        if not nonempty(p.get(k)):
            err(f"{pid} 缺 {k}")
    if not isinstance(p.get("steps"), list) or len(p.get("steps", [])) < 2 or any(not nonempty(s) for s in p.get("steps", [])):
        err(f"{pid} steps 至少两步且非空")
    for k in ("skill_ids", "skill_names", "tools", "quality_factors"):
        if not isinstance(p.get(k), list) or not p.get(k) or any(not nonempty(x) for x in p.get(k)):
            err(f"{pid} {k} 为空或含空项")
    # tech_refs 允许为空：没有可用的精确技术节点时留 TODO（unlinked_tech_labels / gaps），
    # 不能为了通过校验而硬填不存在的 T####。
    for k in ("tech_refs", "tech_ref_names"):
        if not isinstance(p.get(k), list) or any(not nonempty(x) for x in p.get(k)):
            err(f"{pid} {k} 不是列表或含空项")
    for sid in p.get("skill_ids", []):
        if sid not in skill_by_id:
            err(f"{pid} 未知技能 {sid}")
        else:
            skill_used[sid] += 1
    if [skill_by_id[s]["name"] for s in p.get("skill_ids", []) if s in skill_by_id] != p.get("skill_names"):
        err(f"{pid} skill_names 与 skill_ids 不一致")
    for tid in p.get("tech_refs", []):
        if tid not in tech_by_id:
            err(f"{pid} 未知技术 {tid}")
        else:
            tech_used[tid] += 1
    if [tech_by_id[t]["name"] for t in p.get("tech_refs", []) if t in tech_by_id] != p.get("tech_ref_names"):
        err(f"{pid} tech_ref_names 与 tech_refs 不一致")
    for k in ("labor_days", "duration_days"):
        d = p.get(k)
        if not isinstance(d, dict) or not all(isinstance(d.get(x), (int, float)) and not isinstance(d.get(x), bool) for x in ("min", "max")) or not (0 < d["min"] <= d["max"]):
            err(f"{pid} {k} 非法：{d}")
    if p.get("confidence") not in ("高", "中", "低"):
        err(f"{pid} confidence 非法")
    for i, alt in enumerate(p.get("alternative_processes", [])):
        if "steps" in alt:
            if not alt.get("steps") or not alt.get("skill_ids") or not alt.get("tools"):
                err(f"{pid}.alt[{i}] 替代工序缺步骤/技能/工具")
            for sid in alt.get("skill_ids", []):
                if sid not in skill_by_id:
                    err(f"{pid}.alt[{i}] 未知技能 {sid}")
            for tid in alt.get("tech_refs", []):
                if tid not in tech_by_id:
                    err(f"{pid}.alt[{i}] 未知技术 {tid}")
            for k in ("labor_days", "duration_days"):
                d = alt.get(k, {})
                if not all(isinstance(d.get(x), (int, float)) for x in ("min", "max")) or not (0 < d["min"] <= d["max"]):
                    err(f"{pid}.alt[{i}] {k} 非法")
    for ref in p.get("tool_object_refs", []):
        if ref.get("object_id") not in obj_by_id or obj_by_id[ref["object_id"]]["name"] != ref.get("object_name"):
            err(f"{pid} tool_object_refs 有断链")
check("每件物件至少 1 条工艺", all(o["id"] in proc_owner for o in objects),
      "缺工艺：" + "、".join(o["id"] for o in objects if o["id"] not in proc_owner))
check("物件↔工艺双向一致",
      all(proc_by_id.get(pid, {}).get("object_id") == o["id"] for o in objects for pid in o["process_ids"]) and
      all(proc_owner.get(o["id"]) == o["process_ids"] for o in objects), "")
check("工艺没有孤立项", set(proc_owner) == set(obj_by_id), f"工艺 {len(proc_owner)} 个对象，目录 {len(obj_by_id)} 个对象")

# ---- 链接表 ----
check("每件物件恰好 1 条 object_tech_links", len(links) == len(objects) and set(link_by_obj) == set(obj_by_id),
      f"链接 {len(links)} 条 / 物件 {len(obj_by_id)} 条")
unlinked_labels = collections.Counter()
no_direct_tech_materials = []
for l in links:
    oid = l.get("object_id")
    if oid not in obj_by_id:
        err(f"链接表出现未知 object_id {oid}")
        continue
    if l.get("recipe_id") != obj_by_id[oid]["recipe_ids"][0] or l.get("process_id") != obj_by_id[oid]["process_ids"][0]:
        err(f"{oid} 链接表 recipe/process 不一致")
    for t in l.get("tech_refs", []):
        if t.get("id") not in tech_by_id:
            err(f"{oid} tech_refs 未知技术 {t.get('id')}")
        elif t.get("name") != tech_by_id[t["id"]]["name"]:
            err(f"{oid} tech_refs 名称与编号不一致：{t}")
    for n in l.get("namesake_matches", []):
        if n.get("tech_id") not in tech_by_id:
            err(f"{oid} namesake_matches 未知技术 {n}")
    for x in l.get("loose_tech_labels", []):
        unlinked_labels[x] += 1
        if x in tech_by_id:
            err(f"{oid} loose_tech_labels 里出现可直接解析的技术名 {x}")
    rec = rec_by_id.get(l.get("recipe_id"), {})
    used_materials = set()
    for inp in rec.get("inputs", []) + [i for a in rec.get("alternatives", []) for i in a.get("inputs", [])]:
        if inp.get("type") == "material":
            used_materials.add(inp.get("name"))
    lm_names = set()
    for m in l.get("material_links", []):
        lm_names.add(m.get("material"))
        if m.get("material") not in used_materials:
            err(f"{oid} material_links 含未投料材料 {m.get('material')}")
        for c in m.get("candidates", []):
            if c.get("resource_id") not in res_by_id:
                err(f"{oid} 资源候选不存在：{c.get('resource_id')}")
            if c.get("resource_name") != res_by_id.get(c.get("resource_id"), {}).get("name"):
                err(f"{oid} 资源候选名称与资源 ID 不一致：{c}")
        if m.get("status") == "candidate_hint" and not m.get("candidates"):
            err(f"{oid} candidate_hint 但无候选 {m.get('material')}")
        if m.get("status") == "needs_resource_link":
            no_direct_tech_materials.append((oid, m.get("material")))
    if lm_names != used_materials:
        err(f"{oid} material_links 与配方材料集合不一致")
check("链接表没有孤立项", len(links) == len(objects) and set(link_by_obj) == set(obj_by_id),
      f"缺链接：{sorted(set(obj_by_id) - set(link_by_obj))[:10]}")
check("链接表所有直接技术/资源 ID 可解析", not any("tech_refs 未知" in e or "资源候选不存在" in e or "名字与编号" in e for e in errors), "")

# ---- 全量技术覆盖表 ----
check("tech_entity_coverage 覆盖现有 567 节点", len(coverage) == len(tech_nodes) and {r["tech_id"] for r in coverage} == set(tech_by_id),
      f"覆盖行 {len(coverage)} / 技术节点 {len(tech_nodes)}")
allowed_status = {"covered_object", "covered_representative", "covered_material", "tool_reference_only",
                  "gap_needs_object_entry", "not_entity_by_review"}
for r in coverage:
    if r.get("coverage_status") not in allowed_status:
        err(f"tech coverage 非法状态：{r.get('tech_id')} {r.get('coverage_status')}")
    if r.get("tech_name") != tech_by_id.get(r.get("tech_id"), {}).get("name"):
        err(f"tech coverage 名称/ID 不一致：{r.get('tech_id')}")
    for oid in r.get("object_ids", []):
        if oid not in obj_by_id:
            err(f"{r.get('tech_id')} coverage 物件 ID 不存在 {oid}")
    if r.get("entity_candidate") is False and r.get("coverage_status") != "not_entity_by_review":
        err(f"{r.get('tech_id')} 非实体候选却标了 {r.get('coverage_status')}")
    if r.get("entity_candidate") is True and r.get("coverage_status") == "not_entity_by_review":
        err(f"{r.get('tech_id')} 实体候选却标为非实体")

status_counts = collections.Counter(r.get("coverage_status") for r in coverage)
domain_status = collections.defaultdict(collections.Counter)
for r in coverage:
    domain_status[r.get("domain", "未分域")][r.get("coverage_status")] += 1

# ---- 材料候选表 ----
mat_in_recipes = set()
for r in recipes:
    for inp in r.get("inputs", []) + [i for a in r.get("alternatives", []) for i in a.get("inputs", [])]:
        if inp.get("type") == "material":
            mat_in_recipes.add(inp.get("name"))
check("材料候选表覆盖配方用到的全部材料",
      {m.get("material") for m in material_rows} == mat_in_recipes,
      f"差集：{sorted(mat_in_recipes - {m.get('material') for m in material_rows})[:10]}")
for m in material_rows:
    for c in m.get("candidates", []):
        if c.get("resource_id") not in res_by_id:
            err(f"material_resources 候选不存在：{m.get('material')} -> {c.get('resource_id')}")
        if c.get("resource_name") != res_by_id.get(c.get("resource_id"), {}).get("name"):
            err(f"material_resources 候选名称不一致：{m.get('material')} -> {c.get('resource_id')}")
    if m.get("status") == "candidate_hint" and not m.get("candidates"):
        err(f"material_resources {m.get('material')} candidate_hint 无候选")
mat_with = [m["material"] for m in material_rows if m.get("candidates")]
mat_without = [m["material"] for m in material_rows if not m.get("candidates")]

# ---- 元数据同步 ----
expected_counts = {
    "objects": len(objects), "recipes": len(recipes), "processes": len(processes),
    "object_tech_links": len(links), "tech_nodes_total": len(coverage),
    "recipes_with_alternatives": sum(1 for r in recipes if r.get("alternatives")),
    "processes_with_alternative_processes": sum(1 for p in processes if p.get("alternative_processes")),
    "distinct_materials": len(material_rows),
    "materials_with_candidate_hint": len(mat_with),
    "materials_needing_resource_link": len(mat_without),
    "processes_without_tech_refs": sum(1 for p in processes if not p.get("tech_refs")),
    "entity_candidates": sum(1 for r in coverage if r.get("entity_candidate")),
}
check("catalog_meta 统计与实际文件同步", all(meta.get("counts", {}).get(k) == v for k, v in expected_counts.items()),
      "元数据：" + str({k: (meta.get("counts", {}).get(k), v) for k, v in expected_counts.items() if meta.get("counts", {}).get(k) != v}))
check("类别统计与物件同步", dict(collections.Counter(o["category"] for o in objects)) == meta.get("categories", {}), "")

# ---- 报告 ----
total_errors = len(errors)
verdict = "PASS（硬错误 0；仍有下方列出的非阻断 TODO）" if total_errors == 0 else "FAIL"
category_counts = collections.Counter(o["category"] for o in objects)
scope_counts = collections.Counter(tag for o in objects for tag in o["scope"])
conf_counts = collections.Counter(o["confidence"] for o in objects)
port_counts = collections.Counter(o["portability"] for o in objects)
kind_counts = collections.Counter(o["kind"] for o in objects)
obj_alts = sum(len(r.get("alternatives", [])) for r in recipes)
obj_by_category = collections.Counter(obj_by_id[r["output_object"]]["category"] for r in recipes)
rec_alt_by_category = collections.Counter(obj_by_id[r["output_object"]]["category"] for r in recipes if r.get("alternatives"))
proc_alts = sum(len(p.get("alternative_processes", [])) for p in processes)
total_steps = sum(len(p["steps"]) for p in processes)
tool_ref_procs = sum(1 for p in processes if p.get("tool_object_refs"))
unlinked_label_total = sum(unlinked_labels.values())
unlinked_label_types = len(unlinked_labels)
no_tech_names = [p["object_name"] for p in processes if not p.get("tech_refs")]
tool_ref_only = [r for r in coverage if r["coverage_status"] == "tool_reference_only"]

L = []
add = L.append
add("# 基础物件目录校验报告")
add("")
add("> 由 `scripts/validate_objects_catalog.py` 读取 JSONL 后自动生成；只修订本报告，不改源数据。")
add("")
add("## 结论")
add("")
add(f"- **总判定：{verdict}**。硬错误 {total_errors} 条。")
add("- “PASS”仅表示结构、编号、引用和必填字段通过自检，不等于历史考证或最终全系统联结已审完。")
add("- 资源候选仅按名称/上游提示标 `candidate_hint`；未命中者保留 `needs_resource_link`，不猜 resource_id。")
add("- 未解析的技术标签保留为 `needs_tech_term_review`；没有把它们伪装成已解析的 T####。")
add("")
add("## 文件规模")
add("")
add("| 文件/内容 | 条数 |")
add("|---|---:|")
add(f"| 物件原型 `objects.jsonl` | {len(objects)} |")
add(f"| 配方 `object_recipes.jsonl` | {len(recipes)} |")
add(f"| 工艺 `craft_processes.jsonl` | {len(processes)} |")
add(f"| 物件—技术链接 `object_tech_links.jsonl` | {len(links)} |")
add(f"| 技术节点覆盖核验 `tech_entity_coverage.jsonl` | {len(coverage)} |")
add(f"| 材料—资源候选 `material_resource_candidates.jsonl` | {len(material_rows)} |")
add(f"| 替代配方（对象内 alternatives 条目合计） | {obj_alts}（{len([r for r in recipes if r['alternatives']])} 个主物件） |")
add(f"| 替代工序（工艺内 alternative_processes 条目合计） | {proc_alts} |")
add(f"| 所有工艺的步骤总数 | {total_steps} |")
add("")
add("## 物件类别统计")
add("")
add("| 类别 | 物件数 | 有替代配方的物件数 |")
add("|---|---:|---:|")
for c, n in category_counts.most_common():
    add(f"| {c} | {n} | {rec_alt_by_category[c]} |")
add(f"| **合计** | **{sum(category_counts.values())}** | **{sum(rec_alt_by_category.values())}** |")
add("")
add("### 其他分布")
add("")
add("- 置信度：" + "、".join(f"{k} {v}" for k, v in conf_counts.items()))
add("- 可搬运性：" + "、".join(f"{k} {v}" for k, v in port_counts.most_common()))
add("- 物件类型（kind）：" + "、".join(f"{k} {v}" for k, v in kind_counts.most_common()))
add("- 受控词表：scope " + str(len(SCOPE_VOCAB)) + " 个标签（可多选）；portability "
    + str(len(PORTABILITY_VOCAB)) + " 个枚举；kind " + str(len(KIND_VOCAB)) + " 个枚举。")
add("")
add("### 使用范围（scope 受控词表，可多选）")
add("")
add("| scope 标签 | 物件数 |")
add("|---|---:|")
for k, n in scope_counts.most_common():
    add(f"| {k} | {n} |")
add("")
add("## 自检项目")
add("")
add("| 检查项 | 结果 | 说明 |")
add("|---|---|---|")
for name, ok, detail in checks:
    add(f"| {name} | {'通过' if ok else '失败'} | {detail.replace('|', '／') if detail else '—'} |")
add("")
if total_errors:
    add("## 硬错误明细")
    add("")
    for e in errors:
        add(f"- {e}")
    add("")
else:
    add("## 硬错误")
    add("")
    add("无。")
    add("")
add("## 非阻断 TODO（留给 lead 最终联结/审校）")
add("")
add("### 1. 技术节点覆盖粗筛")
add("")
add(f"现有 `tech_tools.jsonl` {len(tech_nodes)} 个节点，`tech_entity_coverage.jsonl` 每节点一行（均给出 `entity_candidate` 和 `coverage_status`；粗筛不是专家终审）。")
add("")
add("| 覆盖状态 | 含义 | 节点数 |")
add("|---|---|---:|")
status_zh = {
    "covered_object": "已由同名/别名物件覆盖",
    "covered_representative": "代表物/部分覆盖（不是等价）",
    "covered_material": "由投料或材料侧覆盖（不是物件条目）",
    "tool_reference_only": "仅在工艺里作为工具被引用，尚无自己的物件配方",
    "gap_needs_object_entry": "粗筛为实体候选，但目录尚无覆盖；需 lead 决定补物件/确认超出范围",
    "not_entity_by_review": "粗筛为非实体（工艺/知识/制度/流程等）",
}
for k in ["covered_object", "covered_representative", "covered_material", "tool_reference_only", "gap_needs_object_entry", "not_entity_by_review"]:
    add(f"| `{k}` | {status_zh[k]} | {status_counts.get(k, 0)} |")
add(f"| **合计** |  | **{sum(status_counts.values())}** |")
add("")
add("按域分布（仅统计粗筛实体候选中的缺口和已覆盖；完整明细见 JSONL）：")
add("")
add("| 技术域 | 节点总数 | 已覆盖物件 | 代表/部分 | 材料侧 | 仅工具引用 | 缺口 | 非实体粗筛 |")
add("|---|---:|---:|---:|---:|---:|---:|---:|")
for d in sorted(domain_status):
    c = domain_status[d]
    add(f"| {d} | {sum(c.values())} | {c.get('covered_object',0)} | {c.get('covered_representative',0)} | {c.get('covered_material',0)} | {c.get('tool_reference_only',0)} | {c.get('gap_needs_object_entry',0)} | {c.get('not_entity_by_review',0)} |")
add("")
add("“仅工具引用”节点：" + "、".join(f"{r['tech_id']} {r['tech_name']}" for r in tool_ref_only) + "。这些工具已在工序里出现，但工具本身没有自己的物件条目/配方，属于下一轮候选。")
add("")
add("### 2. 未解析到技术节点的工艺标签")
add("")
add(f"{unlinked_label_types} 种泛称、共 {unlinked_label_total} 次。它们是技能名/工种/泛称或不在 tech_tools 精确名称里的标签；详见各工艺的 `unlinked_tech_labels` 与各链接的 `gaps`：")
add("")
for label, n in unlinked_labels.most_common():
    add(f"- `{label}`：{n} 次")
add("")
add(f"完全没有直接 tech_refs 的工艺有 {len(no_tech_names)} 条（不是无技能/无工具，技能与工具仍可追溯）：")
add("")
add("、".join(no_tech_names))
add("")
add("### 3. 资源候选未命中的材料")
add("")
add(f"配方使用 {len(mat_in_recipes)} 种材料标签；{len(mat_with)} 种有名称/上游候选（仅候选），{len(mat_without)} 种保留 `needs_resource_link`：")
add("")
add("**无候选，需补资源或补中间件配方：** " + "、".join(f"`{m}`" for m in mat_without))
add("")
add("**有候选的材料标签：** " + "、".join(f"`{m}`" for m in mat_with))
add("")
add("说明：上述候选全部来自 `scripts/objects_catalog_src/resource_hints.py` 或可明确按资源名包含定位的补充（如建筑石料→R0056、饲草/秸秆→R0044/R0045）；未声称 resource ID 联结已定稿。同时，候选只验证资源 ID 与名称存在。")
add("")
add("### 4. 其他提醒")
add("")
add("- 技能使用：" + f"{len(skill_used)} 个现有技能被引用（技能编号/名称均在 skills.json 可解析）。")
add(f"- 工艺作为材料引用同表物件：{sum(1 for r in recipes for inp in r.get('inputs',[]) if inp.get('type') == 'object')} 个主配方输入引用 + 替代配方中的引用；具体见配方 `inputs[].object_id`。")
add(f"- 有同表工具引用的工艺：{tool_ref_procs} 条（`tool_object_refs`）。其他工具名只是名称，不强行伪造成物件 ID。")
add("- 覆盖表是粗分类 + 人工代表映射；`covered_representative` 和 `covered_material` 不是全等价，需 lead 复核。")
add("- 本报告只校验结构/引用与已知缺口，不评估数值的历史精确性、不替代人工历史审校。")
add("")
add("## 自检命令")
add("")
add("```powershell")
add("cd 'C:\\deepseek harness\\world-sim'")
add("python -X utf8 scripts/build_objects_catalog.py")
add("python -X utf8 scripts/validate_objects_catalog.py --report data/objects/validation_report.md")
add("```")
add("")
report_path = None if args.no_report else args.report
if report_path is not None:
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(L) + "\n", encoding="utf-8")

print(f"{verdict}: 硬错误 {total_errors}；物件 {len(objects)}，配方 {len(recipes)}，工艺 {len(processes)}，覆盖 {len(coverage)}")
print("类别：", dict(category_counts))
print("status：", dict(status_counts))
print("warnings：", warnings[:10])
if errors:
    print("\n".join(errors[:40]))
print("report:", report_path if report_path is not None else "(not written; use --report PATH)")
sys.exit(0 if total_errors == 0 else 1)
