# -*- coding: utf-8 -*-
"""生成「基础物件 + 合成表 + 工艺表」设计数据。

本脚本只读既有知识/技能/资源基线，不修改它们，也不修改 docs/design-state.md。
用法：python -X utf8 scripts/build_objects_catalog.py
"""
from __future__ import annotations

import collections
import importlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "scripts"
OUT = ROOT / "data" / "objects"
sys.path.insert(0, str(SRC))


def load_jsonl(path: Path):
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip() and not line.startswith("#")]


def dump_jsonl(path: Path, rows):
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")


def split_scope(value: str):
    return [x.strip() for x in value.split("/") if x.strip()]


def norm_conf(value: str):
    value = (value or "").strip()
    m = re.match(r"^(高|中|低)", value)
    level = m.group(1) if m else "中"
    note = value if value != level else ""
    return level, note


def ci(typ, name, lo, hi, unit, note):
    item = {"type": typ, "name": name, "min": lo, "max": hi, "unit": unit}
    if note:
        item["note"] = note
    return item


# ---- 载入源数据 ----
MODULES = ["home", "farm", "infra", "arts", "gaps"]
mods = [importlib.import_module("objects_catalog_src.s0%d_%s" % (i + 1, name))
        for i, name in enumerate(MODULES)]
source_objects = []
for m in mods:
    source_objects.extend(m.OBJECTS)

tech_nodes = load_jsonl(ROOT / "data" / "knowledge" / "tech_tools.jsonl")
tech_by_id = {t["id"]: t for t in tech_nodes}
tech_by_name = {t["name"]: t for t in tech_nodes}
skills = json.loads((ROOT / "data" / "knowledge" / "skills.json").read_text(encoding="utf-8"))["skills"]
skill_by_id = {s["id"]: s for s in skills}
skill_by_name = {s["name"]: s for s in skills}
resources = load_jsonl(ROOT / "data" / "resources" / "resources.jsonl")
res_by_id = {r["id"]: r for r in resources}

from objects_catalog_src.resource_hints import RESOURCE_HINTS
from objects_catalog_src.tech_entities import ENTITY_BY_DOMAIN, MANUAL_COVERS, entity_ids
from objects_catalog_src.taxonomy import (
    KIND_VOCAB, PORTABILITY_VOCAB, SCOPE_VOCAB,
    normalize_kind, normalize_portability, normalize_scope,
)

names = [o["n"] for o in source_objects]
object_id = {name: "O%04d" % (i + 1) for i, name in enumerate(names)}
recipe_id = {name: "R%04d" % (i + 1) for i, name in enumerate(names)}
process_id = {name: "P%04d" % (i + 1) for i, name in enumerate(names)}


# ---- 技术标签解析 ----
# 少数 pr.techs 标签其实是技能名/工种泛称，不能硬当技术节点；先做明确等价的别名，
# 其余保留在 loose_tech_labels 并进入 TODO。
TECH_LABEL_ALIASES = {
    "土坯": "T0220",             # 泥砖（adobe/mud brick）
    "猪": "T0027",               # 家猪驯化
    "养鸡": "T0037",             # 家鸡驯化
    "皮革加工": "T0057",         # 皮革鞣制
    "高架输水道": "T0236",       # 罗马高架输水道
    "水渠": "T0221",             # 灌溉渠
    "筑城": "T0539",             # 城墙
    "驿传": "T0420",             # 驿站
    "车轮": "T0410",             # 辐条轮（车用轮）
    "混凝土": "T0242",           # 罗马混凝土（早期混凝土语境）
    "髹漆": "T0313",             # 天然漆
    "磁学": "T0432",             # 指南针（仅用于罗盘）
}

# 有些泛称需要按物件消歧。
TECH_OBJ_LABEL_OVERRIDES = {
    ("猪栏", "畜牧与驯化"): "T0027",
    ("羊圈", "畜牧与驯化"): "T0026",
    ("牛栏", "畜牧与驯化"): "T0028",
    ("鸡舍", "畜牧与驯化"): "T0037",
    ("畜舍", "畜牧与驯化"): "T0016",
    ("纺轮", "纺纱与织造"): "T0041",
    ("手摇纺车", "纺纱与织造"): "T0078",
    ("织机", "织造"): "T0222",
    ("独木舟", "造船"): "T0029",
    ("帆船", "造船"): "T0010",
    ("船舵", "造船"): "T0422",
    ("下水道", "给排水与市政卫生"): "T0228",
    ("浴堂", "给排水与市政卫生"): "T0506",
}


def resolve_tech(obj_name, label):
    """返回 T#### 或 None；只解析到真实 tech_tools 节点。"""
    if label in tech_by_name:
        return tech_by_name[label]["id"]
    tid = TECH_OBJ_LABEL_OVERRIDES.get((obj_name, label))
    if tid and tid in tech_by_id:
        return tid
    tid = TECH_LABEL_ALIASES.get(label)
    if tid and tid in tech_by_id:
        return tid
    return None


# ---- 资源候选（仅候选，不是最终联结） ----
# 只补资源名称可明确定位的少量标签；未命中就留 TODO。
EXTRA_RESOURCE_CANDIDATES = {
    "建筑石料": [("R0056", "名称包含", "资源名：建筑石料（块石/碎石/石材）")],
    "饲草/秸秆": [("R0044", "名称包含", "资源名：饲草/秸秆/青贮（饲料生物量）"),
                 ("R0045", "名称包含", "资源名：作物秸秆/糠秕")],
    "兽脂": [("R0031", "名称包含", "资源名：动物油脂（含鲸脂、兽脂）")],
    "天然颜料": [("R0085", "名称包含", "资源名：矿物颜料（赭石、朱砂、石青、白垩等）")],
    "植物染料": [("R0033", "名称包含", "资源名：天然染料原料")],
    "高岭土": [("R0059", "名称包含", "资源名：高岭土")],
}


def material_candidates(material):
    """返回 (candidates, note_or_none)。候选仅按现有 resource_hints / 明确名称包含。"""
    out = []
    for rid, rel, note in RESOURCE_HINTS.get(material, []):
        r = res_by_id.get(rid)
        if r:
            out.append({"resource_id": rid, "resource_name": r.get("name", ""),
                        "relation": rel, "basis": "resource_hints（候选）", "note": note})
    for rid, rel, note in EXTRA_RESOURCE_CANDIDATES.get(material, []):
        r = res_by_id.get(rid)
        if r and not any(c["resource_id"] == rid for c in out):
            out.append({"resource_id": rid, "resource_name": r.get("name", ""),
                        "relation": rel, "basis": "资源名称包含（候选）", "note": note})
    return out


# ---- 输出对象、配方、工艺 ----
objects_out = []
recipes_out = []
processes_out = []
links_out = []
material_counts = collections.Counter()
loose_label_counts = collections.Counter()
empty_tech_processes = []


def convert_inputs(inputs):
    out = []
    for typ, name, lo, hi, unit, note in inputs:
        if typ == "mat":
            out.append(ci("material", name, lo, hi, unit, note))
        elif typ == "obj":
            if name not in object_id:
                raise KeyError("未知物件引用：" + name)
            item = ci("object", name, lo, hi, unit, note)
            item["object_id"] = object_id[name]
            out.append(item)
        else:
            raise ValueError("未知输入类型：" + repr(typ))
    return out


for src in source_objects:
    name = src["n"]
    oid, rid, pid = object_id[name], recipe_id[name], process_id[name]
    cf_level, cf_note = norm_conf(src["cf"])
    r, pr = src["r"], src["pr"]
    rec_cf_level, rec_cf_note = norm_conf(r.get("conf") or cf_level)

    obj = {
        "id": oid,
        "name": name,
        "aliases": list(src["a"]),
        "category": src["c"],
        "scope": normalize_scope(src["sc"]),
        "kind": normalize_kind(src["k"]),
        "description": src["d"],
        "functions": [{"type": f[0], "effect": f[1], "note": f[2]} for f in src["f"]],
        "portability": normalize_portability(src["pt"]),
        "portability_detail": src["pt"],
        "typical_owner": src["ow"],
        "materials": list(src["m"]),
        "parameters": dict(src["par"]),
        "era": src["er"],
        "confidence": cf_level,
        "confidence_note": cf_note,
        "recipe_ids": [rid],
        "process_ids": [pid],
    }
    objects_out.append(obj)

    rec = {
        "recipe_id": rid,
        "output_object": oid,
        "output_name": name,
        "quantity": r["qty"],
        "unit": r["unit"],
        "inputs": convert_inputs(r["inputs"]),
        "alternatives": [
            {"label": alt.get("label", ""), "inputs": convert_inputs(alt.get("inputs", [])),
             "note": alt.get("note", "")}
            for alt in r.get("alts", [])
        ],
        "yield": r["y"],
        "byproducts": list(r.get("by", [])),
        "waste": r.get("waste", ""),
        "note": r.get("note", ""),
        "confidence": rec_cf_level,
    }
    if rec_cf_note:
        rec["confidence_note"] = rec_cf_note
    if r.get("fu"):
        rec["functional_unit"] = r["fu"]
    recipes_out.append(rec)

    # 输入材料统计（含替代配方）
    for typ, mname, lo, hi, unit, note in list(r["inputs"]) + [
            inp for alt in r.get("alts", []) for inp in alt.get("inputs", [])]:
        if typ == "mat":
            material_counts[mname] += 1

    skill_ids = list(pr["skills"])
    for sid in skill_ids:
        if sid not in skill_by_id:
            raise KeyError("未知技能编号：%s (%s)" % (sid, name))
    tool_items = []
    for tool in pr["tools"]:
        tool_items.append(str(tool))
    tech_ids, tech_names, loose = [], [], []
    for label in pr["techs"]:
        tid = resolve_tech(name, label)
        if tid:
            if tid not in tech_ids:
                tech_ids.append(tid)
                tech_names.append(tech_by_id[tid]["name"])
        else:
            loose.append(label)
            loose_label_counts[label] += 1
    if not tech_ids:
        empty_tech_processes.append(name)

    proc = {
        "process_id": pid,
        "recipe_id": rid,
        "object_id": oid,
        "object_name": name,
        "process_name": pr["name"],
        "steps": list(pr["steps"]),
        "skill_ids": skill_ids,
        "skill_names": [skill_by_id[s]["name"] for s in skill_ids],
        "tools": tool_items,
        "workstation": pr["station"],
        "labor_days": {"min": pr["labor"][0], "max": pr["labor"][1]},
        "duration_days": {"min": pr["days"][0], "max": pr["days"][1]},
        "site_conditions": pr["site"],
        "quality_factors": list(pr["quality"]),
        "tech_refs": tech_ids,
        "tech_ref_names": tech_names,
        "unlinked_tech_labels": loose,
        "alternative_processes": [],
        "confidence": norm_conf(pr["conf"])[0],
    }

    # 工具名→同表物件（以名称/别名为准）；比如“工作台/磨刀石/陶轮”。
    alias_to_obj = {}
    for o2 in source_objects:
        for key in [o2["n"]] + list(o2["a"]):
            alias_to_obj[key] = o2["n"]
    tool_refs = []
    for tool in tool_items:
        if tool in alias_to_obj:
            tool_refs.append({"name": tool, "object_id": object_id[alias_to_obj[tool]],
                              "object_name": alias_to_obj[tool]})
    # 保持工艺表字段齐全；没有同表工具引用时写空数组。
    proc["tool_object_refs"] = tool_refs

    for alt in pr.get("alts", []):
        a = {"label": alt.get("name", ""), "note": alt.get("note", "")}
        if "steps" in alt:
            a["steps"] = list(alt["steps"])
            a["skill_ids"] = list(alt.get("skills", []))
            a["skill_names"] = [skill_by_id[s]["name"] for s in a["skill_ids"] if s in skill_by_id]
            a["tools"] = list(alt.get("tools", []))
            a["labor_days"] = {"min": alt["person_days"][0], "max": alt["person_days"][1]}
            a["duration_days"] = {"min": alt["duration"][0], "max": alt["duration"][1]}
            a["quality_factors"] = [q.strip() for q in re.split(r"[、；;]", alt.get("quality", "")) if q.strip()]
            a_tech_ids, a_tech_names, a_loose = [], [], []
            for label in alt.get("tech_refs", []):
                tid = resolve_tech(name, label)
                if tid:
                    if tid not in a_tech_ids:
                        a_tech_ids.append(tid)
                        a_tech_names.append(tech_by_id[tid]["name"])
                else:
                    a_loose.append(label)
            a["tech_refs"] = a_tech_ids
            a["tech_ref_names"] = a_tech_names
            a["unlinked_tech_labels"] = a_loose
        proc["alternative_processes"].append(a)
    processes_out.append(proc)

    # ---- 物件↔技术/工具/资源链接与缺口 ----
    tech_ref_details = []
    for tid in tech_ids:
        # 标出是否同名/别名自动命中、别名映射或按物件消歧。
        obj_names = {name} | set(src["a"])
        if tech_by_id[tid]["name"] in obj_names:
            basis = "namesake_or_alias"
        elif tid in TECH_OBJ_LABEL_OVERRIDES.values() and any(v == tid for (on, _), v in TECH_OBJ_LABEL_OVERRIDES.items() if on == name):
            basis = "object_specific_alias"
        else:
            basis = "curated_label_alias"
        tech_ref_details.append({"id": tid, "name": tech_by_id[tid]["name"], "match_basis": basis})

    # 反向同名：tech 节点名与本物件名/别名完全相同。
    name_matches = []
    obj_names = {name} | set(src["a"])
    for t in tech_nodes:
        if t["name"] in obj_names:
            name_matches.append({"tech_id": t["id"], "tech_name": t["name"]})

    # 该物件用到的材料（含替代配方）资源候选。
    this_materials = []
    for typ, mname, *_ in list(r["inputs"]) + [inp for alt in r.get("alts", []) for inp in alt.get("inputs", [])]:
        if typ == "mat" and mname not in this_materials:
            this_materials.append(mname)
    mat_links = []
    gaps = []
    for mname in this_materials:
        cands = material_candidates(mname)
        mat_links.append({"material": mname, "status": "candidate_hint" if cands else "needs_resource_link",
                          "candidates": cands})
        if not cands:
            gaps.append({"type": "needs_resource_link", "term": mname,
                         "detail": "资源基线未按名称定位到候选；不猜 resource_id，留待 lead 联结或补中间件配方。"})
    for label in loose:
        gaps.append({"type": "needs_tech_term_review", "term": label,
                     "detail": "不是 tech_tools 的精确名称，也不在明确别名表；可能是技能名或泛称，未强行映射。"})
    if not tech_ids:
        gaps.append({"type": "needs_recipe_tech_link", "term": name,
                     "detail": "本工艺的 tech 标签未解析到技术节点；仍有技能、工具与步骤，不阻断配方使用。"})
    links_out.append({
        "object_id": oid,
        "object_name": name,
        "recipe_id": rid,
        "process_id": pid,
        "tech_refs": tech_ref_details,
        "loose_tech_labels": loose,
        "namesake_matches": name_matches,
        "material_links": mat_links,
        "gaps": gaps,
    })


# ---- 567 技术节点的实体覆盖表 ----
entity = entity_ids()
normalize = lambda s: re.sub(r"[（(].*?[)）]", "", s).strip().replace(" ", "")
obj_by_key = collections.defaultdict(list)
for o in source_objects:
    for key in [o["n"]] + list(o["a"]):
        obj_by_key[normalize(key)].append(o["n"])

# 在自动同名/别名匹配之外，补一组“代表物/部分覆盖”的编辑映射；
# 不把不同物当作同一物，只在 coverage_basis 里标明 representative。
TECH_COVER_REPRESENTATIVE = {
    "T0001": ["牛车", "马车", "两轮手推车"],  # 车轮出现在这些车具上
    "T0018": ["陶罐", "陶瓮", "陶盆", "陶碗", "陶壶", "陶甑", "陶灯", "陶塑玩具"],
    "T0024": [],
    "T0224": ["夯土墙"] if "夯土墙" in object_id else [],
    "T0232": ["堤坝"],
    "T0236": ["渡槽"],
    "T0274": ["织机"],
    "T0428": ["版画印版"],
    "T0556": ["笛"],
    "T0560": ["版画印版"],
    "T0567": ["蹴鞠球"],
    "T0334": ["隔离所"],
    "T0559": ["象棋"],
    "T0511": ["医馆"],
    "T0221": ["水渠"],
    "T0432": ["罗盘（水罗盘）"],
    "T0022": ["斧"],
    "T0327": ["瓷碗"],
}
# 只保留存在的物件名
TECH_COVER_REPRESENTATIVE = {k: [n for n in v if n in object_id] for k, v in TECH_COVER_REPRESENTATIVE.items()}

# 材料覆盖（节点本身就是材料/半成品，不是本包物件，但被配方消耗）
TECH_COVER_MATERIALS = {
    "T0220": ["土坯", "砖"],
    "T0225": ["砖"],
    "T0310": ["砖"],
    "T0226": ["石灰砂浆"],
    "T0311": ["石灰"],
    "T0277": ["水泥"],
    "T0242": ["石灰砂浆", "混凝土"],
    "T0313": ["生漆"],
    "T0018": [],  # 陶器主要由物件覆盖
    "T0075": [],
    "T0316": ["玻璃"],
    "T0327": [],
}

tool_use = collections.Counter()
for p in processes_out:
    for t in p["tools"]:
        tool_use[t] += 1

material_set = set(material_counts)
coverage_rows = []
status_counts = collections.Counter()
for t in tech_nodes:
    tid, tname = t["id"], t["name"]
    is_ent = tid in entity
    matched_objects = []   # list of (name, basis)
    matched_materials = []
    basis = "none"
    if tid in TECH_COVER_REPRESENTATIVE and TECH_COVER_REPRESENTATIVE[tid]:
        for n in TECH_COVER_REPRESENTATIVE[tid]:
            matched_objects.append((n, "representative_or_partial"))
    for n in obj_by_key.get(normalize(tname), []):
        if not any(x[0] == n for x in matched_objects):
            matched_objects.append((n, "name_or_alias"))
    # MANUAL_COVERS 里在本目录能解析的条目也作为代表物
    for n in MANUAL_COVERS.get(tid, []):
        if n in object_id and not any(x[0] == n for x in matched_objects):
            matched_objects.append((n, "manual_cover"))
    # 材料覆盖
    for m in TECH_COVER_MATERIALS.get(tid, []):
        if m in material_set:
            matched_materials.append(m)
    if tname in material_set:
        matched_materials.append(tname)
    matched_materials = sorted(set(matched_materials))
    tool_count = tool_use.get(tname, 0)

    if not is_ent:
        status = "not_entity_by_review"
        status_zh = "非实体（工艺/知识/制度/流程等）"
    elif matched_objects:
        if any(b == "name_or_alias" for _, b in matched_objects) and len(matched_objects) == 1:
            status, status_zh = "covered_object", "已覆盖（同名/别名物件）"
        else:
            status, status_zh = "covered_representative", "代表物/部分覆盖"
        basis = "name_or_alias" if status == "covered_object" else "representative_or_partial"
    elif matched_materials:
        status, status_zh = "covered_material", "由投料/材料侧覆盖（非物件条目）"
        basis = "material_input"
    elif tool_count:
        status, status_zh = "tool_reference_only", "仅在工艺中作为工具引用（尚无物件配方）"
        basis = "process_tool_only"
    else:
        status, status_zh = "gap_needs_object_entry", "缺口：实体候选未覆盖"
        basis = "none"
    status_counts[status] += 1
    coverage_rows.append({
        "tech_id": tid,
        "tech_name": tname,
        "domain": t.get("domain", ""),
        "era": t.get("era", ""),
        "year": t.get("year"),
        "entity_candidate": is_ent,
        "coverage_status": status,
        "coverage_status_zh": status_zh,
        "coverage_basis": basis,
        "object_names": [n for n, _ in matched_objects],
        "object_ids": [object_id[n] for n, _ in matched_objects],
        "object_bases": [b for _, b in matched_objects],
        "materials": matched_materials,
        "used_as_process_tool_count": tool_count,
        "gap_type": ("needs_recipe" if status == "gap_needs_object_entry" else
                     "needs_object_entry_or_link" if status == "tool_reference_only" else None),
        "note": ("粗筛实体候选，未经逐条专家审定" if is_ent else "粗筛为非实体；仍可能有可物化部件，需复审"),
    })


# ---- 全局材料候选表 ----
material_rows = []
for mname, count in material_counts.most_common():
    cands = material_candidates(mname)
    material_rows.append({
        "material": mname,
        "input_occurrences": count,
        "status": "candidate_hint" if cands else "needs_resource_link",
        "candidates": cands,
        "note": ("仅为候选，未写成最终 object↔resource 联结" if cands else
                 "资源基线不存在可按名定位的条目；留 TODO，不猜 resource_id。"),
    })


# ---- 写文件 ----
OUT.mkdir(parents=True, exist_ok=True)
dump_jsonl(OUT / "objects.jsonl", objects_out)
dump_jsonl(OUT / "object_recipes.jsonl", recipes_out)
dump_jsonl(OUT / "craft_processes.jsonl", processes_out)
dump_jsonl(OUT / "object_tech_links.jsonl", links_out)
dump_jsonl(OUT / "tech_entity_coverage.jsonl", coverage_rows)
dump_jsonl(OUT / "material_resource_candidates.jsonl", material_rows)

meta = {
    "schema_version": "0.2",
    "generated_by": "scripts/build_objects_catalog.py",
    "status": "设计草案：基础物件、合成/工艺工序与待联结候选；不是最终全系统连接",
    "counts": {
        "objects": len(objects_out), "recipes": len(recipes_out), "processes": len(processes_out),
        "object_tech_links": len(links_out), "tech_nodes_total": len(coverage_rows),
        "entity_candidates": sum(1 for r in coverage_rows if r["entity_candidate"]),
        "tech_coverage_status": dict(status_counts),
        "recipes_with_alternatives": sum(1 for r in recipes_out if r["alternatives"]),
        "processes_with_alternative_processes": sum(1 for p in processes_out if p["alternative_processes"]),
        "distinct_materials": len(material_rows),
        "materials_with_candidate_hint": sum(1 for r in material_rows if r["candidates"]),
        "materials_needing_resource_link": sum(1 for r in material_rows if not r["candidates"]),
        "processes_without_tech_refs": len(empty_tech_processes),
    },
    "categories": dict(collections.Counter(o["category"] for o in objects_out)),
    "controlled_vocab": {
        "scope": list(SCOPE_VOCAB),
        "portability": list(PORTABILITY_VOCAB),
        "kind": list(KIND_VOCAB),
        "confidence": ["高", "中", "低"],
    },
    "source_files": ["scripts/objects_catalog_src/common.py", "scripts/objects_catalog_src/resource_hints.py",
                     "scripts/objects_catalog_src/tech_entities.py",
                     "scripts/objects_catalog_src/s01_home.py", "scripts/objects_catalog_src/s02_farm.py",
                     "scripts/objects_catalog_src/s03_infra.py", "scripts/objects_catalog_src/s04_arts.py",
                     "scripts/objects_catalog_src/s05_gaps.py"],
}
(OUT / "catalog_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

print(json.dumps(meta["counts"], ensure_ascii=False, indent=2))
print("categories:", meta["categories"])
print("empty tech refs:", empty_tech_processes)
print("top loose labels:", loose_label_counts.most_common(15))
print("material no candidate:", [r["material"] for r in material_rows if not r["candidates"]])
