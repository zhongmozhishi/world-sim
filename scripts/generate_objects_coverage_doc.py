# -*- coding: utf-8 -*-
"""由 tech_entity_coverage.jsonl 生成供人工复核的技术节点覆盖附录。"""
from collections import Counter
from pathlib import Path
import json


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "objects" / "tech_entity_coverage.jsonl"
OUT = ROOT / "docs" / "objects-tech-coverage.md"


def load():
    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(rows) == 567, len(rows)
    return rows


def main():
    rows = load()
    counts = Counter(r["coverage_status"] for r in rows)
    names = {
        "covered_object": "同名/别名覆盖",
        "covered_representative": "代表物/部分覆盖",
        "covered_material": "材料侧覆盖",
        "tool_reference_only": "仅工序工具引用",
        "gap_needs_object_entry": "粗筛实体候选但缺物件",
        "not_entity_by_review": "粗筛非实体",
    }
    order = ["covered_object", "covered_representative", "covered_material",
             "tool_reference_only", "gap_needs_object_entry", "not_entity_by_review"]
    lines = [
        "# 技术节点→物件覆盖附录（自动生成）",
        "",
        "> 来源：`data/objects/tech_entity_coverage.jsonl`。由 `scripts/generate_objects_coverage_doc.py` 生成。"
        "这是对现有 567 个 `tech_tools.jsonl` 节点的粗筛覆盖备忘，**不是最终全系统连接**；"
        "`covered_representative` 和 `covered_material` 不等价于原技术节点。",
        "",
        "## 总览",
        "",
        "| 状态 | 含义 | 节点数 |",
        "|---|---|---:|",
    ]
    for s in order:
        lines.append(f"| `{s}` | {names[s]} | {counts.get(s, 0)} |")
    lines += ["| **合计** |  | **%d** |" % len(rows), "",
              "## 按技术域分布", "",
              "| 技术域 | 节点总数 | 同名覆盖 | 代表覆盖 | 材料侧 | 仅工具引用 | 缺口 | 非实体 |",
              "|---|---:|---:|---:|---:|---:|---:|---:|"]
    keys = ["covered_object", "covered_representative", "covered_material",
            "tool_reference_only", "gap_needs_object_entry", "not_entity_by_review"]
    for d in sorted({r["domain"] for r in rows}):
        sub = [r for r in rows if r["domain"] == d]
        c = Counter(r["coverage_status"] for r in sub)
        lines.append(f"| {d} | {len(sub)} | " + " | ".join(str(c.get(k, 0)) for k in keys) + " |")
    lines += ["", "## 已覆盖或部分覆盖的实体技术", "",
              "下表列出前三种状态的每个节点。`材料侧覆盖` 只表示技术名可能由投料/材料承接，"
              "未为它单列物件，不能当作同名器物。", ""]
    for s in ["covered_object", "covered_representative", "covered_material"]:
        sub = [r for r in rows if r["coverage_status"] == s]
        lines += [f"### {names[s]}（{len(sub)}）", "", "| 技术 ID | 技术名 | 对应物件或材料（粗筛） |", "|---|---|---|"]
        for r in sub:
            targets = "、".join(r.get("object_names") or []) or "、".join(r.get("materials") or []) or "（无）"
            lines.append(f"| {r['tech_id']} | {r['tech_name']} | {targets} |")
        lines.append("")
    lines += ["## 粗筛为实体候选但尚无专属物件（%d）" % counts.get("gap_needs_object_entry", 0), "",
              "这些是留给 lead 决定“下一轮补物件、归并到别的原型、或确认超出本包范围”的候选；"
              "不表示历史上没有该物，更不表示本包否认其重要性。序号只借用现有技术编号，未新造技术节点。", ""]
    for d in sorted({r["domain"] for r in rows}):
        sub = [r for r in rows if r["domain"] == d and r["coverage_status"] == "gap_needs_object_entry"]
        if sub:
            lines += [f"### {d}（{len(sub)}）", "",
                      "、".join(f"`{r['tech_id']}` {r['tech_name']}" for r in sub), ""]
    lines += ["## 非实体与完整机器可读表", "",
              f"另有 {counts.get('not_entity_by_review', 0)} 个节点粗筛为工艺、知识、制度、流程或跨域概念，"
              "没有强行为它们造物件。全部 567 行的状态、理由、映射依据和备注在 "
              "`data/objects/tech_entity_coverage.jsonl`；该表每节点一行，可用 `tech_id` 连接原基线。"
              "粗筛理由和映射依据也保存在同一行，便于 lead 复审。", ""]
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"written {OUT} ({len(lines)} lines); counts={dict(counts)}")


if __name__ == "__main__":
    main()
