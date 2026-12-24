#!/usr/bin/env python3
"""Build the world-sim knowledge graph from the TSV seed tables.

Inputs:
  data/knowledge/seed/01_food_life.tsv ... 06_institutions_arts.tsv  (6 cols)
  data/knowledge/seed/07_books.tsv                                    (8 cols)
  data/knowledge/skills_catalog.json
  data/knowledge/aliases.json (optional; canonical-name aliases)

Outputs:
  data/knowledge/tech_tools.jsonl
  data/knowledge/books.jsonl
  data/knowledge/skills.json
  data/knowledge/graph.json
  data/knowledge/validation_report.json
  data/knowledge/validation_report.md
"""
from __future__ import annotations

import csv
import difflib
import json
import re
import sys
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOW = ROOT / "data" / "knowledge"
SEED = KNOW / "seed"

TECH_FILES = [
    ("00_bridges.tsv", "公共基础节点（桥接）"),
    ("01_food_life.tsv", "食物、纺织与轻工"),
    ("02_metals_energy.tsv", "采矿、冶金与能源"),
    ("03_machines_build.tsv", "机械、仪器与建筑"),
    ("04_chem_med.tsv", "化工、材料与医药"),
    ("05_transport_info.tsv", "交通、通信与信息技术"),
    ("06_institutions_arts.tsv", "制度、商业、军事与艺术"),
]
BOOK_FILE = "07_books.tsv"


def norm(s: str) -> str:
    s = (s or "").strip()
    s = s.strip("《》\"'“”")
    s = re.sub(r"\s+", "", s)
    return s


def clean_text(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def parse_year(s: str) -> int | None:
    s = (s or "").strip().replace("−", "-").replace("–", "-").replace("—", "-")
    s = s.replace("约", "").replace("左右", "").replace(",", "").replace("，", "")
    if not s:
        return None
    m = re.match(r"^前\s*(\d+)", s)
    if m:
        return -int(m.group(1))
    m = re.match(r"^(-?\d+)", s)
    if m:
        return int(m.group(1))
    return None


def split_list(s: str) -> list[str]:
    s = (s or "").strip()
    if not s or s in {"无", "—", "-", "无前置", "暂无"}:
        return []
    out = []
    for p in re.split(r"[;；]", s):
        p = p.strip().strip("。")
        if not p or p in {"无", "—", "-", "无前置"}:
            continue
        out.append(p)
    return out


def read_rows(path: Path, ncols: int):
    rows, bad = [], []
    if not path.exists():
        return rows, [{"line": 0, "error": "file_missing", "raw": str(path)}]
    text = path.read_text(encoding="utf-8-sig")
    for lineno, raw in enumerate(text.splitlines(), 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        try:
            parts = next(csv.reader([raw], delimiter="\t"))
        except Exception:
            parts = raw.split("\t")
        parts = [p.strip() for p in parts]
        if not any(parts):
            continue
        if lineno == 1 and norm(parts[0]) in {"name", "名称", "title", "书名", "条目", "工具", "技术"}:
            continue
        if all(set(p) <= set("-—: =") for p in parts if p):
            continue
        if len(parts) < ncols:
            bad.append({"line": lineno, "error": f"expected {ncols} columns, got {len(parts)}", "raw": raw[:300]})
            continue
        if len(parts) > ncols:
            # Some writers put tabs inside the summary. Join the surplus columns into the semicolon-list last column
            # or the summary column, rather than dropping data.
            if ncols == 6:
                parts = parts[:4] + [" ".join(parts[4:-1])] + [parts[-1]]
            elif ncols == 8:
                parts = parts[:5] + [" ".join(parts[5:-2])] + parts[-2:]
        rows.append({"line": lineno, "cols": parts})
    return rows, bad


def main() -> int:
    errors, warnings, bad_rows, duplicates = [], [], [], []
    tech_rows, books_rows = [], []

    for fname, category in TECH_FILES:
        rows, bad = read_rows(SEED / fname, 6)
        bad_rows.extend({"file": fname, **b} for b in bad)
        for r in rows:
            c = r["cols"]
            name, raw_year, region, modes, summary, req = c[0], c[1], c[2], c[3], c[4], c[5]
            year = parse_year(raw_year)
            if not name or year is None or not region or not modes or not summary:
                bad_rows.append({"file": fname, "line": r["line"], "error": "missing_field_or_bad_year", "raw": "\t".join(c)[:300]})
                continue
            tech_rows.append({
                "file": fname, "line": r["line"], "category": category,
                "name": name.strip(), "year": year, "region": clean_text(region),
                "modes": [x.strip() for x in re.split(r"[;；]", modes) if x.strip()],
                "summary": clean_text(summary), "requires_raw": split_list(req),
            })

    brows, bbad = read_rows(SEED / BOOK_FILE, 8)
    bad_rows.extend({"file": BOOK_FILE, **b} for b in bbad)
    for r in brows:
        c = r["cols"]
        title, raw_year, region, author, field, summary, req, links = c
        year = parse_year(raw_year)
        if not title or year is None or not region or not author or not field or not summary:
            bad_rows.append({"file": BOOK_FILE, "line": r["line"], "error": "missing_field_or_bad_year", "raw": "\t".join(c)[:300]})
            continue
        books_rows.append({
            "file": BOOK_FILE, "line": r["line"], "title": title.strip(), "year": year,
            "region": clean_text(region), "author": clean_text(author), "field": clean_text(field),
            "summary": clean_text(summary), "requires_raw": split_list(req), "links_raw": split_list(links),
        })

    # Duplicate tech rows are merged: earliest year wins (then the more detailed
    # summary); requirements and modes are unioned so no seed data is dropped.
    # Duplicate book titles remain data errors: two different books may share a title.
    duplicate_merges: list[dict] = []
    techs: dict[str, dict] = {}
    for r in tech_rows:
        k = norm(r["name"])
        if k not in techs:
            techs[k] = r
            continue
        old = techs[k]
        old_key = (old["year"], -len(old["summary"]), -len(old["modes"]))
        new_key = (r["year"], -len(r["summary"]), -len(r["modes"]))
        keep, other = (old, r) if old_key <= new_key else (r, old)
        merged = dict(keep)
        merged["requires_raw"] = list(dict.fromkeys(keep["requires_raw"] + other["requires_raw"]))
        merged["modes"] = list(dict.fromkeys(keep["modes"] + other["modes"]))
        merged["merged_sources"] = list(dict.fromkeys(
            (keep.get("merged_sources") or [f'{keep["file"]}:{keep["line"]}'])
            + [f'{other["file"]}:{other["line"]}']
        ))
        techs[k] = merged
        duplicate_merges.append({
            "kind": "tech", "name": r["name"],
            "kept_file": keep["file"], "kept_line": keep["line"], "kept_year": keep["year"],
            "merged": [{"file": other["file"], "line": other["line"], "year": other["year"],
                        "summary": other["summary"], "requires_raw": other["requires_raw"]}],
            "result_requires_raw": merged["requires_raw"],
        })
    books: dict[str, dict] = {}
    for r in books_rows:
        k = norm(r["title"])
        if k in books:
            duplicates.append({"kind": "book", "name": r["title"], "kept_file": books[k]["file"], "kept_line": books[k]["line"], "dup_file": r["file"], "dup_line": r["line"]})
            continue
        books[k] = r

    # Stable IDs in seed order.
    for i, r in enumerate(techs.values(), 1):
        r["id"] = f"T{i:04d}"
        r["kind"] = "tech"
    for i, r in enumerate(books.values(), 1):
        r["id"] = f"B{i:04d}"
        r["kind"] = "book"

    aliases_path = KNOW / "aliases.json"
    aliases_raw = json.loads(aliases_path.read_text(encoding="utf-8")) if aliases_path.exists() else {}
    # accept either {"bad": "good"} or {"bad": ["good", ...]}
    aliases: dict[str, list[str]] = {}
    for bad, good in aliases_raw.items():
        if isinstance(good, str):
            good = [good]
        aliases[norm(bad)] = [norm(x) for x in good]

    def resolve(raw: str):
        k = norm(raw)
        tried = []
        for cand in [k] + aliases.get(k, []):
            tried.append(cand)
            if cand in techs:
                return techs[cand], tried
            if cand in books:
                return books[cand], tried
        # tolerate trailing explanatory parentheses
        k2 = norm(re.sub(r"[（(].*?[）)]", "", raw))
        for cand in [k2] + aliases.get(k2, []):
            if cand in techs:
                return techs[cand], tried + [cand]
            if cand in books:
                return books[cand], tried + [cand]
        return None, tried

    all_names = list(techs.keys()) + list(books.keys())
    unresolved_requires, unresolved_links = [], []

    def attach(node: dict, raw: str):
        hit, tried = resolve(raw)
        if hit:
            return hit
        cands = difflib.get_close_matches(norm(raw), all_names, n=5, cutoff=0.4)
        candidates = []
        for c in cands:
            target = techs.get(c) or books.get(c)
            candidates.append({"name": target.get("name", target.get("title")), "id": target["id"]})
        unresolved_requires.append({"from_id": node["id"], "from_name": node.get("name", node.get("title")), "raw": raw, "candidates": candidates})
        return None

    for t in techs.values():
        ids, names = [], []
        for raw in t["requires_raw"]:
            hit = attach(t, raw)
            if hit:
                ids.append(hit["id"]); names.append(hit.get("name", hit.get("title")))
        t["requires_ids"] = list(dict.fromkeys(ids))
        t["requires_names"] = [n for n, _ in zip(names, ids)]
        t.pop("requires_raw", None)
        t.pop("file", None); t.pop("line", None)

    for b in books.values():
        ids, names = [], []
        for raw in b["requires_raw"]:
            hit = attach(b, raw)
            if hit:
                ids.append(hit["id"]); names.append(hit.get("name", hit.get("title")))
        b["requires_ids"] = list(dict.fromkeys(ids))
        b["linked_tech_ids"], b["linked_tech_names"] = [], []
        for raw in b["links_raw"]:
            hit, tried = resolve(raw)
            if hit and hit["kind"] == "tech":
                b["linked_tech_ids"].append(hit["id"]); b["linked_tech_names"].append(hit["name"])
            else:
                cands = difflib.get_close_matches(norm(raw), list(techs.keys()), n=5, cutoff=0.4)
                unresolved_links.append({"from_id": b["id"], "from_name": b["title"], "raw": raw,
                                         "candidates": [{"name": techs[c]["name"], "id": techs[c]["id"]} for c in cands]})
        b["linked_tech_ids"] = list(dict.fromkeys(b["linked_tech_ids"]))
        b["linked_tech_names"] = list(dict.fromkeys(b["linked_tech_names"]))
        b.pop("requires_raw", None); b.pop("links_raw", None)
        b.pop("file", None); b.pop("line", None)

    # ---------------- skill classification ----------------
    def skill_of(text: str, file_key: str) -> str:
        t = text
        if file_key == "01":
            for sid, pat in [
                ("F03", r"渔|捕鱼|鱼钩|渔网|鱼叉|鱼篓|养殖"),
                ("F02", r"猎|陷阱|弓箭|投矛|标枪|弹弓|长矛"),
                ("F01", r"采集|采摘"),
                ("F05", r"畜牧|驯化|驯养|放牧|圈养|牛栏|马厩|饲料"),
                ("F08", r"育种|选种|杂交|嫁接|良种"),
                ("F09", r"农药|杀虫|植物保护|护林|林业|林场|植树"),
                ("F07", r"酿|酒|酱|醋|发酵|奶酪|乳酪|泡菜|酱菜"),
                ("F06", r"磨|碾|臼|保存|腌|熏|罐|冷藏|干燥|烘|烤|面包|豆腐|乳制品|制糖|榨油|制盐"),
                ("F04", r"犁|耕|锄|镰|耒|耜|播种|稻|麦|田|灌溉|轮作|农家肥|垄|农业|水稻|小麦|粟|梯田|坎儿井|水车|石铲|石镰"),
                ("L01", r"纺|纱|缫|脱胶|梳棉|捻线|纤维|丝|麻纤|毛线"),
                ("L02", r"织机|织造|织布|针织|提花|腰机|织"),
                ("L03", r"染|漂白|靛|媒染"),
                ("L04", r"衣|缝|鞋|帽|服装|纽扣|针|裁"),
                ("L05", r"革|鞣|毛皮|皮革|皮"),
                ("L06", r"竹|木|编|筐|席|伞|扇|灯|雕刻|漆|篮"),
            ]:
                if re.search(pat, t):
                    return sid
            return "F04"
        if file_key == "02":
            for sid, pat in [
                ("M02", r"选矿|洗选|淘金|破碎|球磨|焙烧|精选|富集"),
                ("M01", r"采矿|矿井|探矿|矿车|通风|排水|凿岩|井巷|露天|淘金|采金"),
                ("M04", r"铸造|铸件|铸模|砂型|失蜡|泥范|铸"),
                ("M07", r"焊|铆"),
                ("M08", r"淬火|回火|渗碳|热处理|表面|电镀|镀"),
                ("M06", r"车床|铣床|刨床|钻床|磨床|镗床|切削|金属加工|机床"),
                ("M05", r"锻造|锻打|锻|轧钢|轧制|轧机|拉丝|挤压|冲压"),
                ("M03", r"冶炼|炼铁|炼钢|炼铜|炼锡|炼铅|炼锌|炼铝|高炉|平炉|转炉|鼓风|吹炼|坩埚|炼金|炼银"),
                ("E04", r"内燃|柴油|汽油机|燃气机|燃气轮|喷气"),
                ("E03", r"蒸汽|锅炉|汽轮机"),
                ("E05", r"发电机|电动机|电池|变压器|输电|电网|发电|电灯|蓄电池|伏打|电化学|电炉|电解"),
                ("E06", r"石油|炼油|天然气|核|铀|油井|裂化|油页岩|油井|油田"),
                ("E02", r"水车|水轮|风车|水磨|水排|风力|风箱"),
                ("E01", r"炉|窑|焦炭|木炭|生火|钻木取火|火塘|反射炉"),
            ]:
                if re.search(pat, t):
                    return sid
            return "M03"
        if file_key == "03":
            for sid, pat in [
                ("I05", r"显微镜|望远镜|透镜|光学|镜头|照相机|照相|摄影|潜望"),
                ("I03", r"钟|表|摆锤|游丝|擒纵|精密"),
                ("I04", r"温度计|压力表|仪器|仪表|度量衡|天平|砝码|尺|秤|六分仪|象限仪|指南针|罗盘|气压计|湿度计|水表|量筒"),
                ("C05", r"供水|排水|下水道|自来水|管道|卫生|厕所|马桶|喷泉|浴场"),
                ("C03", r"水利|堤|坝|闸|渠|桥|路|隧道|运河|水库|港|码头|渡槽|水闸|护岸"),
                ("C02", r"混凝土|水泥|砖|石|拱|穹|砌|瓦|石灰|砂浆|夯土"),
                ("C04", r"设计|测绘|制图|建筑|图纸|比例|城市规划"),
                ("C01", r"木构|榫|梁|柱|屋|木工|锯|刨|屋架|框架|脚手架"),
                ("M06", r"车床|铣床|刨床|钻床|磨床|镗床|金属加工|机床"),
                ("I01", r"齿轮|轴承|传动|连杆|曲柄|凸轮|起重机|吊车|泵|阀门|风机|压缩机|液压|气动|机器|机械|螺纹|弹簧|滑轮|杠杆|斜面|螺旋|轮轴|车架|机架|铆接"),
                ("I02", r"维修|操作|装配|流水线|机床"),
            ]:
                if re.search(pat, t):
                    return sid
            return "I01"
        if file_key == "04":
            for sid, pat in [
                ("D02", r"外科|麻醉|手术|止血|缝合|截肢|消毒|钳|柳叶刀|接骨"),
                ("D03", r"护理|助产|接生|产科|护士|产钳"),
                ("D04", r"药物|药学|制剂|青霉素|抗生素|阿司匹林|奎宁|制药|药物学|疫苗?$"),
                ("D05", r"疫苗|检疫|隔离|防疫|公共卫生|接种|蚊|病媒|卫生|口罩"),
                ("D06", r"化验|检验|X光|X射线|影像|血型|显微镜"),
                ("D01", r"诊断|内科|听诊|血压|体温|望闻问切|针灸|中医"),
                ("H06", r"火药|炸药|雷管|起爆|硝化|炸药|点火"),
                ("H04", r"化肥|肥料|氮肥|磷肥|钾肥|农药|杀虫|除草剂"),
                ("H01", r"陶|瓷|釉|玻璃|搪瓷|琉璃"),
                ("H05", r"石油|炼油|煤炭|炼焦|煤化工|裂化|煤焦油|油页岩"),
                ("H03", r"橡胶|塑料|人造纤维|合成纤维|染料|高分子|赛璐珞|酚醛|尼龙|涤纶|粘胶|聚乙烯|聚氯乙烯"),
                ("H02", r"酸|碱|盐|硫酸|纯碱|烧碱|氯|苏打|碳酸|氨|合成氨|电解|制碱|漂白粉|泻盐"),
            ]:
                if re.search(pat, t):
                    return sid
            return "H02"
        if file_key == "05":
            for sid, pat in [
                ("T03", r"铁路|机车|钢轨|轨道|列车|地铁"),
                ("T04", r"汽车|轮胎|公路|交通信号|交通|自行车|摩托"),
                ("T05", r"飞机|航空|热气球|飞艇|滑翔机|直升机|风筝"),
                ("T06", r"电报|电话|无线电|雷达|邮政|通信|传真|卫星|光通信"),
                ("T08", r"摄影|电影|照相|录像|胶片|显影|电视"),
                ("T09", r"计算机|算盘|穿孔卡|计算|程序|软件|晶体管|集成电路|数据|打字机|密码"),
                ("T10", r"留声机|录音|广播|扬声器|麦克风|电唱|磁带"),
                ("T07", r"印刷|活字|出版|印刷机|铅字|造纸|纸|书籍装订"),
                ("T02", r"船|帆|舵|桨|锚|指南针|航海|水密|龙骨|轮船|汽船|舟"),
                ("T01", r"道路|驿|马|车|轮|辐|辕|桥|隧道|索道"),
            ]:
                if re.search(pat, t):
                    return sid
            return "T01"
        if file_key == "06":
            for sid, pat in [
                ("S01", r"会计|记账|复式|审计|簿记"),
                ("S02", r"货币|银行|金融|保险|股票|证券|纸币|铸币|信用|钱庄|票号|汇票|期货"),
                ("S03", r"贸易|商业|市场|公司|营销|行会|关税|广告"),
                ("S05", r"法律|契约|仲裁|宪法|法典|法学|诉讼"),
                ("S06", r"学校|大学|教育|学术|书院|科举|考试|图书馆|博物馆"),
                ("S07", r"税|公共|福利|治安|救助|警察|社会保障|消防|邮政|市政|公共卫生"),
                ("S09", r"枪|炮|火器|弹药|坦克|手榴弹|地雷|火箭筒"),
                ("S10", r"筑城|堡垒|城墙|工事|堑壕|要塞|烽火台"),
                ("S11", r"海军|战舰|舰|海防|水师"),
                ("S08", r"步兵|骑兵|弓|箭|矛|剑|铠甲|马镫|弩|盾|骑兵|战车|投石"),
                ("A01", r"绘画|壁画|油画|版画|水彩|素描|透视|壁画"),
                ("A02", r"雕塑|雕刻|玉|工艺|陶塑|漆器|青铜器|制陶"),
                ("A03", r"乐|琴|笛|钟|鼓|乐器|律|戏曲音乐"),
                ("A04", r"文学|诗|小说|散文|史诗|写作|戏剧文学"),
                ("A05", r"戏剧|戏|舞|表演|歌剧|戏曲|木偶|杂技"),
                ("A06", r"体育|棋|牌|球|娱乐|奥林匹克|节日|武术|摔跤|射箭比赛"),
                ("S04", r"管理|行政|官僚|工厂制度|流水线|科学管理|泰勒制|组织|行省|文官"),
            ]:
                if re.search(pat, t):
                    return sid
            return "S04"
        return "G01"

    skills_data = json.loads((KNOW / "skills_catalog.json").read_text(encoding="utf-8"))
    skills = skills_data["skills"]
    skill_by_id = {s["id"]: s for s in skills}
    overrides_path = KNOW / "skill_overrides.json"
    skill_overrides = json.loads(overrides_path.read_text(encoding="utf-8")) if overrides_path.exists() else {}
    for _name, _sid in skill_overrides.items():
        if _sid not in skill_by_id:
            raise SystemExit(f"ERROR: skill_overrides.json maps {_name} to unknown skill id {_sid}")
    override_applied = 0
    override_missing = []
    tech_names = {t["name"] for t in techs.values()}
    override_missing = sorted(n for n in skill_overrides if n not in tech_names)
    for t in techs.values():
        base_sid = skill_of(t["name"] + " " + t["summary"], t["file_key"] if "file_key" in t else next(f[:2] for f, _ in TECH_FILES if _ == t["category"]))
        sid = skill_overrides.get(t["name"], base_sid)
        if sid != base_sid:
            override_applied += 1
        t["skill_id"] = [sid]
        t["skill_names"] = [skill_by_id[sid]["name"]]
        t["domain"] = skill_by_id[sid]["domain"]

    # per-skill membership
    for s in skills:
        s["tech_ids"] = []
        s["tech_names"] = []
    for t in techs.values():
        for sid in t["skill_id"]:
            skill_by_id[sid]["tech_ids"].append(t["id"]); skill_by_id[sid]["tech_names"].append(t["name"])

    # ---------------- edges, cycles, chronology ----------------
    id_map = {}
    for x in list(techs.values()) + list(books.values()):
        id_map[x["id"]] = x

    edges = []
    seen_edges = set()
    def add_edge(src, dst, kind):
        k = (src, dst, kind)
        if k not in seen_edges:
            seen_edges.add(k)
            edges.append({"from": src, "to": dst, "kind": kind})

    for t in techs.values():
        for rid in t["requires_ids"]:
            add_edge(rid, t["id"], "prerequisite")
    for b in books.values():
        for rid in b["requires_ids"]:
            add_edge(rid, b["id"], "prerequisite")
        for rid in b["linked_tech_ids"]:
            add_edge(b["id"], rid, "knowledge_link")

    def cycle_info(edge_list):
        adj = defaultdict(list); indeg = defaultdict(int); nodes = set()
        for e in edge_list:
            adj[e["from"]].append(e["to"]); indeg[e["to"]] += 1; nodes.update((e["from"], e["to"]))
        q = deque([n for n in nodes if indeg[n] == 0]); visited = 0
        while q:
            u = q.popleft(); visited += 1
            for v in adj[u]:
                indeg[v] -= 1
                if indeg[v] == 0: q.append(v)
        leftover = [n for n in nodes if indeg[n] > 0]
        # Return one concrete cycle among leftover nodes.
        path = []
        if leftover:
            s = leftover[0]; stack = [(s, [s])]; seen = set()
            while stack:
                u, p = stack.pop()
                if u in seen: continue
                seen.add(u)
                for v in adj[u]:
                    if v in p:
                        return leftover, p[p.index(v):] + [v]
                    stack.append((v, p + [v]))
        return leftover, None

    req_edges = [e for e in edges if e["kind"] == "prerequisite"]
    leftover_requires, cycle_req = cycle_info(req_edges)
    leftover_all, cycle_all = cycle_info(edges)

    chron = []
    for e in req_edges:
        a, b = id_map[e["from"]], id_map[e["to"]]
        ya, yb = a["year"], b["year"]
        if ya > yb:
            chron.append({"from_id": a["id"], "from": a.get("name", a.get("title")), "from_year": ya,
                          "to_id": b["id"], "to": b.get("name", b.get("title")), "to_year": yb, "delta": ya - yb})
    chron_links = []
    for e in edges:
        if e["kind"] == "knowledge_link":
            a, b = id_map[e["from"]], id_map[e["to"]]
            if a["year"] > b["year"]:
                chron_links.append({"from": a.get("title"), "from_year": a["year"], "to": b.get("name"), "to_year": b["year"]})

    skill_zero = [{"id": s["id"], "name": s["name"], "domain": s["domain"]} for s in skills if not s["tech_ids"]]

    # top-level DAG depth (prerequisite edges only) by year ascending; report longest chain.
    topo = []
    nodes = list(id_map)
    indeg = {n: 0 for n in nodes}; adj = defaultdict(list)
    for e in req_edges:
        adj[e["from"]].append(e["to"]); indeg[e["to"]] += 1
    q = deque([n for n in nodes if indeg[n] == 0])
    while q:
        u = q.popleft(); topo.append(u)
        for v in adj[u]:
            indeg[v] -= 1
            if indeg[v] == 0: q.append(v)
    depth = {n: 0 for n in nodes}; parent = {}
    for u in topo:
        for v in adj[u]:
            if depth[u] + 1 > depth[v]:
                depth[v] = depth[u] + 1; parent[v] = u
    deepest = max(depth, key=depth.get) if depth else None
    chain = []
    x = deepest
    while x:
        chain.append(x); x = parent.get(x)
    chain.reverse()

    # ---------------- coverage stats ----------------
    def era_of(y: int) -> str:
        if y < -3000: return "前10000–前3001"
        if y < -1000: return "前3000–前1001"
        if y < 1: return "前1000–公元1"
        if y <= 500: return "1–500"
        if y <= 1500: return "501–1500"
        if y <= 1750: return "1501–1750"
        if y <= 1850: return "1751–1850"
        if y <= 1900: return "1851–1900"
        if y <= 1950: return "1901–1950"
        return "1951以后"

    era_order = ["前10000–前3001", "前3000–前1001", "前1000–公元1", "1–500", "501–1500", "1501–1750", "1751–1850", "1851–1900", "1901–1950", "1951以后"]
    era_counts = Counter(era_of(t["year"]) for t in techs.values())
    era_table = [{"era": e, "techs": era_counts.get(e, 0)} for e in era_order if era_counts.get(e, 0)]
    domain_counts = Counter(t["domain"] for t in techs.values())
    book_era_counts = Counter(era_of(b["year"]) for b in books.values())
    book_era_table = [{"era": e, "books": book_era_counts.get(e, 0)} for e in era_order if book_era_counts.get(e, 0)]
    book_link_coverage = {
        "books_total": len(books),
        "books_with_knowledge_link": sum(1 for b in books.values() if b["linked_tech_ids"]),
        "books_without_knowledge_link": sum(1 for b in books.values() if not b["linked_tech_ids"]),
        "techs_with_incoming_book_link": len({tid for b in books.values() for tid in b["linked_tech_ids"]}),
    }

    # Unresolved duplicates by raw names (names in bad_rows / duplicates are errors)
    # Also list unused skills? zero-skill skills above.
    errs = []
    if bad_rows: errs.append(f"bad_rows={len(bad_rows)}")
    if duplicates: errs.append(f"duplicates={len(duplicates)}")
    if unresolved_requires: errs.append(f"unresolved_requires={len(unresolved_requires)}")
    if unresolved_links: errs.append(f"unresolved_links={len(unresolved_links)}")
    if cycle_req or cycle_all: errs.append("cycle_detected")
    if chron: errs.append(f"chronology_violations={len(chron)}")

    # ---------------- write outputs ----------------
    now = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")

    tech_out = []
    for t in techs.values():
        tech_out.append({
            "id": t["id"], "name": t["name"], "year": t["year"], "era": era_of(t["year"]),
            "category": t["category"], "domain": t["domain"],
            "region": t["region"], "modes": t["modes"], "summary": t["summary"],
            "skill_ids": t["skill_id"], "skill_names": t["skill_names"],
            "requires": t["requires_ids"], "requires_names": t["requires_names"],
            "merged_sources": t.get("merged_sources", []),
        })
    book_out = []
    for b in books.values():
        book_out.append({
            "id": b["id"], "title": b["title"], "year": b["year"], "era": era_of(b["year"]),
            "region": b["region"], "author": b["author"], "field": b["field"], "summary": b["summary"],
            "requires": b["requires_ids"], "linked_tech_ids": b["linked_tech_ids"], "linked_tech_names": b["linked_tech_names"],
        })

    def write_jsonl(path, items):
        path.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in items) + "\n", encoding="utf-8")

    write_jsonl(KNOW / "tech_tools.jsonl", tech_out)
    write_jsonl(KNOW / "books.jsonl", book_out)

    skills_out = {
        "version": skills_data.get("version", "0.1"), "generated": now,
        "note": skills_data.get("note", ""), "layers": skills_data.get("layers", {}),
        "skills": [{k: s.get(k) for k in ["id", "layer", "domain", "name", "definition", "tech_count"]} | {"tech_count": len(s["tech_ids"]), "tech_ids": s["tech_ids"], "tech_names": s["tech_names"]} for s in skills],
    }
    (KNOW / "skills.json").write_text(json.dumps(skills_out, ensure_ascii=False, indent=2), encoding="utf-8")

    graph = {
        "meta": {"version": "0.1", "generated": now, "tech_count": len(techs), "book_count": len(books), "edge_count": len(edges), "skill_count": len(skills),
                 "note": "tech/书籍为种子表；需经过史实审查后再作为模拟参数。"},
        "nodes": [{"id": t["id"], "kind": "tech", "name": t["name"], "year": t["year"], "domain": t["domain"]} for t in techs.values()]
                + [{"id": b["id"], "kind": "book", "name": b["title"], "year": b["year"], "field": b["field"]} for b in books.values()],
        "edges": edges,
    }
    (KNOW / "graph.json").write_text(json.dumps(graph, ensure_ascii=False, indent=2), encoding="utf-8")

    report = {
        "generated": now, "passed": len(errs) == 0, "errors": errs,
        "counts": {"tech": len(techs), "books": len(books), "edges": len(edges), "prerequisite_edges": len(req_edges),
                   "knowledge_link_edges": len(edges) - len(req_edges), "skills": len(skills),
                   "techs_with_skill": sum(1 for t in techs.values() if t["skill_id"])},
        "bad_rows": bad_rows, "duplicates": duplicates, "duplicate_merges": duplicate_merges,
        "unresolved_requires": unresolved_requires, "unresolved_links": unresolved_links,
        "cycles_requires": {"leftover_count": len(leftover_requires), "cycle": cycle_req},
        "cycles_all_edges": {"leftover_count": len(leftover_all), "cycle": cycle_all},
        "chronology_violations": chron, "book_link_chronology_warnings": chron_links[:200],
        "skill_zero": skill_zero,
        "skill_overrides_applied": override_applied, "skill_overrides_missing": override_missing,
        "era_table": era_table, "book_era_table": book_era_table,
        "book_link_coverage": book_link_coverage,
        "domain_table": [{"domain": d, "techs": n} for d, n in domain_counts.most_common()],
        "longest_chain_length": len(chain), "longest_chain": [id_map[x].get("name", id_map[x].get("title")) for x in chain],
        "skill_catalog": [{"id": s["id"], "name": s["name"], "domain": s["domain"], "tech_count": len(s["tech_ids"])} for s in skills],
    }
    (KNOW / "validation_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    md = []
    md.append("# 知识图谱验证报告 v0.1\n")
    md.append(f"- 生成时间：{now}\n- 结果：{'PASS' if report['passed'] else 'FAIL'}（{'; '.join(errs) if errs else '无错误'}）\n")
    md.append(f"- 技术—工具节点：**{len(techs)}**\n- 书籍：**{len(books)}**\n- 边：**{len(edges)}**（前置 {len(req_edges)}，书籍→技术知识 links {len(edges)-len(req_edges)}）\n- 技能：**{len(skills)}**（有技术挂载 {sum(1 for s in skills if s['tech_ids'])}/{len(skills)}）\n")
    md.append(f"- 书籍→技术知识链接：{book_link_coverage['books_with_knowledge_link']}/{book_link_coverage['books_total']} 本书至少关联到 1 个技术；涉及 {book_link_coverage['techs_with_incoming_book_link']} 个技术。\n")
    md.append("\n## 时代分布（技术）\n\n| 时代 | 技术数 |\n|---|---:|\n" + "\n".join(f"| {r['era']} | {r['techs']} |" for r in era_table) + "\n")
    md.append("\n## 领域分布（技术）\n\n| 领域 | 技术数 |\n|---|---:|\n" + "\n".join(f"| {r['domain']} | {r['techs']} |" for r in report["domain_table"]) + "\n")
    md.append("\n## 书籍时代分布\n\n| 时代 | 书籍数 |\n|---|---:|\n" + "\n".join(f"| {r['era']} | {r['books']} |" for r in book_era_table) + "\n")
    md.append("\n## 最长前置链\n\n" + " → ".join(report["longest_chain"]) + f"\n\n（长度 {len(chain)}）\n")
    md.append("\n## 校验失败项 / 警告\n\n")
    md.append(f"- bad_rows: {len(bad_rows)}\n- duplicates（未解决）: {len(duplicates)}\n- duplicate_merges（技术重名已合并）: {len(duplicate_merges)}\n- unresolved_requires: {len(unresolved_requires)}\n- unresolved_links: {len(unresolved_links)}\n- cycles_requires: leftover={len(leftover_requires)}\n- cycles_all_edges: leftover={len(leftover_all)}\n- chronology_violations: {len(chron)}\n")
    md.append(f"- book_link_chronology_warnings（说明性，不计为错误）: {len(chron_links)}\n")
    md.append("- 说明：`cycles_all_edges` 统计包含 `knowledge_link` 软边；硬前置 DAG 无环即可。书籍→技术的 `knowledge_link` 表示「书中系统记载/提出/推动」的软关系，通常书晚于技术，因此不参与硬前置环校验。\n")
    if skill_zero:
        md.append("- 尚无技术挂载的技能：" + "、".join(s["name"] for s in skill_zero) + "\n")
    if unresolved_requires:
        md.append("\n### unresolved_requires\n\n| 来源 | 原前置 | 候选 |\n|---|---|---|\n")
        for u in unresolved_requires[:200]:
            md.append(f"| {u['from_name']} | {u['raw']} | " + "；".join(c["name"] for c in u["candidates"]) + " |\n")
    if unresolved_links:
        md.append("\n### unresolved_links\n\n| 来源书 | 原技术 | 候选 |\n|---|---|---|\n")
        for u in unresolved_links[:200]:
            md.append(f"| {u['from_name']} | {u['raw']} | " + "；".join(c["name"] for c in u["candidates"]) + " |\n")
    if chron:
        md.append("\n### chronology_violations\n\n| 前置 | 年 | 依赖方 | 年 | 差值 |\n|---|---:|---|---:|---:|\n")
        for c in chron[:200]:
            md.append(f"| {c['from']} | {c['from_year']} | {c['to']} | {c['to_year']} | {c['delta']} |\n")
    if cycle_all and not cycle_req:
        md.append("\n- 全边图（含知识链接）有回环，但硬前置图无环；见 cycles_all_edges。\n")
    (KNOW / "validation_report.md").write_text("".join(md), encoding="utf-8")

    print(f"techs={len(techs)} books={len(books)} edges={len(edges)} skills={len(skills)}")
    print(f"bad_rows={len(bad_rows)} duplicates={len(duplicates)} unresolved_requires={len(unresolved_requires)} unresolved_links={len(unresolved_links)}")
    print(f"cycles_requires={len(leftover_requires)} cycles_all={len(leftover_all)} chronology_violations={len(chron)} skill_zero={len(skill_zero)}")
    print(f"skill_overrides_applied={override_applied} skill_overrides_missing={override_missing}")
    if errs:
        print("FAIL:", "; ".join(errs))
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
