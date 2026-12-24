# -*- coding: utf-8 -*-
"""知识数据独立只读校验器。

默认不写任何文件；需要时显式传 --report PATH。
覆盖：tech/book/skill 计数、ID 唯一、引用悬空、前置 DAG、技能覆盖/零挂载、
知识链接覆盖、重复书名/作者名（作者重名仅提示，不判错）。
"""
from __future__ import annotations

import argparse
import collections
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOW = ROOT / "data" / "knowledge"


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def main() -> int:
    ap = argparse.ArgumentParser(description="知识数据独立只读校验")
    ap.add_argument("--knowledge-dir", type=Path, default=KNOW)
    ap.add_argument("--report", type=Path, default=None, help="可选：写入 Markdown 报告的路径")
    ap.add_argument("--no-report", action="store_true", help="即使给了 --report 也不写")
    args = ap.parse_args()
    K = args.knowledge_dir

    tech = load_jsonl(K / "tech_tools.jsonl")
    books = load_jsonl(K / "books.jsonl")
    skills_doc = json.loads((K / "skills.json").read_text(encoding="utf-8"))
    skills = skills_doc.get("skills", [])
    graph = json.loads((K / "graph.json").read_text(encoding="utf-8"))
    report = json.loads((K / "validation_report.json").read_text(encoding="utf-8"))

    errors: list[str] = []
    warnings: list[str] = []
    checks: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str = "") -> None:
        checks.append((name, bool(ok), detail))
        if not ok:
            errors.append(f"{name}: {detail}")

    tech_by_id = {t["id"]: t for t in tech}
    book_by_id = {b["id"]: b for b in books}
    skill_by_id = {s["id"]: s for s in skills}
    ids = [t["id"] for t in tech] + [b["id"] for b in books]
    id_counts = collections.Counter(ids)
    check("ID 唯一", all(v == 1 for v in id_counts.values()),
          "duplicates=" + str([k for k, v in id_counts.items() if v > 1][:20]))
    check("tech ID 前缀/格式", all(t["id"].startswith("T") and len(t["id"]) == 5 for t in tech), "")
    check("book ID 前缀/格式", all(b["id"].startswith("B") and len(b["id"]) == 5 for b in books), "")

    # Required content
    tech_required = ("id", "name", "year", "domain", "summary", "skill_ids")
    book_required = ("id", "title", "year", "field", "summary", "author")
    bad_tech = [t["id"] for t in tech if any(t.get(k) in (None, "", []) for k in tech_required)]
    bad_book = [b["id"] for b in books if any(b.get(k) in (None, "", []) for k in book_required)]
    check("tech 必填字段", not bad_tech, str(bad_tech[:20]))
    check("book 必填字段", not bad_book, str(bad_book[:20]))
    check("year 为整数", all(isinstance(x.get("year"), int) and not isinstance(x.get("year"), bool) for x in tech + books), "")
    check("tech 名称非空且字段类型", all(isinstance(t.get("name"), str) and t.get("name", "").strip() for t in tech), "")
    check("book 书名非空", all(isinstance(b.get("title"), str) and b.get("title", "").strip() for b in books), "")

    # References: tech.requires / books.requires / books.linked_tech_ids / skills.tech_ids
    unresolved: list[str] = []
    for t in tech:
        for r in t.get("requires", []):
            if r not in ids:
                unresolved.append(f"{t['id']}->{r}")
    for b in books:
        for r in b.get("requires", []):
            if r not in ids:
                unresolved.append(f"{b['id']}->{r}")
        for r in b.get("linked_tech_ids", []):
            if r not in tech_by_id:
                unresolved.append(f"{b['id']}->{r} (link)")
    for s in skills:
        for r in s.get("tech_ids", []):
            if r not in tech_by_id:
                unresolved.append(f"{s['id']}->{r} (skill)")
    check("引用无悬空", not unresolved, str(unresolved[:20]))

    # Skill coverage
    bad_skill = [t["id"] for t in tech if not t.get("skill_ids") or any(s not in skill_by_id for s in t.get("skill_ids", []))]
    check("每项技术有有效技能挂载", not bad_skill, str(bad_skill[:20]))
    skill_count_mismatch = []
    for s in skills:
        actual = sum(1 for t in tech if s["id"] in t.get("skill_ids", []))
        if actual != s.get("tech_count"):
            skill_count_mismatch.append(f"{s['id']}: declared={s.get('tech_count')} actual={actual}")
    check("skills.json 的 tech_count 一致", not skill_count_mismatch, str(skill_count_mismatch[:20]))
    tech_skill_count = sum(1 for t in tech if t.get("skill_ids"))
    zero_skills = sorted(s["id"] for s in skills if s.get("tech_count") == 0)
    check("techs_with_skill 计数一致", tech_skill_count == len(tech), f"{tech_skill_count}/{len(tech)}")

    # Graph structural checks
    nodes = graph.get("nodes", [])
    edges = graph.get("edges", [])
    node_ids = [n.get("id") for n in nodes]
    check("graph 节点 ID 唯一", len(node_ids) == len(set(node_ids)), "")
    graph_ids = set(node_ids)
    check("graph 节点等于 tech+book", graph_ids == set(ids), f"missing={len(set(ids)-graph_ids)} extra={len(graph_ids-set(ids))}")
    kind_counts = collections.Counter(e.get("kind") for e in edges)
    check("graph kind 仅 prerequisite/knowledge_link", set(kind_counts) <= {"prerequisite", "knowledge_link"}, str(kind_counts))
    dangling_edges = [e for e in edges if e.get("from") not in graph_ids or e.get("to") not in graph_ids]
    check("graph 边端点存在", not dangling_edges, str(dangling_edges[:5]))

    indeg = {k: 0 for k in graph_ids}
    adj: dict[str, list[str]] = {k: [] for k in graph_ids}
    for e in edges:
        if e.get("kind") == "prerequisite":
            a, b = e["from"], e["to"]
            if a in indeg and b in indeg:
                adj[a].append(b)
                indeg[b] += 1
    q = collections.deque([k for k, v in indeg.items() if v == 0])
    seen = 0
    while q:
        u = q.popleft()
        seen += 1
        for v in adj[u]:
            indeg[v] -= 1
            if indeg[v] == 0:
                q.append(v)
    check("prerequisite 子图无环", seen == len(graph_ids), f"leftover={len(graph_ids)-seen}")

    # Coverage stats
    linked_book_ids = {e["from"] for e in edges if e.get("kind") == "knowledge_link" and str(e.get("from", "")).startswith("B")}
    incoming_tech_ids = {e["to"] for e in edges if e.get("kind") == "knowledge_link" and str(e.get("to", "")).startswith("T")}
    books_with_link = sum(1 for b in books if b.get("linked_tech_ids"))
    counts_ok = (
        len(tech) == graph.get("meta", {}).get("tech_count")
        and len(books) == graph.get("meta", {}).get("book_count")
        and len(edges) == graph.get("meta", {}).get("edge_count")
        and len(skills) == graph.get("meta", {}).get("skill_count")
        and report.get("counts", {}).get("tech") == len(tech)
        and report.get("counts", {}).get("books") == len(books)
        and report.get("counts", {}).get("edges") == len(edges)
        and report.get("counts", {}).get("skills") == len(skills)
    )
    check("各文件计数一致", counts_ok,
          f"tech={len(tech)} book={len(books)} edges={len(edges)} skills={len(skills)}")
    check("report.passed 为真", report.get("passed") is True, str(report.get("errors"))[:200])
    check("report 无 pending unresolved", not report.get("unresolved_requires") and not report.get("unresolved_links"), "")
    check("report skill_zero 与独立计算一致", sorted(x["id"] for x in report.get("skill_zero", [])) == zero_skills,
          f"report={len(report.get('skill_zero', []))} actual={len(zero_skills)}")

    dup_titles = [k for k, v in collections.Counter(b["title"] for b in books).items() if v > 1]
    check("书名无重复", not dup_titles, str(dup_titles[:10]))
    author_counts = collections.Counter(b.get("author", "") for b in books)
    dup_authors = [(k, v) for k, v in author_counts.most_common() if v > 1]
    if dup_authors:
        warnings.append("作者重名（同名作者可能为同一人/不同人，仅提示）: " + ", ".join(f"{k}×{v}" for k, v in dup_authors[:20]))

    # Emit optional report
    report_path = None if args.no_report else args.report
    lines = ["# 知识数据独立只读校验报告", "", f"- 结果：{'PASS' if not errors else 'FAIL'}",
             f"- tech={len(tech)}；books={len(books)}；skills={len(skills)}；edges={len(edges)}",
             f"- 书有知识链接 {books_with_link}/{len(books)}；被知识链指向技术 {len(incoming_tech_ids)}；零挂载技能 {len(zero_skills)}",
             f"- 零挂载技能：{', '.join(zero_skills)}", "", "## 检查项", "", "| 检查 | 结果 | 备注 |", "|---|---|---|"]
    for name, ok, detail in checks:
        lines.append(f"| {name} | {'PASS' if ok else 'FAIL'} | {detail.replace('|', '/')[:300]} |")
    if warnings:
        lines += ["", "## 提示", ""] + [f"- {w}" for w in warnings]
    if errors:
        lines += ["", "## 错误", ""] + [f"- {e}" for e in errors]
    if report_path is not None:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"{'PASS' if not errors else 'FAIL'} counts: tech={len(tech)} books={len(books)} skills={len(skills)} edges={len(edges)}")
    print(f"zero_skill={len(zero_skills)} books_with_link={books_with_link} incoming_techs={len(incoming_tech_ids)}")
    print("report:", report_path if report_path is not None else "(not written; use --report PATH)")
    if errors:
        print("\n".join(errors[:30]))
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
