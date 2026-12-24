# -*- coding: utf-8 -*-
"""物件目录源数据的紧凑写法。仅用于生成/审阅设计数据，不是模拟代码。"""
import re


def M(name, lo, hi, unit, note=""):
    """材料输入：材料类别名 + 大致用量区间。"""
    return ("mat", name, lo, hi, unit, note)


def O(name, lo, hi, unit, note=""):
    """同表物件输入：物件名称 + 大致数量区间。"""
    return ("obj", name, lo, hi, unit, note)


def A(label, inputs, note=""):
    """替代配方（同一 recipe 的可互换材料/路线）。"""
    return {"label": label, "inputs": list(inputs), "note": note}


def R(inputs, unit="件", qty=1, fu="", alts=(), y="", by=None, waste="", note="", conf=None):
    """一条配方。alts 内每项同 A()。公共工程用 unit/fu 标每单位功能。"""
    return {
        "inputs": list(inputs),
        "unit": unit,
        "qty": qty,
        "fu": fu,
        "alts": list(alts),
        "y": y,
        "by": list(by) if by is not None else ["边角料/下脚料（可回用或作薪柴）"],
        "waste": waste,
        "note": note,
        "conf": conf,
    }


def P(name, steps, skills, tools, station, labor, days=None, site="", quality=None,
      techs=(), alts=(), conf="中"):
    """一道工艺：按顺序的步骤 + 技能 + 工具/工位 + 人工日/工期 + 条件 + 质量因素 + 技术引用。"""
    if isinstance(quality, str):
        quality = [q.strip() for q in re.split(r"[、；;]", quality) if q.strip()]
    return {
        "name": name,
        "steps": list(steps),
        "skills": list(skills),
        "tools": list(tools),
        "station": station,
        "labor": tuple(labor),
        "days": tuple(days) if days is not None else tuple(labor),
        "site": site,
        "quality": list(quality) if quality is not None else ["材料是否干燥纯净", "尺寸是否规整", "是否按工序完成"],
        "techs": list(techs),
        "alts": list(alts),
        "conf": conf,
    }
