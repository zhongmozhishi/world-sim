#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""构建「文明模拟项目」的资源基线（首版）。

输入：本文件里的资源目录（RESOURCES）和 567 个技术—资源的紧凑映射 DSL（MAPPING_TEXT）。
输出：data/resources/resources.jsonl、data/resources/tech_resource_inputs.jsonl
（validation_report.* 由 scripts/validate_resources.py 另行生成）。

只使用“历史/生产资料常识整理”的定性判断，没有可信定量参数。
本脚本只写 data/resources/ 下的两个 JSONL，不修改 data/knowledge/ 或 docs/。
"""
from __future__ import annotations

import json
import re
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWLEDGE = ROOT / "data" / "knowledge" / "tech_tools.jsonl"
OUT_DIR = ROOT / "data" / "resources"

CATEGORY_ZH = OrderedDict([
    ("land_water_condition", "土地/水域条件"),
    ("ambient_energy", "环境能量流"),
    ("natural_renewable", "天然可再生生物资源"),
    ("natural_nonrenewable", "天然不可再生矿藏与化石能源"),
    ("managed_bio", "驯化/栽培生物资源"),
    ("derived_intermediate", "中间材料/加工品/能源载体"),
])

VERSION = "0.1"

RESOURCES: list[dict] = []
_seq = 0


def R(key, name, category, unit, renewability, renewal_note, occurrence,
      spatial_form, world_hint, notes):
    """登记一个资源；ID 按登记顺序自动生成（R0001…）。"""
    global _seq
    _seq += 1
    assert category in CATEGORY_ZH, category
    RESOURCES.append({
        "id": f"R{_seq:04d}",
        "key": key,
        "name": name,
        "category": category,
        "category_zh": CATEGORY_ZH[category],
        "unit": unit,
        "renewability": renewability,
        "renewal_note": renewal_note,
        "occurrence": occurrence,
        "spatial_form": spatial_form,
        "world_hint": world_hint,
        "notes": notes,
    })


# ---------------------------------------------------------------------------
# A. 土地/水域条件（site_condition）：地块/水域本身的属性，不是可搬运库存
# ---------------------------------------------------------------------------
R("arable_land", "耕地条件", "land_water_condition",
  "适宜耕作面积（公顷当量）/ 0–1 适宜性", "condition",
  "土地条件不按年再生；过度耕作、侵蚀、盐渍化会让适宜性下降，恢复以年–十年计（未标定）。",
  "河谷阶地、冲积平原、黄土塬等坡缓、土层较厚、近水可灌的地块",
  "地块", "地块属性 arable_suitability（0–1）+ 面积；与土壤肥力分字段保存",
  "这是土地条件不是粮食产出；灌溉、排水、梯田可改变适宜性。"),
R("soil_fertility", "土壤肥力", "land_water_condition",
  "相对肥力指数 0–1（具体代理量待定）", "condition",
  "休耕、轮作、堆肥可缓慢恢复；连续耕作会下降；速率未标定。",
  "各类土壤；河谷冲积土、火山灰土通常较肥",
  "地块", "地块属性 fertility；可被轮作、堆肥、绿肥、施肥、侵蚀修改",
  "只表示相对肥力，不是氮磷钾的可靠定量。"),
R("pasture", "草场/牧场", "land_water_condition",
  "可利用草地面积（公顷当量）/ 载畜适宜性", "condition",
  "草被可季节性恢复；超载放牧会退化，恢复以年计。",
  "温带草原、山地草甸、河谷草滩、绿洲周边",
  "地块", "地块属性 pasture_suitability；与放牧压力、季节转场耦合",
  "与“饲草/饲料”生物量分开：前者是地块条件，后者是可收获库存。"),
R("forest_land", "林地条件", "land_water_condition",
  "林地面积（公顷）/ 林分适宜性", "condition",
  "林地可长期存在，但砍伐、火烧会改变覆盖；恢复以十年–百年计。",
  "山地、丘陵、河谷两岸等有稳定降水和土层的区域",
  "地块", "地块覆盖类型 forest_cover；关联立木蓄积 timber 与薪柴 fuelwood",
  "与“林地立木资源”分开；毁林后地块属性可改变。"),
R("wetland", "湿地", "land_water_condition",
  "湿地面积（公顷）/ 水文条件等级", "condition",
  "依赖水位与泥沙补给；可季节变化，也会因围垦、断水而退化。",
  "河流两岸、湖滨、三角洲、沼泽、低洼积水地",
  "地块", "地块覆盖类型 wetland；关联芦苇、鱼类与野生植物",
  "湿地有生态与防洪功能；首版不给定量价值。"),
R("freshwater", "淡水（地表水）", "land_water_condition",
  "m³ 可用水量（年径流/可取水量）", "flow",
  "依赖降水与径流补给，按年/季刷新；年际与季节波动大。污染或引水会降低可用量。",
  "河流、溪流、湖泊、池塘、冲沟泉水",
  "水域", "水域节点/网格的可用水量 flow_qty；可按上游取水、下泄与季节更新",
  "未区分饮用水、灌溉水、工业水的水质等级；后续可加水质属性。"),
R("groundwater", "地下水", "land_water_condition",
  "m³ 可采储量 / 年补给量", "stock_renewable",
  "补给慢（可达数年至数百年）；超采会使水位下降，深层水近不可再生。",
  "冲积扇、河谷含水层、绿洲地下、岩溶水性地层",
  "水域", "含水层节点储量与补给流；井/坎儿井/自流井取水",
  "首版不区分浅层/深层、承压/非承压。"),
R("fishery", "天然渔场", "land_water_condition",
  "渔场面积 / 鱼群生产力指数", "stock_renewable",
  "鱼群繁殖与补充可恢复，但过度捕捞会崩溃；恢复期常以年计。",
  "河流、湖泊、河口、沿岸浅海、珊瑚礁与冷水涌升区",
  "水域", "水域单元的 fishery_productivity；与捕捞努力量、禁渔/季节耦合",
  "渔场是“场地条件”，真正的捕获物是 fish；后者可为养殖池所产。"),
R("coastal_sea", "近海/海岸海域", "land_water_condition",
  "海域面积 / 岸线长度（km）", "flow",
  "潮汐、洋流与入海径流持续补给；污染与过度捕捞会降低可利用性。",
  "大陆架浅海、海湾、河口三角洲、岛屿周边",
  "水域", "海洋水域单元；关联渔场、盐田、航运与海盐生产",
  "与淡水、渔场有重叠；按水域单元统一存储、多用途引用。"),
R("building_land", "可建平整场地", "land_water_condition",
  "适宜建设用地面积（公顷当量）", "condition",
  "土地条件；一旦被建筑占用则其他用途让位，恢复需拆除与长期风化。",
  "平地、台地、缓坡、河岸阶地等坡度合适且排水较好的位置",
  "地块", "地块属性 build_suitability；人工建筑/道路/村落占用",
  "首版只考虑地形与排水；地质承载力、洪涝风险暂未细分。"),
R("cave_shelter", "洞穴/岩荫", "land_water_condition",
  "可用洞穴/岩荫数（容量以人日计）", "condition",
  "永久性地形条件；使用不消耗洞体。",
  "石灰岩岩溶、砂岩崖壁、火山岩洞",
  "场地/设施", "地图上的点状/线状地物，可作早期营地或避难所",
  "无定量容量；不依赖具体洞穴学时以示意性点位存在。"),
R("harbor_coast", "可泊岸线与港湾", "land_water_condition",
  "可泊岸线长度（km）/ 泊位条件指数", "condition",
  "岸线与水深地形基本固定；泥沙淤积、风暴可改变岸线。",
  "天然海湾、河口港、岛屿避风处、水深足够的崖岸",
  "水域", "岸线节点属性 harbor_quality；关联港口/帆船/渔业",
  "首版不分深水港/浅滩；不要与 coastal_sea 混为一个对象。"),
R("brine", "含盐卤水/海水", "land_water_condition",
  "m³ 取水量或含盐量（盐度未标定）", "flow",
  "海水与盐湖补给使水持续存在，但盐湖/地下卤水更新慢，可视为近耗竭。",
  "海洋、盐湖、内陆盐洼、地下卤水层",
  "水域", "水域单元的盐度属性（0–1 示意）与可取卤水量",
  "把海水、盐湖卤水、井卤合并成一种“含盐水源”入口；专门岩盐矿见 rock_salt。"),

# ---------------------------------------------------------------------------
# B. 环境能量流（ambient_energy）：按位置取得的自然能流
# ---------------------------------------------------------------------------
R("wind_energy", "风能", "ambient_energy",
  "场地风功率潜力（0–1 等级 / 年均风速待定）", "flow",
  "随天气与季风波动，日/季可预测性中等；设备不消耗风本身。",
  "山口、海岸、开阔草原、海上风带",
  "流量场", "场地属性 wind_power；帆船/风车/风机可用流量",
  "首版无风速频率统计；不保证全年稳定。"),
R("water_head", "水能资源（落差×流量）", "ambient_energy",
  "可开发水能潜力（示意 kW 或 0–1 等级）", "flow",
  "随径流季节变化；筑坝可调蓄但改变河流生态与下游水量。",
  "河流峡谷、瀑布、可筑坝的河段、潮汐通道（首版未细分潮汐）",
  "流量场", "河段属性 head×flow；可被水车/水磨/水轮机/水电站引用",
  "与淡水不是同一资源：淡水是水量，水能是落差可做功的部分。"),
R("solar_energy", "太阳能（日照）", "ambient_energy",
  "年均日照时数/辐射量（MJ·m⁻²·年⁻¹，未标定）", "flow",
  "按昼夜与季节周期波动，天气会降低实际可用量。",
  "低纬度、干旱少云、高海拔地区通常较丰富",
  "流量场", "气候带属性 solar_radiation；日晒盐田/晒砖/光伏可用",
  "首版只作条件标签，不给数值。"),
R("geothermal_energy", "地热能", "ambient_energy",
  "可采地热热流量（示意 MW 或 0–1 等级）", "flow",
  "热流持续但开采速率超过补给会衰减；恢复常以十年计。",
  "板块边缘、火山带、温泉、地热异常区、断裂带",
  "流量场", "点状地热场地；地热发电/供暖/沐浴（首版主要给地热发电）",
  "分级（浅层地温/温泉/干热岩）未做。"),

# ---------------------------------------------------------------------------
# C. 天然可再生生物资源（natural_renewable）：野生种群、林分、捕获物
# ---------------------------------------------------------------------------
R("timber", "木材（立木蓄积）", "natural_renewable",
  "m³ 原木/立木材积（t 干重可换算）", "stock_renewable",
  "树木生长以十年–百年计，速率因树种与气候而异，未定标；采伐后自然更新慢。",
  "林地、森林、河谷林、竹林边缘（竹林另列 bamboo）",
  "生态种群/林分", "林分地块的立木蓄积 stock_timber；采伐↓、生长↑，造林/毁林改变上限",
  "同时可用于木构建筑、工具、燃料、造纸原料；与薪柴有替代/重叠。"),
R("fuelwood", "薪柴（枯枝/灌木）", "natural_renewable",
  "t 干重 / m³ 薪材", "stock_renewable",
  "灌木与次生林萌蘖较快（年–数年），但过度采集使植被退化、土壤流失。",
  "林地边缘、灌丛、稀树草原、村边林地",
  "生态种群/林分", "灌丛/林地可燃物存量；采集速率受劳力与距村距离限制",
  "与 timber 有较高替代性；首版分开存储，允许同一林分同时产出。"),
R("wild_plant_food", "野生植物食物", "natural_renewable",
  "kg 鲜重 / 可食部干重", "stock_renewable",
  "按季/年生长，采集超过再生会下降；受天气与火干扰。",
  "林地、草原、湿地、河岸、林缘灌丛",
  "生态种群/林分", "地块野生可食植物丰度；季节性采集产出入库",
  "把野果、块根、坚果、野谷、野菜合并；“野生动植物”拆成植物与猎物两类。"),
R("wild_game", "野味/猎物", "natural_renewable",
  "kg 胴体重 / 头数", "stock_renewable",
  "种群靠繁殖补充，通常以年计；过度捕猎、毁林会使种群下降或灭绝。",
  "森林、草原、湿地、高山与荒地",
  "生态种群/林分", "地图动物种群/猎区；狩猎与生境变化改变数量",
  "首版不分具体物种（鹿/野猪/兔/鸟等）。"),
R("fish", "鱼类（天然捕捞）", "natural_renewable",
  "t / kg 渔获", "stock_renewable",
  "鱼群补充速度因物种而异；捕捞强度超过补充会枯竭，恢复以年计。",
  "河流、湖泊、河口、近海、与池塘（养殖时用同一项）",
  "生态种群/林分", "水域鱼群存量/补充量；渔网/鱼钩等降低捕捞难度",
  "天然捕捞与池塘养殖共用 fish；差别在来源，不另设“养殖鱼”资源。"),
R("plant_fiber", "天然植物纤维（麻/葛/棉等）", "natural_renewable",
  "t 干纤维", "stock_renewable",
  "一年生或多年生；人工栽培/管理会提高产量，收割后按季恢复。",
  "亚麻、大麻、葛藤、苎麻、棉、棕榈等植物分布区",
  "生态种群/林分", "地块纤维植物存量/产量；野采或栽培",
  "棉作为独立可栽培作物列在 managed_bio（cotton_lint）；本项含韧皮/叶/种子纤维。"),
R("hides_furs", "兽皮/毛皮", "natural_renewable",
  "张（或 kg 干皮重）", "stock_renewable",
  "随猎获、屠宰产生，按年/季随畜群/猎获量更新；动物本身可再生但周期较长。",
  "猎场、牧群、养殖场；随狩猎与畜牧产生",
  "库存/加工品", "狩猎/屠宰的副产品库存；制革/毛皮加工后变 leather",
  "生皮需要盐/鞣制防腐；未区分牛皮/羊皮/毛皮等级。"),
R("bone_antler", "骨角", "natural_renewable",
  "kg / 根", "stock_renewable",
  "猎获/屠宰副产品；鹿角每年可脱落再生，骨骼随动物生长缓慢更新。",
  "猎场、牧群、海岸漂骨",
  "库存/加工品", "狩猎/屠宰副产品库存；骨针、骨笛、鹿角镐的原料",
  "与 hides_furs 同源但不合并，因用途差异大。"),
R("bamboo", "竹材", "natural_renewable",
  "t / 根", "stock_renewable",
  "竹秆约 3–5 年可成材（概数，未按竹种定标），萌蘖更新快；过度采伐会退化。",
  "热带/亚热带湿润山地、河谷、村边竹丛",
  "生态种群/林分", "竹林地块立竹蓄积；按年萌发更新",
  "首版按“东亚竹”常识设产；并非所有气候带都有野生竹。"),
R("reeds_sedges", "芦苇/莎草等湿生纤维", "natural_renewable",
  "t 干重", "stock_renewable",
  "多年生湿地植物，每年地上部分可再生长；水位变动会影响群落。",
  "湿地、湖滨、沼泽、河岸浅水",
  "生态种群/林分", "湿地地块生物量；可用于编织、纸莎草纸、盖屋顶",
  "纸莎草（尼罗河）与芦苇、蒲草合并为一项湿生纤维。"),
R("natural_rubber_latex", "天然橡胶（胶乳/生胶）", "natural_renewable",
  "kg 干胶当量", "stock_renewable",
  "橡胶树为多年生，割胶后需恢复；单株产量与树龄有关（未标定）。",
  "热带雨林；三叶橡胶树种植园（原产南美）",
  "生态种群/林分", "橡胶林地块割胶产量；单株/林分需培育多年",
  "名字保留 latex，但库存可含胶乳或凝固生胶；现代合成可替代。"),
R("lacquer_sap", "生漆液", "natural_renewable",
  "kg", "stock_renewable",
  "漆树多年生，割漆有季节与恢复期；单株产漆量很低（未标定）。",
  "漆树分布区（东亚温带/亚热带）",
  "生态种群/林分", "漆树林地块割漆产出；工具/器皿表面涂层",
  "与油漆（paint）不同：生漆是天然漆液，属于原料。"),
R("beeswax", "蜂蜡", "natural_renewable",
  "kg", "stock_renewable",
  "蜂群年产，可随养蜂管理提高；蜜源植物与气候影响产蜂蜡量。",
  "蜜源植物区（野生蜂、养蜂）",
  "库存/加工品", "养蜂/采蜜副产品库存；蜡烛与失蜡法模具用",
  "只列蜂蜡，不单列蜂蜜（食物可用 wild_plant_food 或另补）。"),
R("animal_fats", "动物油脂（含鲸脂、兽脂）", "natural_renewable",
  "kg 油脂", "stock_renewable",
  "随畜牧/捕猎获得；鲸等大型动物繁殖慢，高强度捕猎接近不可再生。",
  "牧群、猎场、海洋（鲸、海豹等）",
  "库存/加工品", "屠宰/猎获副产品库存；用于肥皂、蜡烛、灯油、润滑",
  "与植物油脂（oilseed 压榨产物）分开记账。"),
R("medicinal_plants", "药用植物", "natural_renewable",
  "kg 干药材", "stock_renewable",
  "野生采挖或栽培；多年生种类恢复慢，过量采集会下降。",
  "森林、山地、草原、湿地、田边（与各地药用植物区系相关）",
  "生态种群/林分", "地块药用植物丰度/栽培产量；采集/种植得药材库存",
  "未列具体物种；不同地区可用物种差异巨大（未做地理细化）。"),
R("dye_materials_natural", "天然染料原料", "natural_renewable",
  "kg 原料", "stock_renewable",
  "植物/昆虫可再生（按季/年）；矿物染料（赭石、朱砂等）属矿产且不可再生。",
  "茜草、靛蓝、五倍子、胭脂虫等分布区；矿颜料另见 mineral_pigments",
  "生态种群/林分", "地块染色植物/昆虫丰度；采集/栽培后入库",
  "把植物、昆虫来源与部分矿物来源合并为天然染料入口；具体成分未区分。"),
R("tannin_material", "植物鞣料", "natural_renewable",
  "kg 树皮/栎实/虫瘿等", "stock_renewable",
  "树皮剥取会伤树或致枯；轮剥/间伐与树木更新以十年计。",
  "含鞣质树种的树皮、木材、果实、五倍子",
  "生态种群/林分", "林分/灌丛副产物；制革用鞣液原料",
  "与染料原料有重叠（五倍子等），首版接受重复归类。"),
R("wild_germplasm", "野生种质资源（野生近缘种）", "natural_renewable",
  "野生种群/种源地（首版只记可得性，不计量）", "stock_renewable",
  "野生种群自我更新通常较慢；作为育种材料只需少量个体/种子，但生境破坏会使其消失。",
  "作物/家畜祖先的野生生境（如野小麦、野生稻、大刍草、野绵羊、原鸡等）",
  "生态种群/林分", "地图生境/物种分布；驯化与育种节点需要它（不按吨消耗）",
  "这是“种质输入”不是燃料粮食；驯化/育种技术映射到它，表示需要可获取的野生材料。"),
R("atmosphere", "大气（空气）", "natural_renewable",
  "全球/区域介质（视为免费流量，不占库存）", "flow",
  "不断混合补给；在通风差的地下矿井或密闭室内可被视为有限。",
  "全图；地表空气",
  "全球介质", "全球公共介质；燃烧、呼吸、合成氨、制氧等的来源",
  "氮、氧、二氧化碳等统一为这一项；首版不对空气质量/温室效应建模。"),

# ---------------------------------------------------------------------------
# D. 驯化/栽培生物资源（managed_bio）：受人工管理的作物、牲畜与副产品
# ---------------------------------------------------------------------------
R("cereal_grain", "谷物（小麦、稻、粟、玉米等）", "managed_bio",
  "kg / t 籽粒（含水率未统一）", "stock_renewable",
  "一年生或一季作物，按季/年收获；需种子、耕地、水、肥与劳力才能再产。",
  "耕地（河谷、平原、梯田、旱地、水田）",
  "农牧地块", "作物地块产出→收获后入仓转为库存；品种/水肥影响产出",
  "把多种谷类合并为一项，具体品种由科技/地区属性另行记录；不把它们混同为一种作物。"),
R("tuber_crops", "块茎作物（马铃薯等）", "managed_bio",
  "kg / t 块茎", "stock_renewable",
  "一年生，按季收获；留种块茎可繁殖。",
  "安第斯高原等高寒地、温带旱地与园地",
  "农牧地块", "作物地块产出；与谷物轮作/间作的可能待设计",
  "首版仅把马铃薯作为代表；甘薯、木薯等暂并入本项。"),
R("legumes", "豆类（大豆等食用与绿肥豆科）", "managed_bio",
  "kg / t 籽粒或豆荚", "stock_renewable",
  "一年生，按季收获；根瘤固氮使土壤肥力受益（定量未定）。",
  "旱地、菜园、轮作田",
  "农牧地块", "作物地块产出；可与谷物轮作/间作，提供蛋白与固氮",
  "同时指食用豆类（大豆等）；是否兼作绿肥由农作制度决定。"),
R("oilseed", "油料作物种子", "managed_bio",
  "kg / t 籽粒（亚麻籽、芝麻、油菜籽等）", "stock_renewable",
  "一年生或多年生，按季/年收获。",
  "旱地、园地、亚麻/油菜/芝麻/油橄榄分布区",
  "农牧地块", "作物地块产出；可榨油、做饲料饼粕",
  "压榨后的饼粕可循环作饲料/肥料；首版不单独设饼粕资源。"),
R("sugarcane", "甘蔗", "managed_bio",
  "t 茎秆", "stock_renewable",
  "多年生宿根作物，按年砍收；需热带/亚热带水热。",
  "热带/亚热带河谷、冲积平原",
  "农牧地块", "作物地块产出；制糖/制酒精原料",
  "甜菜等温带糖料暂未另列（首版缺项）。"),
R("cotton_lint", "棉花（籽棉/皮棉）", "managed_bio",
  "kg / t 籽棉", "stock_renewable",
  "一年生（也可多年生），按季收获；需温暖气候与较多水肥/劳力。",
  "印度河、尼罗河、中国长江黄河流域等暖温带/亚热带灌区",
  "农牧地块", "作物地块产出；轧棉后分出皮棉与棉籽，纤维入纺纱链",
  "与 plant_fiber 有重叠（棉属于植物纤维），单列是为支持棉花驯化/轧棉机等节点。"),
R("tea_leaf", "鲜茶叶", "managed_bio",
  "kg 鲜叶", "stock_renewable",
  "多年生灌木，分批采摘嫩叶；采摘后需萌发恢复。",
  "亚热带/热带山地丘陵（中国、南亚等）",
  "农牧地块", "茶园地块产出；制茶后入库存",
  "具体茶种与工艺未细分。"),
R("fodder", "饲草/秸秆/青贮（饲料生物量）", "managed_bio",
  "kg 干物质", "stock_renewable",
  "按季/年生长或随农作物收获产生；休牧/轮刈可恢复。",
  "草场、农田、荒地、作物秸秆",
  "农牧地块", "草场/农田可产 fodder；与 pasture 地块条件区分",
  "与 crop_residue 有重叠；饲喂家畜消耗。"),
R("crop_residue", "作物秸秆/糠秕", "managed_bio",
  "kg 干重", "stock_renewable",
  "随作物收获产生，按季更新；还田/饲用/燃料/建房用途互相竞争。",
  "农田/打谷场；谷物、豆类等收获副产品",
  "库存/加工品", "作物收获时按比例产生的副产物库存",
  "与 fodder 有重叠：作饲料时也可算 fodder；首版接受重复归类。"),
R("livestock", "家畜群（羊、牛、猪等）", "managed_bio",
  "头数 / 标准羊单位（折算未定）", "stock_renewable",
  "靠繁殖补充（按年计），可因疫病、屠宰、掠夺减少；饲养需草料和水。",
  "牧场、农场、营地、游牧草场",
  "农牧地块", "畜群存量；屠宰→肉/皮/骨/脂，繁殖↑、疫病/捕食/宰杀↓",
  "把绵羊、牛、猪、山羊等泛化为家畜群；具体畜种属性可在后续拆。"),
R("draft_animals", "役畜（牛、马等）", "managed_bio",
  "头数 / 牵引力当量", "stock_renewable",
  "活体役畜可多年使用，按饲养与健康维持；繁殖慢、需草料。",
  "农耕区、牧区、驿道沿线",
  "农牧地块", "畜力资源存量；使用消耗体力并需喂料，不等同于燃料库存",
  "在映射中作 role=energy（畜力）引用；与 livestock 有重叠：役畜老后可归肉畜。"),
R("poultry", "家禽（鸡等）", "managed_bio",
  "只 / kg 活重或蛋重", "stock_renewable",
  "繁殖较快（月–年计），需饲料与庇护；可因疫病减少。",
  "村落、农场、工厂化鸡舍",
  "农牧地块", "禽群存量；产蛋/肉，需 fodder/cereal_grain；现代可工厂化",
  "以家鸡为代表；鸭、鹅等暂并入。"),
R("milk_raw", "生乳", "managed_bio",
  "L / kg", "stock_renewable",
  "由泌乳家畜每日/每季产生，需饲料和水；易腐败。",
  "牧区、乳用畜群",
  "库存/加工品", "家畜每日产出的易腐库存；需尽快饮用或加工（奶酪/巴氏）",
  "与 livestock 分开；只按活畜的产乳能力生成。"),
R("wool_fleece", "羊毛", "managed_bio",
  "kg 原毛", "stock_renewable",
  "绵羊按年剪毛可再生；品质因羊种而异。",
  "绵羊/山羊牧群",
  "库存/加工品", "剪毛副产品库存；可纺纱织呢",
  "山羊绒/骆驼毛等未细分。"),
R("silk_cocoon", "蚕茧", "managed_bio",
  "kg 茧", "stock_renewable",
  "一年可养蚕多季（视气候），需鲜桑叶；蚕病会减产。",
  "桑园、养蚕农家（中国/印度等）",
  "农牧地块", "养蚕产出的茧库存；缫丝→生丝→织造",
  "桑叶单列 mulberry_leaf；蚕种可溯源至野生桑蚕。"),
R("mulberry_leaf", "桑叶（养蚕饲料）", "managed_bio",
  "kg 鲜叶", "stock_renewable",
  "桑树多年生，每年可多次采叶；采伐过度会削弱树势。",
  "桑园、田埂桑树",
  "农牧地块", "桑园地块产出；养蚕消耗",
  "专列是为了把养蚕的饲料投入与普通 fodder 区分。"),
R("vegetables_fruits", "蔬菜/水果", "managed_bio",
  "kg 鲜重", "stock_renewable",
  "一年生或多年生园艺作物，按季收成；易腐。",
  "园地、菜园、河谷、绿洲、果园",
  "农牧地块", "园地地块产出；入库存后易腐（保鲜待设计）",
  "首版泛化；具体果蔬种类不细分。"),
R("manure", "粪肥/厩肥", "managed_bio",
  "kg / t 湿重或干重", "stock_renewable",
  "随家畜每天产生；露天堆放会流失/损失氮（未标定）。",
  "畜栏、牧场、村舍",
  "库存/加工品", "家畜的粪尿副产品库存；堆肥后作有机肥",
  "需与 crop_residue 混合沤熟（见堆肥 T0061）。"),

# ---------------------------------------------------------------------------
# E. 天然不可再生矿藏与化石能源（natural_nonrenewable）
# ---------------------------------------------------------------------------
R("flint", "燧石", "natural_nonrenewable",
  "kg 原石 / 可用块数", "stock_nonrenewable",
  "矿藏一旦采尽不再生成；具体储量无可靠数字。",
  "白垩岩层、石灰岩结核、河谷砾石中的优质燧石",
  "矿脉/矿床", "矿层/采坑存量；打制石器的优质原料",
  "也可用其它硬质岩（石英岩、黑曜岩）替代，首版未逐一列。"),
R("stone", "建筑石料（块石/碎石/石材）", "natural_nonrenewable",
  "t / m³ 石料", "stock_nonrenewable",
  "岩石基本不再生；开采后矿点可枯竭，废弃采石场难恢复。",
  "山体基岩、河床卵石、石灰岩/砂岩/花岗岩出露区",
  "矿脉/矿床", "岩体/采石场存量；石料可作建筑、工具、磨石",
  "把石材与普通碎石合并；若后续细分岩性再拆。"),
R("sand", "砂（硅砂/建筑砂）", "natural_nonrenewable",
  "t / m³ 砂", "stock_nonrenewable",
  "河砂/海砂沉积可缓慢补给，但开采速率常超过补充；视为不可再生存量。",
  "河岸沙洲、沙漠、海滩、砂岩风化区",
  "矿脉/矿床", "砂矿点存量；玻璃用硅砂要求较纯（未分纯度）",
  "建筑砂与玻璃硅砂纯度差异大；首版共用一项，后续应分。"),
R("clay", "普通黏土", "natural_nonrenewable",
  "t / m³ 湿泥", "stock_nonrenewable",
  "黏土矿层不可再生；冲积可缓慢沉积新土，但以地质尺度计。",
  "河湖相沉积、黏土坑、河谷冲积层、黄土区",
  "矿脉/矿床", "黏土矿点存量；陶器、砖瓦、泥砖、夯土用（黄土用此项）",
  "把陶土/砖瓦黏土/夯土用黄土合并；高岭土另列 kaolin。"),
R("kaolin", "高岭土", "natural_nonrenewable",
  "t 高岭土矿石", "stock_nonrenewable",
  "风化残余矿床，不可再生；优质矿点有限。",
  "花岗岩风化的高岭土矿床（中国景德镇等）",
  "矿脉/矿床", "高岭土矿点存量；瓷器与优质陶瓷胎料",
  "优质高岭土地理分布非常局部；首版不指定地图上必然存在。"),
R("limestone", "石灰石", "natural_nonrenewable",
  "t 石灰石", "stock_nonrenewable",
  "沉积岩矿层不可再生。",
  "石灰岩山地、海相沉积地层、河谷"
  "灰岩露头",
  "矿脉/矿床", "石灰石矿点存量；石灰/水泥/熔剂原料",
  "与 stone 可重叠（将石灰石当石料用），首版接受。"),
R("gypsum", "石膏", "natural_nonrenewable",
  "t 石膏矿石", "stock_nonrenewable",
  "蒸发岩矿层不可再生。",
  "浅海/盐湖蒸发沉积的石膏层、石膏矿",
  "矿脉/矿床", "石膏矿点存量；水泥缓凝、灰泥/豆腐凝固等用途",
  "用途与替代物未细化。"),
R("pozzolana", "火山灰（火山质混合材）", "natural_nonrenewable",
  "t 火山灰", "stock_nonrenewable",
  "火山喷发产物，但人类可采的火山灰矿床不再生。",
  "火山活动区、火山碎屑沉积层（如那不勒斯湾）",
  "矿脉/矿床", "火山灰矿点存量；罗马混凝土的火山质混合材",
  "可泛指火山灰/凝灰岩；非所有地图都有，存在强地域性。"),
R("iron_ore", "铁矿石", "natural_nonrenewable",
  "t 矿石（品位未定）", "stock_nonrenewable",
  "矿床不可再生，采尽后矿点枯竭；具体品位/储量未标定。",
  "条带状铁矿、赤铁矿/磁铁矿/褐铁矿矿床、地表铁帽、河湖沼铁矿",
  "矿脉/矿床", "铁矿点存量（可分级）；冶铁原料，也是磁石/铁盐原料",
  "把赤铁矿、磁铁矿等合并，品位差异暂不区分。"),
R("copper_ore", "铜矿石", "natural_nonrenewable",
  "t 矿石（铜品位未定）", "stock_nonrenewable",
  "矿床不可再生。",
  "斑岩铜矿、硫化铜矿脉、孔雀石等氧化铜露头",
  "矿脉/矿床", "铜矿点存量；铜冶炼/湿法炼铜原料",
  "氧化矿与硫化矿冶炼路线不同，首版未拆。"),
R("tin_ore", "锡矿石", "natural_nonrenewable",
  "t 矿石（锡品位未定）", "stock_nonrenewable",
  "矿床不可再生；砂锡矿可被河流搬运富集但总量有限。",
  "锡石矿脉、砂锡矿床、河砂重砂",
  "矿脉/矿床", "锡矿点存量；青铜/镀锡/焊料原料",
  "与铜的地理分离是青铜时代贸易的重要背景（首版只在 occurrence 说明）。"),
R("lead_ore", "铅矿石（含银方铅矿）", "natural_nonrenewable",
  "t 矿石（铅/银品位未定）", "stock_nonrenewable",
  "矿床不可再生。",
  "方铅矿脉、铅锌矿床、含银铅矿",
  "矿脉/矿床", "铅矿点存量；铅冶炼原料，含银方铅矿可提银",
  "把含银与不含银方铅矿合并；含银与否建议作为矿床属性（后续）。"),
R("zinc_ore", "锌矿石", "natural_nonrenewable",
  "t 矿石（锌品位未定）", "stock_nonrenewable",
  "矿床不可再生。",
  "闪锌矿、菱锌矿/炉甘石露头、铅锌共生矿",
  "矿脉/矿床", "锌矿点存量；黄铜、镀锌、锌冶炼原料",
  "常与铅、银共（伴）生；首版不强制绑定。"),
R("gold_ore", "金矿石/砂金", "natural_nonrenewable",
  "t 矿石 / g 砂金（品位未定）", "stock_nonrenewable",
  "矿床不可再生；砂金可由风化搬运缓慢再富集，但以地质尺度计。",
  "原生金矿脉、含金砾岩、河砂/砂金矿、冲积砂矿",
  "矿脉/矿床", "金矿点/砂金河段存量；淘金/混汞/氰化提金原料",
  "与“金金属”分开：这里是矿石/砂矿，需选冶。"),
R("silver_ore", "银矿石", "natural_nonrenewable",
  "t 矿石（银品位未定）", "stock_nonrenewable",
  "矿床不可再生。",
  "独立银矿脉、含银方铅矿/硫化银矿",
  "矿脉/矿床", "银矿点存量；炼银原料",
  "常与铅共生；首版把 silver_ore 与 lead_ore 分开又允许互换（见 notes）。"),
R("mercury_ore", "辰砂/汞矿石", "natural_nonrenewable",
  "t 矿石（汞品位未定）", "stock_nonrenewable",
  "矿床不可再生；汞有毒且易挥发。",
  "辰砂矿脉、热液汞矿床、火山/温泉区",
  "矿脉/矿床", "汞矿点存量；水银冶炼原料",
  "与汞金属 mercury_metal 分开；产地稀缺，历史运输/贸易重要。"),
R("native_copper", "自然铜", "natural_nonrenewable",
  "kg / t 自然铜块", "stock_nonrenewable",
  "原生自然铜极为有限，视为不可再生存量。",
  "铜矿氧化带的自然铜块、玄武岩气孔中的自然铜",
  "矿脉/矿床", "少量点状矿点；可直接冷锻成小件",
  "不普遍存在；不能替代铜矿石的广布性。"),
R("meteoric_iron", "陨铁", "natural_nonrenewable",
  "kg 陨铁块", "stock_nonrenewable",
  "随陨落偶发获得，无补给流量可言；视作一次性存量。",
  "陨石降落点（稀有、随机）",
  "矿脉/矿床", "稀有事件性资源点；早期铁器原料之一",
  "首版把陨落建模为低概率事件会更合适（未做）。"),
R("sulfur", "硫磺（自然硫/硫化物矿）", "natural_nonrenewable",
  "t 硫矿石/自然硫", "stock_nonrenewable",
  "矿床不可再生；火山升华硫可少量继续沉积。",
  "火山口、温泉区、盐丘、硫化物矿体",
  "矿脉/矿床", "硫矿点存量；黑火药、硫酸、硫化橡胶原料",
  "把自然硫与硫铁矿合并；冶炼方法不同，首版不细分。"),
R("nitre", "硝石（天然硝酸盐）", "natural_nonrenewable",
  "t 硝酸盐/硝土浸提晶体", "stock_nonrenewable",
  "天然硝石矿不可再生；硝土可由粪尿/草木灰长期堆腐产生（可视为慢再生，未定标）。",
  "干旱区硝石矿床、洞穴硝土、畜圈/厕所墙根硝土",
  "矿脉/矿床", "硝石矿点/硝土存量；火药、硝酸、氮肥原料",
  "天然硝石与人工硝土两种来源合并；再生速率未知。"),
R("rock_salt", "岩盐/湖盐", "natural_nonrenewable",
  "t 盐", "stock_nonrenewable",
  "盐矿/盐湖沉积不可再生（盐湖可有新的蒸发沉积，极慢）。",
  "盐丘、盐湖沉积层、干盐湖、岩盐矿",
  "矿脉/矿床", "盐矿点存量；可开采食盐/工业盐",
  "与含盐卤水 brine 分开；岩盐可直接采块，卤水需晒/熬。"),
R("coal", "煤", "natural_nonrenewable",
  "t 原煤", "stock_nonrenewable",
  "化石燃料，地质尺度形成，视为不可再生；采尽/低品位矿层难用。",
  "石炭纪/二叠纪/侏罗纪等含煤沉积盆地、露头煤层",
  "矿脉/矿床", "煤层/矿点存量；燃烧、炼焦、煤化工原料",
  "不区分烟煤/无烟煤/褐煤（热值与炼焦性差异大，待补）。"),
R("petroleum", "原油", "natural_nonrenewable",
  "t / L 原油", "stock_nonrenewable",
  "化石燃料，不可再生；油藏压力随开采下降。",
  "背斜/断块圈闭油藏、沥青露头、页岩油层",
  "矿脉/矿床", "油藏存量/压力；钻采、炼制原料",
  "地下油藏需要钻井技术才可采（见石油钻井/旋转钻探/水力压裂）。"),
R("natural_gas", "天然气", "natural_nonrenewable",
  "m³ 标准气量（未定标）", "stock_nonrenewable",
  "化石气藏，不可再生；气藏压力随开采下降。",
  "气藏、油田伴生气、页岩气层、沼气（生物成因，未单列）",
  "矿脉/矿床", "气藏存量；天然气井/页岩气开采，燃烧/合成氨/燃气轮机",
  "未区分常规气、页岩气、沼气；页岩气属需压裂的特殊气藏。"),
R("uranium_ore", "铀矿石", "natural_nonrenewable",
  "t 矿石（铀品位未定）", "stock_nonrenewable",
  "放射性矿物，不可再生；可裂变同位素含量低需浓缩。",
  "热液/砂岩型/不整合面型铀矿床",
  "矿脉/矿床", "铀矿点存量；核燃料原料（浓缩/加工未建模）",
  "首版不描述浓缩/武器级材料；核能只作和平利用的历史条目。"),
R("bauxite", "铝土矿", "natural_nonrenewable",
  "t 铝土矿", "stock_nonrenewable",
  "不可再生；多为红土风化沉积。",
  "热带/亚热带红土风化壳、沉积型铝土矿",
  "矿脉/矿床", "铝土矿点存量；氧化铝/电解铝原料",
  "需要先炼氧化铝再电解；电力需求很大（见铝电解）。"),
R("phosphate_rock", "磷矿石", "natural_nonrenewable",
  "t 磷矿石（P₂O₅ 品位未定）", "stock_nonrenewable",
  "沉积/火成磷矿不可再生，与化石能源一样属于有限矿藏。",
  "海相磷块岩沉积、鸟粪层（鸟粪磷矿）",
  "矿脉/矿床", "磷矿点存量；磷肥/磷酸原料",
  "鸟粪岛资源极局部；首版不单列。"),
R("alloying_element_ores", "合金元素矿（铬、镍、锰、镁等）", "natural_nonrenewable",
  "t 矿石（元素品位未定）", "stock_nonrenewable",
  "不可再生；不同元素矿各有成矿条件，首版合并为一项。",
  "铬铁矿/镍矿/锰矿/镁矿等超基性岩、沉积锰矿、盐湖镁",
  "矿脉/矿床", "合金元素矿点存量；不锈钢、硬铝、耐热合金等用",
  "这是不得已的合并项：若模拟不锈钢/硬铝走向，应拆成铬、镍、锰、镁等独立矿种。"),
R("graphite", "石墨", "natural_nonrenewable",
  "t 石墨", "stock_nonrenewable",
  "不可再生。",
  "变质岩中的石墨矿、煤系石墨",
  "矿脉/矿床", "石墨矿点存量；坩埚、铅笔芯、电极、润滑剂",
  "把晶质石墨与块状石墨合并；高纯石墨要求未分。"),
R("alum_ore", "明矾石/明矾原料", "natural_nonrenewable",
  "t 矿石", "stock_nonrenewable",
  "不可再生（少数火山喷气孔仍在沉积，极慢）。",
  "明矾石矿床、含黄铁矿/铝的酸性岩石风化区",
  "矿脉/矿床", "明矾石矿点存量；制明矾（染色媒染、鞣革、净水）",
  "明矾也可由明矾土/硫酸铝等路线制；首版未拆。"),
R("mineral_pigments", "矿物颜料（赭石、朱砂、石青、白垩等）", "natural_nonrenewable",
  "kg 颜料矿粉", "stock_nonrenewable",
  "矿物不可再生。",
  "含铁赭石/红土、辰砂、蓝铜矿、孔雀石、白垩等矿点",
  "矿脉/矿床", "矿点存量；壁画/油画/油漆/化妆品着色原料",
  "把多种矿物颜料合并；具体颜色与产地差异大（未细列）。"),

# ---------------------------------------------------------------------------
# F. 中间材料 / 加工品 / 能源载体（derived_intermediate）
# ---------------------------------------------------------------------------
R("charcoal", "木炭", "derived_intermediate",
  "t / kg 干重", "derived",
  "由木材热解得到，本身不是可再生资源；上游 timber/fuelwood 才可再生。",
  "林区炭窑、房前屋后闷烧坑",
  "库存/加工品", "库存；由 timber 在炭窑转化（产出率未标定，有能量损失）",
  "早期冶金的主燃料与还原剂；与 coke 可部分替代。"),
R("coke", "焦炭", "derived_intermediate",
  "t 焦炭", "derived",
  "由炼焦煤干馏得到，不由自然再生。",
  "焦炉、炼焦厂（需特定煤种）",
  "库存/加工品", "库存；由 coal 干馏产生，同时产出 coal_gas/coal_tar",
  "焦煤是炼焦关键（首版煤种未分，需注意）。"),
R("coal_gas", "煤制气（可燃煤气）", "derived_intermediate",
  "m³ 标准气量（热值未标）", "derived",
  "由煤干馏/气化得到，存量会泄漏，需要连续生产。",
  "煤气厂、炼焦炉",
  "库存/加工品", "流量型库存；照明、供热、煤气机、燃气轮机",
  "与 natural_gas 不同：煤制气是加工气。"),
R("coal_tar", "煤焦油", "derived_intermediate",
  "t 焦油", "derived",
  "煤干馏副品，需持续生产。",
  "煤焦化厂、煤气厂",
  "库存/加工品", "库存；提取苯、酚、萘、蒽等化工芳烃原料",
  "是合成染料、塑料、药物、炸药的重要上游原料；产率未定。"),
R("electricity", "电力（电能）", "derived_intermediate",
  "kWh / MWh（示意）", "derived",
  "由化石燃料、水能、风能、太阳能、地热、核能等转换；不能像煤炭一样长期囤放（储能需另设设备）。",
  "发电站、电网；或本地发电机/电池",
  "库存/加工品", "通常作为流量即时平衡：供给=发电能力，需求=各用电技术；可加电池/蓄能",
  "首版把电力当“加工能量载体”，发电原料追溯至 coal、water_head 等。"),
R("hydrogen_gas", "氢气", "derived_intermediate",
  "kg H₂ / Nm³（未定）", "derived",
  "需由天然气/煤/水制取；储存难、易泄漏。",
  "制氢厂、电解水装置、化工车间",
  "库存/加工品", "库存/实时流量；合成氨、燃料电池、加氢",
  "首版不细分灰氢/绿氢；来源决定上游资源。"),
R("oxygen_gas", "氧气", "derived_intermediate",
  "t / m³ 纯氧", "derived",
  "深冷分离或电解水（首版主要指深冷制氧）；需设备与能源。",
  "制氧厂、深冷空分装置",
  "库存/加工品", "库存/实时流量；转炉炼钢、氧乙炔焊、医疗等",
  "由 atmosphere 与 energy 制取。"),
R("gasoline", "汽油", "derived_intermediate",
  "L / t", "derived",
  "由原油炼制得到；易挥发、易燃。",
  "炼油厂、调合设施",
  "库存/加工品", "库存；汽油机燃料",
  "首版不区分牌号/含铅与否（历史含铅汽油的铅污染未建模）。"),
R("diesel", "柴油", "derived_intermediate",
  "L / t", "derived",
  "由原油炼制得到。",
  "炼油厂",
  "库存/加工品", "库存；柴油机燃料",
  "与 gasoline 分开；生物柴油未列。"),
R("copper_metal", "铜（粗铜/精铜）", "derived_intermediate",
  "t / kg 铜", "derived",
  "由铜矿石冶炼/精炼得到，不是可再生。",
  "冶炼炉/电解精炼厂",
  "库存/加工品", "库存；铸造、锻打、导线、合金（bronze/brass）",
  "粗铜与精铜暂合并；纯度对导电性很重要，后续可分。"),
R("tin_metal", "锡", "derived_intermediate",
  "t / kg 锡", "derived",
  "由锡矿石还原得到，不可再生。",
  "锡冶炼炉",
  "库存/加工品", "库存；青铜、镀锡、焊料",
  "与 tin_ore 分开。"),
R("lead_metal", "铅", "derived_intermediate",
  "t / kg 铅", "derived",
  "由铅矿石冶炼得到，不可再生，有毒。",
  "铅冶炼炉/精炼厂",
  "库存/加工品", "库存；铅管、铅室、焊料、铅酸电池、屏蔽",
  "与 lead_ore 分开；含银的铅可提银。"),
R("zinc_metal", "锌", "derived_intermediate",
  "t / kg 锌", "derived",
  "由锌矿石蒸馏/电解得到。",
  "锌冶炼厂",
  "库存/加工品", "库存；黄铜、镀锌、锌粉置换",
  "与 zinc_ore 分开。"),
R("silver_metal", "银", "derived_intermediate",
  "t / kg 银", "derived",
  "由银矿石/含银铅矿冶炼提取，不可再生。",
  "炼银炉、灰吹炉/精炼厂",
  "库存/加工品", "库存；货币、银器、感光材料、电极",
  "与 silver_ore 分开。"),
R("gold_metal", "金", "derived_intermediate",
  "t / kg 金", "derived",
  "由砂金/金矿石选冶提取，不可再生。",
  "淘金点、氰化/汞齐提金场、精炼厂",
  "库存/加工品", "库存；货币、饰品、接点、金箔",
  "与 gold_ore 分开。"),
R("bronze", "青铜", "derived_intermediate",
  "t / kg 青铜", "derived",
  "铜锡（或铜砷等）合金，由铜、锡等熔炼得到。",
  "青铜冶铸作坊",
  "库存/加工品", "库存；铸造/锻造工具、兵器、礼器",
  "首版主要指铜锡青铜；砷铜是另一合金（未单列）。"),
R("brass", "黄铜", "derived_intermediate",
  "t / kg 黄铜", "derived",
  "铜锌合金，由铜、锌熔炼得到。",
  "铜锌冶炼作坊/近代工厂",
  "库存/加工品", "库存；仪器、锁具、弹壳、装饰",
  "与 bronze 分开；锌挥发问题在冶炼上很重要（未细建模）。"),
R("sponge_iron", "块炼铁（海绵铁）", "derived_intermediate",
  "t / kg 铁", "derived",
  "由铁矿石低温固态还原得到，不可再生（含铁料来自矿石）。",
  "块炼炉/直接还原炉",
  "库存/加工品", "库存；热锻/渗碳/锻焊的原料",
  "含较多炉渣，需锻打挤出；不是钢。"),
R("pig_iron", "生铁", "derived_intermediate",
  "t / kg 生铁", "derived",
  "高炉/生铁炉熔炼得到，含碳量高、脆。",
  "高炉、冲天炉",
  "库存/加工品", "库存；可铸锅/犁，或炒钢、转炉炼钢的原料",
  "与 sponge_iron/wrought_iron 区分；首版不记碳含量。"),
R("wrought_iron", "熟铁（热铁/块炼铁料）", "derived_intermediate",
  "t / kg 铁", "derived",
  "由块炼铁经锻造或生铁脱碳得到，不可再生。",
  "锻造炉、搅炼炉",
  "库存/加工品", "库存；铁匠锻打、工具/兵器/钉/箍",
  "与钢之间无绝对成分界线；首版按“低碳、可锻”定性区分。"),
R("steel", "钢", "derived_intermediate",
  "t / kg 钢", "derived",
  "由生铁/铁料脱碳、精炼或合金化得到，不可再生。",
  "炼钢炉、电炉、轧钢厂",
  "库存/加工品", "库存；工具、兵器、机械、结构材",
  "钢种繁多（渗碳钢/坩埚钢/合金钢等），首版合并为一项，后续应按性能分。"),
R("aluminum_metal", "铝", "derived_intermediate",
  "t / kg 铝", "derived",
  "由氧化铝电解得到，不可再生（铝土矿有限）。",
  "电解铝厂",
  "库存/加工品", "库存；轻质结构、导线、包装、合金",
  "电解耗电巨大，映射时同时给 electricity。"),
R("plant_ash", "草木灰", "derived_intermediate",
  "kg / t 灰", "derived",
  "由植物燃烧得到；随作物/薪柴收获可再产，但属加工副产物。",
  "灶膛、烧荒/炼灰处",
  "库存/加工品", "库存；制钾碱/草木灰碱液、肥料、玻璃助熔",
  "还田可补钾/钙（养分未定量）；与 crop_residue 不同。"),
R("potash", "钾碱（碳酸钾）", "derived_intermediate",
  "t / kg K₂CO₃ 当量", "derived",
  "由草木灰浸提、蒸发结晶得到；上游植物可再生但产量有限。",
  "农家/作坊",
  "库存/加工品", "库存；制玻璃、肥皂、漂白、肥料",
  "毛织/硝石精制也有用；纯度未标。"),
R("soda_ash", "纯碱（碳酸钠）", "derived_intermediate",
  "t / kg Na₂CO₃", "derived",
  "由盐、石灰石、氨/硫酸等加工得到；上游矿产有限。",
  "碱厂/路布兰法或氨碱法工厂",
  "库存/加工品", "库存；玻璃、肥皂、造纸、纺织、化工",
  "与 potash 分开：一个是钠碱、一个是钾碱。"),
R("caustic_soda", "烧碱（氢氧化钠）", "derived_intermediate",
  "t / kg NaOH", "derived",
  "由食盐水电解或纯碱苛化得到；上游盐矿有限。",
  "氯碱厂/苛化车间",
  "库存/加工品", "库存；皂化、纸浆、纺织、炼铝（拜耳法）等",
  "与 soda_ash 分开。"),
R("sulfuric_acid", "硫酸", "derived_intermediate",
  "t / kg H₂SO₄（浓度未定）", "derived",
  "由硫黄/硫铁矿焙烧制得（接触法/铅室法）；上游硫矿有限。",
  "硫酸厂、铅室/接触法装置",
  "库存/加工品", "库存/罐区（强腐蚀）；化肥、冶金、化工、炸药、电池",
  "首版不给浓度/纯度；运输风险未建模。"),
R("nitric_acid", "硝酸", "derived_intermediate",
  "t / kg HNO₃", "derived",
  "由硝石与硫酸制得，或近代氨氧化法制得；上游有限。",
  "硝酸厂、实验室",
  "库存/加工品", "库存；炸药、染料、化肥、硝化反应",
  "强腐蚀/氧化性未建模。"),
R("ammonia_synth", "合成氨", "derived_intermediate",
  "t / kg NH₃", "derived",
  "由氮气与氢气高温高压催化合成；上游可能来自化石能源。",
  "合成氨厂",
  "库存/加工品", "库存/连续流程；氮肥、硝酸、纯碱（氨碱法）、制冷工质",
  "哈伯-博施法需高温高压；首版不绑定具体工艺条件。"),
R("nitrogen_fertilizer", "氮肥（硫酸铵/硝酸铵/尿素等）", "derived_intermediate",
  "t / kg 养分（N 含量未定）", "derived",
  "由合成氨加工而来；上游化石能源/矿物有限。",
  "化肥厂",
  "库存/加工品", "库存；施用于耕地（提升养分，具体响应未定）",
  "把不同形态氮肥合并；肥效/流失未定量。"),
R("phosphate_fertilizer", "磷肥（过磷酸钙等）", "derived_intermediate",
  "t / kg 肥料", "derived",
  "由磷矿石与硫酸加工而来；上游磷矿有限。",
  "化肥厂",
  "库存/加工品", "库存；施用于耕地补磷",
  "把过磷酸钙/重过磷酸钙等合并；品位未定。"),
R("lime", "石灰（生石灰/熟石灰）", "derived_intermediate",
  "t / kg 石灰", "derived",
  "由石灰石煅烧得到；上游石灰石矿有限。",
  "石灰窑",
  "库存/加工品", "库存；砂浆、水泥、冶炼熔剂、消毒、土壤改良、造纸",
  "生石灰与熟石灰合并；易吸潮变质（未建模）。"),
R("cement", "水泥", "derived_intermediate",
  "t / kg 水泥", "derived",
  "由石灰石/黏土煅烧成熟料并加石膏磨细得到；上游矿产有限。",
  "水泥厂、回转窑",
  "库存/加工品", "库存；遇水胶凝，需及时使用",
  "首版不区分水泥品种/标号；煅烧需高温能源。"),
R("concrete", "混凝土", "derived_intermediate",
  "m³ / t", "derived",
  "由水泥、骨料、水拌合硬化；上游石灰石/砂石有限，硬化后不可逆。",
  "搅拌站/工地",
  "库存/加工品", "通常就地生产：cement + sand + stone + water → concrete",
  "与水泥分开；古代有罗马混凝土（见 pozzolana）。"),
R("brick", "砖", "derived_intermediate",
  "块 / t", "derived",
  "由黏土烧结或晒干得到；上游黏土有限。",
  "砖窑/砖场",
  "库存/加工品", "库存；砌墙、铺地、渠道、建筑",
  "与泥砖区分：brick 这里主要指烧结砖；泥砖属泥砖技术，不另设资源。"),
R("glass", "玻璃", "derived_intermediate",
  "t / kg 玻璃", "derived",
  "由硅砂、助熔剂与石灰熔融冷却得到；上游矿产有限。",
  "玻璃窑/玻璃厂",
  "库存/加工品", "库存（易碎）；窗、器皿、透镜、镜片、光纤",
  "把平板/器皿/光学玻璃合并；纯度与品种差异大。"),
R("pottery", "陶器/陶瓷", "derived_intermediate",
  "件 / t", "derived",
  "由黏土成形烧制得到；上游黏土有限。",
  "陶窑/陶瓷窑",
  "库存/加工品", "库存（易碎）；容器、炊具、管道、器皿、建筑装饰",
  "把陶器/瓷器/陶管合并；瓷器实际用高岭土，映射见瓷器条目。"),
R("paper", "纸", "derived_intermediate",
  "张 / kg / t", "derived",
  "由植物纤维制浆抄造得到；上游植物纤维可再生但需种植/采集。",
  "造纸场/纸厂",
  "库存/加工品", "库存；书写、印刷、包装、卫生",
  "把蔡侯纸/竹纸/机制纸合并；定量（克重）未定。"),
R("ink", "墨/印刷油墨", "derived_intermediate",
  "kg / L", "derived",
  "由烟炱/石墨、植物染料/矿物颜料与胶/油制成；上游多样。",
  "作坊/油墨厂",
  "库存/加工品", "库存；书写、印刷、绘制",
  "把墨汁、墨锭、油性油墨合并；配方差异大。"),
R("cloth", "织物/布", "derived_intermediate",
  "匹 / m² / kg", "derived",
  "由纱线织成；上游纤维可再生或合成。",
  "织坊/织布厂",
  "库存/加工品", "库存；衣被、帆、帐、敷料、包装、帘幕",
  "把麻布、棉布、毛呢、丝织、化纤布合并；不记具体组织。"),
R("yarn", "纱线", "derived_intermediate",
  "kg / 绞", "derived",
  "由纤维纺成；上游纤维（植物/动物/合成）可再生或来自化工。",
  "纺纱作坊/纱厂",
  "库存/加工品", "库存；织布/缝纫/绳带的中间投入",
  "把棉纱、麻线、毛线、丝线、化纤纱合并。"),
R("leather", "皮革", "derived_intermediate",
  "张 / kg", "derived",
  "由兽皮经鞣制得到；上游畜群/猎获可再生但周期较长。",
  "制革作坊/制革厂",
  "库存/加工品", "库存；鞋、衣、甲、挽具、囊、鼓",
  "把植鞣革/铬鞣革/麂皮等合并；铬污染未建模。"),
R("flour", "面粉", "derived_intermediate",
  "kg / t", "derived",
  "由谷物磨粉得到；上游谷物按季可再生，但面粉有保质期。",
  "磨坊/面粉厂",
  "库存/加工品", "库存；面包、面条、饼等主食原料",
  "把小麦粉/玉米粉等合并；出粉率未定。"),
R("sugar", "糖", "derived_intermediate",
  "kg / t", "derived",
  "由甘蔗/甜菜等压榨煮炼得到；上游糖料作物按年可再生。",
  "糖坊/糖厂",
  "库存/加工品", "库存；甜味剂、腌渍、酿酒、出口商品",
  "把粗糖/砂糖合并；甜菜糖首版未单列原料。"),
R("salt", "食盐", "derived_intermediate",
  "t / kg", "derived",
  "由海水/盐卤晒煮或岩盐开采得到；上游有限/流量不等。",
  "盐田、盐场、盐井",
  "库存/加工品", "库存；调味、腌制、保存、制碱/氯碱、皮革",
  "把海盐/井盐/湖盐/岩盐的精制盐合并；纯度未定。"),
R("ethanol", "乙醇/酒（酒精）", "derived_intermediate",
  "L / kg / 度数（未定）", "derived",
  "由含糖/淀粉作物发酵蒸馏得到，或石化法得到；上游作物按年可再生。",
  "酒坊、酿酒厂、酒精厂",
  "库存/加工品", "库存；饮用、消毒、溶剂、燃料、制药提取",
  "把蒸馏酒与工业酒精合并；浓度/用途差异大。"),
R("fermentation_culture", "发酵剂（酵母/酒曲/乳酸菌等）", "derived_intermediate",
  "kg / 份", "derived",
  "可培养繁殖；需谷物等基质与适宜温度，属生物加工品。",
  "作坊/曲房/实验室",
  "库存/加工品", "库存；可传种继代；酿酒、制酱、制面包、奶酪、醋",
  "把酵母、酒曲、乳酸菌、霉菌曲等广义发酵剂合并；具体菌种未分。"),
R("soap", "肥皂", "derived_intermediate",
  "块 / kg", "derived",
  "由油脂与碱皂化得到；上游油脂可再生、碱来自矿产/植物灰。",
  "皂坊/肥皂厂",
  "库存/加工品", "库存；清洁、洗涤、工商业清洗",
  "皂基/香皂/工业皂合并；甘油副产未单列（可回收）。"),
R("black_powder", "黑火药", "derived_intermediate",
  "kg / t", "derived",
  "由硝石、硫黄、木炭配成；上游硝石/硫矿有限，木炭需木材。",
  "火药作坊/兵工场",
  "库存/加工品", "库存；早期火器发射药、爆破、焰火",
  "配比（硝/硫/炭）未定；易燃易爆风险未建模。"),
R("nitroglycerin", "硝化甘油", "derived_intermediate",
  "kg / t", "derived",
  "由甘油经硝酸-硫酸硝化得到；机械敏感，危险。",
  "硝化车间/炸药厂",
  "库存/加工品", "库存/危险品；炸药、推进剂、达纳炸药（未列）",
  "首版不描述工艺细节；高风险。"),
R("tnt", "梯恩梯（TNT）", "derived_intermediate",
  "kg / t", "derived",
  "由甲苯经硝化得到；上游煤焦油/石油有限。",
  "炸药厂",
  "库存/加工品", "库存/危险品；军用炸药、爆破",
  "与 nitroglycerin 分开；毒性/储存风险未建模。"),
R("synthetic_dye", "合成染料", "derived_intermediate",
  "kg / t", "derived",
  "由煤焦油/石油化工原料合成；上游有限。",
  "染料厂",
  "库存/加工品", "库存；纺织、皮革、纸张、食品着色（食品用途未细分）",
  "把苯胺紫、茜素、靛蓝等合并；废水污染未建模。"),
R("plastic", "塑料（合成树脂）", "derived_intermediate",
  "kg / t", "derived",
  "由化石能源或生物质单体聚合得到；多数难自然降解。",
  "化工厂/塑料厂",
  "库存/加工品", "库存；绝缘、外壳、薄膜、管道、包装",
  "把赛璐珞、酚醛、聚氯乙烯、聚乙烯等合为一项（赛璐珞为半合成）；性能差异大。"),
R("synthetic_rubber", "合成橡胶", "derived_intermediate",
  "kg / t", "derived",
  "由丁二烯等化工单体聚合得到；上游多为化石能源。",
  "合成橡胶厂",
  "库存/加工品", "库存；轮胎、软管、密封、胶带",
  "与天然橡胶可部分替代；品种未分。"),
R("vulcanized_rubber", "硫化橡胶", "derived_intermediate",
  "kg / t", "derived",
  "天然/合成橡胶经硫黄交联得到；上游橡胶可再产或化工合成。",
  "橡胶厂/轮胎厂",
  "库存/加工品", "库存；轮胎、密封圈、软管、绝缘、雨具",
  "把天然胶硫化品与合成胶硫化品合并；炭黑补强剂未单列。"),
R("synthetic_fiber", "合成纤维（尼龙等）", "derived_intermediate",
  "kg / t", "derived",
  "由煤焦油/石油化工单体聚合纺丝得到；上游有限。",
  "化纤厂",
  "库存/加工品", "库存；丝袜、绳索、织物、轮胎帘线、刷毛",
  "以尼龙为代表；涤纶/腈纶等未单列。"),
R("paint", "油漆/涂料", "derived_intermediate",
  "kg / L", "derived",
  "由干性油/树脂、颜料、溶剂等调成；上游有可再生也有矿产。",
  "油漆作坊/涂料厂",
  "库存/加工品", "库存；涂覆器物/建筑，防腐与着色",
  "与天然漆 lacquer_sap 分开；含铅涂料的历史毒性未建模。"),
R("bleaching_powder", "漂白粉", "derived_intermediate",
  "kg / t", "derived",
  "由氯气与消石灰制成；上游盐/石灰石有限、电解耗能。",
  "化工厂",
  "库存/加工品", "库存；漂白、消毒、水处理",
  "不稳定，易失效；氯气生产未单列。"),
R("refined_silicon", "工业硅/半导体硅", "derived_intermediate",
  "kg / t 硅", "derived",
  "由硅砂/石英砂碳热还原并进一步提纯得到；高纯硅需更多能源。",
  "铁合金厂/多晶硅厂",
  "库存/加工品", "库存；晶体管、集成电路、光伏电池、硅钢（硅铁）",
  "把冶金级工业硅与电子级多晶硅合并为一项是首版简化；电池级纯度远低。"),
R("alumina", "氧化铝", "derived_intermediate",
  "t / kg Al₂O₃", "derived",
  "由铝土矿经拜耳法（烧碱）提纯得到；上游铝土矿/烧碱有限。",
  "氧化铝厂",
  "库存/加工品", "库存；电解铝原料、磨料/陶瓷",
  "与铝土矿、铝金属分开。"),
R("cryolite", "冰晶石（萤石等熔剂可替代）", "derived_intermediate",
  "t / kg 熔剂", "derived",
  "天然冰晶石极稀有（格陵兰），近代可人造；首版按少量熔剂计。",
  "格陵兰冰晶石矿（历史）；人造冰晶石厂",
  "库存/加工品", "库存；电解铝助熔剂（降低氧化铝熔点）",
  "没有冰晶石时可用萤石/其它氟盐替代（首版未列萤石）。"),
R("mercury_metal", "汞（水银）", "derived_intermediate",
  "kg / t 汞", "derived",
  "由辰砂焙烧、冷凝得到；上游汞矿有限，有毒。",
  "汞冶炼厂",
  "库存/加工品", "库存；温度计、气压计、混汞提金、氯碱汞槽、仪表",
  "易挥发、有毒；首版不建模汞污染。"),
R("sodium_cyanide", "氰化钠/氰化物（选矿药剂）", "derived_intermediate",
  "t / kg", "derived",
  "工业化学品，需专门生产（天然气/氨/钠等上游），具剧毒。",
  "化工厂",
  "库存/加工品", "库存/危险品；氰化提金、电镀",
  "首版只保留需求入口，不描述制备；剧毒风险未建模。"),
R("acetylene", "乙炔", "derived_intermediate",
  "m³ / kg", "derived",
  "由电石水解或天然气部分氧化等制得；上游需石灰/焦炭/电力。",
  "气焊车间/化工厂",
  "库存/加工品", "库存/气体；氧乙炔焊、切割、照明",
  "首版未单列电石（calcium carbide）；可用 lime+coke+electricity 表示上游。"),
R("argon_gas", "氩气", "derived_intermediate",
  "m³ / t", "derived",
  "由空气深冷分离得到；随空分产能共生。",
  "空分厂/制氧厂",
  "库存/加工品", "库存/气体；氩弧焊保护气、灯泡/冶炼保护",
  "首版不单独建模产能，与 oxygen_gas/atmosphere 关联。"),
R("kerosene", "煤油（含航空煤油/灯用煤油）", "derived_intermediate",
  "L / t", "derived",
  "由原油分馏/精制得到；上游石油有限。",
  "炼油厂",
  "库存/加工品", "库存；照明、炉灶、喷气发动机燃料",
  "把灯用煤油与航空煤油合并；牌号未分。"),
R("glycerol", "甘油", "derived_intermediate",
  "kg / t", "derived",
  "由油脂皂化/水解（制皂副产）或合成得到；上游油脂可再生。",
  "皂厂/化工厂",
  "库存/加工品", "库存/加工品；硝化甘油、药品、护肤、食品",
  "首版不区分皂化副产与合成甘油。"),
R("ether", "乙醚", "derived_intermediate",
  "kg / L", "derived",
  "由乙醇经硫酸脱水制得；上游乙醇可再产、硫酸来自硫矿。易挥发、极易燃。",
  "化工厂/药剂作坊/麻醉用品库",
  "库存/加工品", "库存/危险品；吸入麻醉、溶剂；需密闭阴凉保存，易损耗",
  "首版把医药与工业乙醚合并；储存与麻醉剂量/安全未建模。"),
R("acetic_acid", "乙酸（醋酸）", "derived_intermediate",
  "t / kg", "derived",
  "由发酵（酒→醋）或石油/煤炭化工合成得到。",
  "酿醋坊/化工厂",
  "库存/加工品", "库存/加工品；食醋、溶剂、乙酰化（阿司匹林等）",
  "把食用醋与工业乙酸合并为一项（浓度未分）。"),
R("refrigerant", "制冷剂（乙醚/氨/氟利昂等）", "derived_intermediate",
  "kg", "derived",
  "多为化工合成品（早期用乙醚/氨/二氧化硫），循环使用但会泄漏。",
  "制冷设备/化工厂",
  "库存/加工品", "库存/循环介质；机械制冷、电冰箱、空调",
  "首版把多种工质合并为一项；具体成分及其环境影响未区分。"),
R("lubricant", "润滑油/润滑脂", "derived_intermediate",
  "kg / L", "derived",
  "由石油馏分、动植物油脂或合成烃制成；上游多样。",
  "炼油厂/油脂加工厂",
  "库存/加工品", "库存；轴承、齿轮、蒸汽机、枪械保养",
  "首版把矿物油、动物油脂、植物油、合成润滑剂合并；消耗量未定。"),


# 资源 key → 资源记录（供映射 DSL 解析）
RES_BY_KEY = {r["key"]: r for r in RESOURCES}
assert len(RES_BY_KEY) == len(RESOURCES), "duplicate resource key"

# 资源名前缀的短名用于映射输入里显示（按资源记录 name 取）
# ---------------------------------------------------------------------------
# 技术 → 资源需求 DSL
# 每行：resource_key|role|necessity|note
#   role: material | energy | condition | auxiliary | tool_material
#   necessity: core | common | optional | uncertain
# 输出：以 “>> ” 开头，多个产出用中文分号 “；” 分隔
# 备注：以 “## ” 开头
# ---------------------------------------------------------------------------
MAPPING_TEXT = r"""
T0001
timber|tool_material|core|木制轮盘与轮轴
bronze|tool_material|optional|青铜轴套/轮箍提高耐磨
stone|tool_material|optional|石轮或陶轮可替代木轮用于部分用途
wrought_iron|tool_material|optional|铁箍/铁轴强化
>> 轮式运输；制陶转盘；机械传动
## 材料随时代和用途变化（木→青铜→铁）；轮子作为装置须有轮轴与车体。

T0002
>> 几何知识；土地测量、建筑、天文与制图方法
## 无直接物质资源投入；主要是知识积累与观测/测量实践（土地测量是应用场景，不是原料）。

T0003
timber|tool_material|core|硬木杠杆
stone|tool_material|optional|石支点或石重物
bronze|tool_material|optional|青铜杠杆头/支点
>> 省力撬动；衡器与起重的基础
## 硬木和石是最早、最容易获得的材料。

T0004
plant_fiber|material|core|树皮、麻头、破布等植物纤维
freshwater|material|core|浸泡、洗浆、抄纸用水
fuelwood|energy|common|煮浆、烘干的热量
plant_ash|auxiliary|optional|灰水/碱液辅助煮浆
bamboo|tool_material|optional|竹帘、纸槽等抄纸工具
>> 纸
## 造纸是纤维重组的加工链；原料与工具的地区差异大。

T0005
>> 算术知识与记数方法
## 无直接物质资源投入；主要是知识。算筹、算盘等器具另见对应节点。

T0006
glass|tool_material|core|透镜组
brass|tool_material|common|镜筒、支架
timber|tool_material|optional|木制镜架/盒
wrought_iron|tool_material|optional|铁制支架
>> 光学放大观测
## 早期为单式透镜/复合显微镜；玻璃质量决定透镜性能，但无定量指标。

T0007
glass|tool_material|core|透镜/物镜与目镜
brass|tool_material|common|镜筒、支架
timber|tool_material|optional|木盒/木架
silver_metal|tool_material|optional|反射镜镀银
>> 远距离观测；天文/航海/测绘
## 折射望远镜为主；反射望远镜另列 T0261。

T0008
clay|material|core|胶泥活字字坯
charcoal|energy|common|烧硬活字与加热
paper|material|common|印刷承印物
ink|material|common|印刷着色
timber|tool_material|optional|字盘、印版/印框
tin_metal|material|optional|后期金属活字替代胶泥
lead_metal|material|optional|铅锡合金活字
>> 可重排的活字印版；活字印刷品
## 毕昇原记载用胶泥；金属活字见 T0435；印刷机 T0434 另列。

T0009
copper_metal|tool_material|core|导线与线圈
electricity|energy|core|语音电信号/通话供电
wrought_iron|tool_material|common|磁铁与换能器机件
vulcanized_rubber|tool_material|optional|绝缘
plastic|tool_material|optional|绝缘件与外壳（后世）
>> 远距离语音传输
## 早期系统=导线+电磁换能器；这里只取代表性材料，不含交换机（T0464）。

T0010
timber|tool_material|core|船体、桅杆、舵
cloth|tool_material|core|帆布
plant_fiber|auxiliary|core|帆布纤维与缠绳
wind_energy|energy|core|风帆动力
wrought_iron|tool_material|optional|船钉与金属构件
>> 风力航行船舶；水上运输
## 帆船与独木舟/木板船区别在于帆装；帆布可用麻、棉等。

T0011
timber|tool_material|core|木质滑轮与支架
plant_fiber|auxiliary|core|绕过滑轮的绳索
wrought_iron|tool_material|optional|轴销、吊钩
stone|tool_material|optional|石质配重/锚
>> 改变用力方向或省力的起重/传动
## 轮、绳、轴是核心；固定点由建筑或支架承担。

T0012
wrought_iron|tool_material|core|铁制尖针与接地导体
copper_metal|tool_material|common|铜导线/接地线
timber|tool_material|optional|所附着的建筑构件
stone|tool_material|optional|建筑墙体/基座
>> 建筑防雷
## 早期富兰克林式铁尖杆；良好接地依赖潮湿土壤（场地条件，未单列土壤资源）。

T0013
tea_leaf|material|core|茶树鲜叶
fuelwood|energy|common|杀青、烘焙、干燥的热量
bamboo|tool_material|optional|竹筛、焙笼、茶篓
pottery|tool_material|optional|储茶罐
>> 茶叶（绿茶等）
## 工序有蒸青/炒青等路线，工具与火候差异大。

T0014
stone|material|core|燧石、石英岩等硬质石核
bone_antler|tool_material|optional|软锤/骨角工具
timber|tool_material|optional|木槌/木棒
>> 砍砸器、刮削器、尖刃
## 石料来源与可打制性决定原料地；不是所有地区都用燧石。

T0015
fuelwood|energy|core|可燃烧的枯枝、灌木、木柴
timber|energy|common|较耐烧的木料
plant_fiber|auxiliary|common|引火干草、纤维
>> 熟食；取暖；照明；驱兽
## 火种可能来自自然火；人工取火仍需可燃物。熟食对象（猎物/植物）未列为必需投入。

T0016
wild_germplasm|material|core|可供选择的野生植物/动物种群
arable_land|condition|common|植物驯化的地块
pasture|condition|common|动物驯化的草场
freshwater|condition|common|饮水与灌溉
>> 家养动植物种群
## 泛化节点，具体对象见 T0025、T0026 等；驯化是长期选择过程。

T0017
timber|tool_material|core|弓身、箭杆
plant_fiber|auxiliary|core|弓弦、绑缚
flint|tool_material|common|石镞/刮削器
bone_antler|tool_material|common|骨镞/角镞
>> 远距离狩猎与战斗
## 弓弦也可用兽筋；箭羽、胶等小耗材未列。

T0018
clay|material|core|制陶黏土
fuelwood|energy|common|堆烧/窑烧燃料
freshwater|material|common|淘洗、和泥用水
sand|material|optional|羼砂/耐火陶土配料
>> 陶器（炊煮、储藏、盛水容器）
## 新石器早期多为露天堆烧；陶窑 T0309 另列。

T0019
bone_antler|material|core|兽骨磨制的骨针坯
plant_fiber|auxiliary|common|缝线（筋线/植物纤维线）
hides_furs|material|optional|被缝制的兽皮
stone|tool_material|optional|磨石
>> 缝制兽皮衣物
## 筋腱线未单列，归入植物纤维/辅助线的近似。

T0020
stone|material|core|磨盘与磨棒石料
wild_plant_food|material|common|被碾磨的野生谷物、坚果、种子
cereal_grain|material|optional|后期栽培谷物
timber|tool_material|optional|木柄/木臼
>> 碾磨野生谷物与坚果
## 早期采集经济中普遍使用，不限于农业。

T0021
plant_fiber|material|core|枝条、藤、草等编织材料
bamboo|material|common|竹条/竹篾
reeds_sedges|material|common|芦苇、莎草
freshwater|auxiliary|optional|浸泡软化用水
>> 篮、席、网、绳索
## 网与绳的专类工具见 T0024、T0011；同一纤维原料多用途。

T0022
stone|material|core|磨制石斧刃材
timber|tool_material|common|木柄
plant_fiber|auxiliary|common|绑缚手柄
sand|auxiliary|optional|研磨用水砂/解玉砂
>> 伐木、开荒、木作加工
## 磨制石斧需琢、磨、钻孔等工序；劳动力未量化。

T0023
bone_antler|material|core|骨/贝壳鱼钩原料
plant_fiber|auxiliary|common|钓线
copper_metal|material|optional|后期铜钩
wrought_iron|material|optional|后期铁钩
>> 钓捕鱼类
## 首版没有单独“贝壳”条目；并入骨角/石工具类描述。

T0024
plant_fiber|material|core|捻线结网的纤维
fishery|condition|core|可作业的渔场
timber|material|optional|网架/浮子
bamboo|material|optional|竹竿、浮具
>> 网捕鱼群；提高捕捞产量
## 网目、网具规格未分；过度捕捞后果未计入映射。

T0025
wild_germplasm|material|core|野生一粒/二粒小麦种群
arable_land|condition|core|可开挖/播种的地块
freshwater|condition|common|降水/灌溉
soil_fertility|condition|common|地力
>> 栽培小麦
## 驯化需长期选育；种子、劳力未单列。小麦后经选种/育种节点强化。

T0026
wild_germplasm|material|core|野绵羊种群
pasture|condition|core|可放牧草地
freshwater|condition|common|饮水
>> 家羊（肉、奶、毛、皮）
## 绵羊驯化的具体起源地/时间有争议，`occurrence` 只作常识性描述。

T0027
wild_germplasm|material|core|野猪种群
pasture|condition|common|放牧/林地
forest_land|condition|optional|橡实等林地饲料
fodder|material|common|饲料
freshwater|condition|common|饮水
>> 家猪
## 东亚与西亚独立驯化；以圈养/放养结合为常见。

T0028
wild_germplasm|material|core|原牛种群
pasture|condition|core|可放牧草地
freshwater|condition|common|饮水
>> 家牛（肉、乳、皮、役用）
## 原牛驯化起源有争议；役用与肉乳用途并存。

T0029
timber|material|core|整段树干挖凿的独木舟
stone|tool_material|common|石斧/石凿
fuelwood|energy|common|烧灼挖空
wrought_iron|tool_material|optional|后期铁凿
>> 近岸捕鱼、采集与水上运输
## 也有的独木舟不用火烧而纯用石凿/凿木；首版列为常见。

T0030
wild_germplasm|material|core|野生稻种群
arable_land|condition|core|可蓄水作水田的地块
freshwater|condition|core|水田灌溉/蓄水
soil_fertility|condition|common|地力
>> 栽培稻
## 水稻驯化常与水田系统共同演化；起源地存在争议。

T0031
wild_germplasm|material|core|野生粟/黍种群
arable_land|condition|core|旱作地块
freshwater|condition|common|降水与灌溉
soil_fertility|condition|common|地力
>> 粟、黍
## 中国北方旱作；耐旱但不等于不需要水。

T0032
forest_land|condition|core|可砍烧的林地
timber|material|core|砍倒待烧的树木/灌木生物量
fuelwood|auxiliary|common|引火物
cereal_grain|material|optional|播种用种子
>> 灰烬肥田的旱作耕地
## 烧荒后短期肥力上升、长期会下降；灰烬肥料未单列。

T0033
cereal_grain|material|core|可供选择的籽粒/种穗
livestock|material|common|可供选留的种畜
wild_germplasm|material|common|可选用的野生近缘材料
arable_land|condition|optional|试验/种植地块
>> 优良种子；良种畜禽
## 选育是长期过程；选择强度与遗传增益未建模。

T0034
wild_germplasm|material|core|大刍草（类蜀黍）等野生祖先
arable_land|condition|core|可耕地块
freshwater|condition|common|降水/灌溉
soil_fertility|condition|common|地力
>> 栽培玉米
## 玉米驯化涉及大刍草到玉米的巨大形态变化，过程漫长。

T0035
timber|material|core|木柄/木耜
stone|material|common|石耜头
bone_antler|material|common|骨耜/鹿角耜
wrought_iron|material|optional|铁制耒头（后期）
>> 翻土、开沟、整地
## 耒耜是史前/古式整地工具；具体形制多样。

T0036
cereal_grain|material|core|酿酒谷物
fermentation_culture|auxiliary|core|酵母/天然发酵微生物
freshwater|material|core|蒸煮与酿造用水
fuelwood|energy|common|蒸煮加热
pottery|tool_material|common|发酵/储酒容器
>> 谷物酒
## 酒曲另见 T0053；早期为自然发酵，菌种没有可控纯培养。

T0037
wild_germplasm|material|core|原鸡种群
fodder|material|common|谷物、糠麸、虫草等饲料
freshwater|condition|common|饮水
arable_land|condition|optional|村边散养地
>> 家鸡（肉、蛋）
## 东南亚/南亚驯化背景；起源与传播路线有争议。

T0038
wild_germplasm|material|core|野生马铃薯种群
arable_land|condition|core|可开垦地块
freshwater|condition|common|降水/灌溉
soil_fertility|condition|common|地力
>> 马铃薯
## 安第斯高原起源；耐寒高产但有晚疫病风险（未建模）。

T0039
freshwater|material|core|引用的河水/渠水
arable_land|condition|core|受灌耕地
soil_fertility|condition|common|灌溉可改善、也可能盐渍化
timber|tool_material|common|渠闸/渡槽/工具
stone|tool_material|common|渠壁、石坝
>> 灌溉农田；减轻旱涝
## 具体工程（渠/坝/坎儿井/水车）另列；引水的水权制度未建模。

T0040
milk_raw|material|core|乳汁
fermentation_culture|auxiliary|common|凝乳酵素/乳酸发酵
salt|material|common|腌制/调味
fuelwood|energy|common|加热乳
pottery|tool_material|optional|容器
>> 奶酪
## 凝乳酶来自幼畜胃；首版近似归入发酵剂，属不确定/简化。

T0041
plant_fiber|material|core|待纺的植物纤维
clay|tool_material|common|陶纺轮
stone|tool_material|common|石纺轮
timber|tool_material|common|纺杆
>> 纱线
## 纺轮是工具，不同材料可替代；产出纱线统一记入 yarn。

T0042
wild_germplasm|material|core|野生甘蔗种群
arable_land|condition|core|可种植地块
freshwater|condition|common|降水与灌溉
solar_energy|condition|common|热带/亚热带需充足日照
>> 甘蔗
## 新几内亚起源后传印度；具体路径有争议。

T0043
clay|material|core|陶甑泥料
fuelwood|energy|common|蒸煮加热
freshwater|material|common|和泥与蒸煮用水
cereal_grain|material|optional|可蒸制的谷物
>> 蒸制炊具；蒸熟的谷物/薯类
## 陶甑与陶器同源；底部带孔使蒸汽通过。

T0044
brine|material|core|海水、盐湖卤水或井卤
rock_salt|material|optional|岩盐直接开采路线
fuelwood|energy|common|熬盐燃料
solar_energy|condition|common|日晒盐田
wrought_iron|tool_material|optional|盐锅/工具
>> 食盐
## 海盐/湖盐/井盐/岩盐路线并存，原料不是唯一路线；这里把卤水列 core、岩盐列 optional。

T0045
yarn|material|core|经线与纬线用纱
timber|tool_material|common|腰机机架、打纬木刀
bamboo|tool_material|optional|竹刀/棕刷
>> 窄幅布
## 腰机以人体张力固定经线；织机 T0222 另列。

T0046
mulberry_leaf|material|core|养蚕用桑叶
arable_land|condition|common|桑园用地
freshwater|condition|common|灌溉/洗涤
timber|tool_material|optional|蚕架
bamboo|tool_material|optional|蚕匾/蚕簇
>> 蚕茧（生丝原料）
## 蚕种来自野生桑蚕；蚕病、桑叶丰歉会减产（未建模）。

T0047
timber|tool_material|core|犁架/木辕
stone|tool_material|common|石/骨制犁铧
wrought_iron|tool_material|optional|铁犁铧
draft_animals|energy|common|人力或畜力牵引
steel|tool_material|optional|钢犁铧
>> 翻土成垄；耕地
## 早期可为人力牵引；牛耕 T0050、铁犁 T0066 分别另列。

T0048
flour|material|core|谷物磨成的面粉
fermentation_culture|auxiliary|core|酵母/发酵剂
freshwater|material|core|和面用水
fuelwood|energy|common|烤炉加热
salt|material|optional|调味
>> 发酵面包
## 野生酵母也可自然发酵；纯酵母被包含在 fermentation_culture 内。

T0049
wild_germplasm|material|core|野马种群
pasture|condition|core|可放牧草地
freshwater|condition|common|饮水
fodder|material|common|饲草/谷物
>> 家马（骑乘、挽车、军用）
## 欧亚草原驯化；最早驯化地有争议。马镫 T0425 另列。

T0050
draft_animals|energy|core|挽犁的牛/役畜
arable_land|condition|common|可耕地块
timber|tool_material|common|犁架
wrought_iron|tool_material|optional|铁犁铧
fodder|material|common|役牛饲料
>> 畜力深耕；扩大耕地
## 牛耕使一户可耕更多地；畜力需要饲养与土地。

T0051
wild_germplasm|material|core|野生棉种群
arable_land|condition|core|可耕地块
freshwater|condition|common|降水/灌溉
soil_fertility|condition|common|地力
solar_energy|condition|common|需温暖充足光照
>> 棉花（籽棉）
## 亚洲棉起源印度河流域；非洲棉/陆地棉是其它物种（未细分）。

T0052
pasture|condition|core|随季节可用的草场
livestock|material|core|畜群
freshwater|condition|common|水源/饮水点
draft_animals|material|common|骑乘/驮运役畜
>> 畜群产品；逐水草转场的游牧生计
## 游牧需要大面积/分散的草场与季节转场，首版只作定性映射。

T0053
cereal_grain|material|core|制曲用谷物
freshwater|material|common|制曲/霉解用水
wild_plant_food|auxiliary|optional|辣蓼等制曲草药
>> 酒曲（糖化发酵剂）
## 酒曲是半可控的混合微生物发酵剂；与 T0036 酿酒衔接。

T0054
salt|material|core|防腐用盐
vegetables_fruits|material|common|腌渍蔬菜
fish|material|common|腌鱼
pottery|tool_material|common|腌渍容器
sugar|material|optional|糖渍路线
ethanol|material|optional|酒/醋腌渍路线
>> 腌菜、腌鱼、腌肉
## 不同地区用盐、醋、糖或油；盐为核心但并非所有腌渍都用盐。

T0055
dye_materials_natural|material|core|植物/昆虫/矿物染料原料
yarn|material|common|染色对象：纱线
cloth|material|common|染色对象：织物
alum_ore|auxiliary|common|媒染剂（明矾）
freshwater|material|common|染浴/漂洗
fuelwood|energy|optional|加热染浴
potash|auxiliary|optional|碱助染/固色
>> 染色纤维/织物
## 还原染（靛蓝）与媒染染色工艺不同；此处只列代表性投入。

T0056
silk_cocoon|material|core|蚕茧
freshwater|material|core|泡茧、缫丝热水
fuelwood|energy|common|煮茧加热
timber|tool_material|common|缫车/手摇缫丝机架
pottery|tool_material|optional|盛水/浸茧盆
>> 生丝
## 缫丝需把多根茧丝合并；工具形制因地区而异。

T0057
hides_furs|material|core|待鞣制的兽皮
tannin_material|material|common|植物鞣质
alum_ore|auxiliary|optional|明矾鞣
animal_fats|auxiliary|optional|加脂/软化
salt|auxiliary|common|生皮防腐
freshwater|material|common|浸皮/清洗
>> 皮革
## 路线有植鞣、明矾鞣、油脂鞣等；现代铬鞣见 T0101。

T0058
timber|material|core|用于干馏的木材
clay|tool_material|common|封闭炭窑/闷烧坑
fuelwood|auxiliary|optional|引火
>> 木炭
## 隔绝空气热解；需要大量木材，产出率与窑型有关（无可靠数字）。

T0059
arable_land|condition|core|轮作耕地
cereal_grain|material|core|播种的谷物种子
legumes|material|common|豆科轮作/绿肥
soil_fertility|condition|common|需恢复的地力
manure|material|optional|补充有机肥
>> 维持地力的轮作制度
## 轮作是耕作制度（知识/规则），但依赖耕地与种子；三圃制 T0082 另列。

T0060
steel|tool_material|common|钢锯条
wrought_iron|tool_material|optional|早期铁锯条
bronze|tool_material|optional|青铜锯（早于铁普及）
stone|tool_material|optional|石锯/燧石齿
timber|tool_material|common|锯柄
>> 截断木材/石料/骨角
## 材料按时代不同：石/青铜→铁/钢。

T0061
crop_residue|material|core|秸秆/糠秕等碳源
manure|material|core|粪尿
plant_ash|auxiliary|common|草木灰
freshwater|material|common|调湿
clay|tool_material|optional|堆肥坑/覆盖
>> 堆肥/有机肥；改良土壤
## 沤熟周期、温度与氮损失未定量。

T0062
oilseed|material|core|油料作物种子
timber|tool_material|common|木榨/楔子
stone|tool_material|common|碾盘/石磨
cloth|auxiliary|common|滤布/包扎
fuelwood|energy|optional|蒸炒加热
>> 植物油脂；油饼（饲料/肥料）
## 油饼未单列为资源，可回用为饲料或肥料。

T0063
wild_germplasm|material|core|野大豆种群
arable_land|condition|core|可耕地块
freshwater|condition|common|降水/灌溉
soil_fertility|condition|common|地力
>> 大豆
## 黄河流域驯化；根瘤固氮有肥田作用（未定量）。

T0064
freshwater|material|core|池塘水体
fish|material|core|鱼苗/亲鱼（来自野生或留种）
arable_land|condition|common|池塘用地
fodder|material|common|投喂饲料
manure|material|common|肥水
clay|tool_material|common|池埂/防渗
>> 养殖鱼（鲤鱼等）
## 鱼苗来自捕捞或留种；饲料、水质、病害未量化。

T0065
stone|material|core|上下磨盘石
timber|tool_material|common|磨架/推柄
cereal_grain|material|optional|待磨谷物
draft_animals|energy|optional|畜力代推
water_head|energy|optional|水力驱动版本
>> 面粉/谷浆
## 石磨有手推、畜拉、水力等形式；水磨 T0071 另列。

T0066
wrought_iron|material|core|铁犁铧/犁壁
timber|tool_material|common|犁架
draft_animals|energy|common|畜力牵引
steel|material|optional|耐磨刃口
charcoal|energy|optional|锻造能量（上游）
>> 铁犁；深耕
## 早期铁犁多为锻铁，铸铁犁铧后来出现；分别映射于 upstream 节点。

T0067
sugarcane|material|core|甘蔗茎秆
fuelwood|energy|common|熬糖加热
freshwater|material|common|压榨/熬煮/洗罐
lime|auxiliary|optional|澄清糖汁
cloth|auxiliary|common|过滤糖汁
pottery|tool_material|optional|储糖容器
>> 粗糖、砂糖
## 制糖需要压榨设备（木材/石/铁）未单独列。

T0068
yarn|material|core|经/纬纱线
timber|tool_material|common|机架/踏板/梭
bamboo|tool_material|optional|筘、综片
wrought_iron|tool_material|optional|踏板连杆/铁件
>> 提高织布效率；布
## 踏板织机由腰机等演进；具体传动结构未细分。

T0069
timber|tool_material|core|耧架/耧斗
wrought_iron|material|common|开沟铁铧/播种部件
draft_animals|energy|common|畜力牵引
cereal_grain|material|core|播种种子
>> 条播；省种省工
## 耧车使播种、开沟、覆土一次完成。

T0070
timber|tool_material|core|箱体、叶片、摇把
wrought_iron|tool_material|optional|轴与铁件
bamboo|tool_material|optional|叶片/筛网
cereal_grain|material|common|待清选的谷物
>> 清选谷物
## 采用手摇风扇气流吹去谷壳糠秕。

T0071
water_head|energy|core|带动水轮的水流落差
stone|material|core|磨盘
timber|tool_material|common|水轮、轴、机架
wrought_iron|tool_material|optional|轴承/铁件
cereal_grain|material|common|待磨谷物
>> 水力磨粉
## 水磨的能源是水流动能而非煤；依赖可用的河流落差（首版未做选址模型）。

T0072
yarn|material|core|经/纬纱线
timber|tool_material|common|织机/花楼木构
bamboo|tool_material|optional|竹制花本/编综
paper|tool_material|optional|花本纸
>> 锦缎等提花织物
## 花本/综片控制经线提升；与踏板织机 T0068 有技术继承。

T0073
legumes|material|core|大豆
freshwater|material|core|浸泡、磨浆、煮浆用水
stone|tool_material|common|石磨
fuelwood|energy|common|煮浆加热
cloth|auxiliary|common|滤布/压布
salt|auxiliary|optional|点卤（盐类）
brine|auxiliary|optional|盐卤点豆腐
gypsum|auxiliary|optional|石膏点豆腐
>> 豆腐、豆浆等豆制品
## 点卤剂因地区而异：盐卤、石膏或酸浆；不硬定为一种。

T0074
timber|material|core|待刨木料
wrought_iron|tool_material|common|刨刃
steel|tool_material|optional|优质钢刨刃
>> 平整木料；木作加工
## 木工刨的刨身多为木制，刨刃为铁/钢。

T0075
beeswax|material|core|蜂蜡（也可用鲸蜡）
animal_fats|material|common|兽脂/鲸脂等替代蜡源
plant_fiber|auxiliary|common|灯芯
fuelwood|energy|optional|熔化蜡/加热
>> 蜡烛（照明）
## 鲸蜡来自捕鲸（动物油脂/鲸蜡近似）；过度捕鲸不可持续（未建模）。

T0076
timber|material|core|木链板、长槽、轮轴
freshwater|material|core|被提升的水
wrought_iron|tool_material|optional|轴承/连接件
draft_animals|energy|optional|畜力驱动
>> 提水排灌
## 人力或畜力驱动；龙骨水车 T0247 是后续改良。

T0077
pig_iron|material|core|生铁
charcoal|energy|common|熔化生铁的燃料
coke|energy|optional|焦炭替代木炭
clay|tool_material|common|泥模/铸范
>> 生铁锅
## 薄壁铸铁锅需要较好的铸造与退火技术；细节未展开。

T0078
plant_fiber|material|core|待纺植物纤维
timber|tool_material|common|纺车架/轮
wrought_iron|tool_material|optional|锭尖/轴
>> 加捻成纱
## 手摇纺车一次驱动一锭或多锭；与 T0085 珍妮机不同。

T0079
timber|material|core|待锯原木
water_head|energy|core|驱动水轮的水流落差
wrought_iron|tool_material|common|锯条/轴/机件
steel|tool_material|common|钢锯条
>> 成批木板
## 水轮通过曲柄带动排锯往复；依赖河流落差与森林原木。

T0080
timber|tool_material|core|曲辕犁架
wrought_iron|material|common|犁铧/犁壁
draft_animals|energy|common|畜力牵引
steel|material|optional|钢制犁铧
>> 曲辕犁；适合水田的耕作
## 曲辕短犁轻便可调深浅；与直辕犁/重犁不同。

T0081
wrought_iron|material|core|铁犁铧与翻土板
timber|tool_material|common|有轮犁架
draft_animals|energy|common|畜力牵引
steel|material|optional|钢制犁铧
>> 翻耕西欧黏重土壤
## 需要较重犁体与较强畜力；具体时代/地区差异未做精确考证。

T0082
arable_land|condition|core|三圃制耕地
cereal_grain|material|core|冬谷、春谷种子
livestock|material|common|牲畜与厩肥
soil_fertility|condition|common|养地目标
legumes|material|optional|可替代的豆科轮作
>> 三圃轮作；养地与分散歉收风险
## 三圃制是制度/技术，但需土地与种子；休耕面积的产量损失未建模。

T0083
timber|material|core|待剖原木（兼作锯框）
steel|tool_material|common|长条钢锯条
wrought_iron|tool_material|optional|早期铁锯条
>> 纵向剖分原木为板材/方料
## 框锯由木框张紧锯条；比圆锯更适合手工小规模。

T0084
yarn|material|core|纬纱
timber|tool_material|common|梭体/小轮
wrought_iron|tool_material|optional|小轮与梭尖
>> 飞梭织布；一人可织宽幅布
## 飞梭需与织机配合；梭子本身材料为木/铁。

T0085
plant_fiber|material|core|待纺棉/麻纤维
timber|tool_material|common|机架
wrought_iron|tool_material|common|锭子/轴/传动
steel|tool_material|optional|钢制锭/针
>> 多锭手摇纺纱
## 珍妮机先用于棉纺，也可纺毛；效率提升具体数倍系常识叙述，未严谨考证。

T0086
water_head|energy|core|驱动水轮的水流落差
plant_fiber|material|core|棉条/待纺纤维
wrought_iron|tool_material|common|滚筒/机架
timber|tool_material|common|机架/水轮
steel|tool_material|optional|钢制零件
>> 水力纺纱；结实经纱
## 阿克莱特水力纺纱机用水轮，属于工厂制早期节点。

T0087
plant_fiber|material|core|棉条/粗纱
wrought_iron|tool_material|core|走车/锭子/机架
steel|tool_material|common|钢制锭/钢丝圈
coal|energy|optional|蒸汽动力（若蒸汽驱动）
water_head|energy|optional|水力驱动（若水力驱动）
>> 细匀强韧棉纱
## 走锭精纺机可水力或蒸汽驱动；首版给出两种动力可选。

T0088
steel|tool_material|core|圆锯片
timber|material|core|待锯木材
wrought_iron|tool_material|optional|轴/机架
water_head|energy|optional|早期水力驱动
electricity|energy|optional|电力驱动（后期）
>> 快速截断或纵向锯木
## 动力类型视时代与地点而定。

T0089
yarn|material|core|经纱与纬纱
wrought_iron|tool_material|core|机架/传动
steel|material|common|钢制机件
coal|energy|common|蒸汽动力燃料
water_head|energy|optional|水力驱动
electricity|energy|optional|电力驱动
>> 工厂化织布
## 动力织机可由蒸汽/水力/电力驱动；首版将蒸汽列为常见。

T0090
cereal_grain|material|core|待磨小麦/谷物
coal|energy|core|蒸汽机燃料
wrought_iron|tool_material|core|蒸汽机/磨辊与机架
steel|material|common|磨辊
timber|tool_material|optional|厂房/机壳
>> 批量磨制面粉
## 蒸汽磨粉机把蒸汽动力引入磨坊；磨辊/石磨的替换未细分。

T0091
cereal_grain|material|core|带穗谷物
wrought_iron|tool_material|common|滚筒/凹板/机架
timber|tool_material|common|木制机架
draft_animals|energy|common|畜力（或人力）驱动
steel|material|optional|钢制脱粒齿
>> 脱粒谷物
## 早期可为人力/畜力，后期用蒸汽/内燃/电力驱动（未一一列）。

T0092
cotton_lint|material|core|籽棉
timber|tool_material|common|机架
wrought_iron|tool_material|common|锯片/辊/曲柄
steel|material|optional|钢制锯片
>> 皮棉与棉籽（轧棉）
## 轧棉机把棉纤维与棉籽分离；棉籽可榨油/作饲料（未单列）。

T0093
tin_metal|material|common|镀锡罐体
glass|material|common|玻璃罐（另一容器路线）
salt|material|common|调味/防腐
fuelwood|energy|common|加热杀菌
vegetables_fruits|material|optional|蔬果原料
fish|material|optional|鱼肉原料
livestock|material|optional|肉类原料（经屠宰）
>> 罐头食品（长期保存）
## 容器路线有玻璃罐与镀锡薄板罐；首版都列 common，并非两种都要。

T0094
sulfur|material|core|火柴药头可燃成分
timber|material|common|木梗
nitre|material|common|早期氧化剂/硝酸盐
potash|auxiliary|uncertain|钾盐/氯酸钾前体（近代配方）
animal_fats|auxiliary|optional|粘合剂/蜡
paper|material|optional|火柴盒/纸包装
>> 火柴（摩擦取火）
## 摩擦火柴配方随年代与厂商差异很大（硫、氯酸钾、磷化物等）；首版原料判断不确定，不宜据此精确建模。

T0095
plant_fiber|material|core|棉条/粗纱
steel|tool_material|core|锭子、钢领、钢丝圈
wrought_iron|tool_material|common|机架/传动
electricity|energy|common|电机驱动（后期）
coal|energy|optional|蒸汽动力（早期）
>> 连续高速环锭纺纱
## 环锭纺纱机由粗纱连续牵伸加捻；具体锭速未定。

T0096
cereal_grain|material|core|待收割谷物
wrought_iron|tool_material|common|拨禾轮/机身
steel|material|common|割刀
draft_animals|energy|common|畜力推动
timber|tool_material|optional|木制机架
>> 机械收割谷物
## 马拉收割机；后期机引联合收割机见 T0104。

T0097
cereal_grain|material|core|小麦粒
steel|material|core|磨辊
wrought_iron|tool_material|common|机架/传动
coal|energy|common|蒸汽动力
electricity|energy|optional|电机驱动
>> 白面粉、麸皮
## 辊式磨粉替代部分石磨；具体筛理流程未建模。

T0098
cloth|material|core|待缝布料
yarn|material|core|缝纫线
wrought_iron|tool_material|core|机身/传动
steel|tool_material|core|针、梭、齿轮
timber|tool_material|optional|台板/机柜
>> 机械缝纫；成衣
## 家用/工业缝纫机结构不同；手摇/脚踏/电动驱动未分。

T0099
wrought_iron|tool_material|core|压缩机/机架
coal|energy|common|蒸汽驱动燃料
copper_metal|tool_material|common|蒸发器/管路
refrigerant|auxiliary|common|循环制冷工质
brine|auxiliary|optional|载冷盐水
>> 人工制冰；食品冷藏
## 早期制冷剂为乙醚、氨、二氧化硫等，后世有氟利昂；首版合并为 refrigerant。

T0100
timber|material|core|山毛榉等可弯曲木材
fuelwood|energy|common|加热水/产生蒸汽
wrought_iron|tool_material|optional|蒸煮罐/模具
steel|tool_material|optional|金属带/夹具
>> 曲木家具部件（椅背、椅腿）
## 蒸汽软化后入模弯曲；模具具体材料未细分。

T0101
hides_furs|material|core|待鞣兽皮
alloying_element_ores|material|common|铬铁矿→铬盐（铬鞣剂来源）
sulfuric_acid|auxiliary|common|制铬盐/调节酸度
salt|auxiliary|common|生皮防腐
freshwater|material|common|浸皮/清洗
lime|auxiliary|optional|脱毛/碱膨胀
>> 铬鞣皮革
## 首版把铬矿并入 alloying_element_ores；若细化应拆出铬矿。

T0102
milk_raw|material|common|牛奶（巴氏消毒最先用于酒）
ethanol|material|common|酒类
fuelwood|energy|common|加热
coal|energy|optional|煤加热
glass|tool_material|optional|瓶/容器
>> 杀菌的乳/酒
## 62–65℃短时加热为常见描述；具体温度/时间未定，不作定量。

T0103
hides_furs|material|core|待鞣皮张
timber|tool_material|common|转鼓桶体
wrought_iron|tool_material|common|轴、齿轮、机架
tannin_material|auxiliary|common|鞣液
freshwater|material|common|鞣液/清洗
salt|auxiliary|optional|生皮保存
>> 批量鞣革
## 转鼓使皮张与鞣液均匀接触；动力可为人力/水力/蒸汽。

T0104
cereal_grain|material|core|待收割谷物
wrought_iron|tool_material|core|机身/拨禾轮/割刀
steel|material|common|割刀/脱粒部件
diesel|energy|common|内燃机动力燃料
draft_animals|energy|optional|早期马拉
vulcanized_rubber|tool_material|optional|轮胎
>> 收割、脱粒、清选联合作业
## 早期马拉、后期自走式内燃机；首版把柴油列为 common。

T0105
cereal_grain|material|core|能量饲料（玉米等）
oilseed|material|common|饼粕蛋白饲料
bone_antler|material|common|骨粉（矿物质）
salt|auxiliary|common|食盐
legumes|material|common|豆类蛋白
crop_residue|material|optional|粗纤维
fish|material|optional|鱼粉
>> 全价配合饲料
## 配方因畜种/阶段而异；首版列常见原料，不给配比。

T0106
cereal_grain|material|common|作物亲本/种子
livestock|material|common|种畜/家畜亲本
wild_germplasm|material|common|可选用的野生供体
arable_land|condition|common|育种试验田
>> 杂交种子/杂交种畜
## 杂交育种依赖遗传学知识；品种权/育种机构未列。常规育种见 T0033。

T0107
steel|material|core|机身/传动/车轮
pig_iron|material|common|发动机缸体/配重
diesel|energy|common|柴油（早期用汽油/煤油）
gasoline|energy|optional|汽油机版本
vulcanized_rubber|tool_material|common|轮胎
electricity|energy|optional|起动/照明/电器
>> 农田牵引动力与运输
## 燃料路线随年代变化；首版 diesel 为 common、gasoline 为 optional。

T0108
electricity|energy|core|压缩机/照明等用电
steel|tool_material|common|箱体/机架
copper_metal|tool_material|common|管路/电机绕组
plastic|tool_material|common|内胆/绝热/外壳（后期）
refrigerant|auxiliary|common|循环制冷工质
glass|tool_material|optional|门/保温瓶式早期结构
>> 家用冷藏
## 早期冰箱用氨/二氧化硫/氟利昂等工质；首版合并为 refrigerant。

T0109
cereal_grain|material|core|杂交玉米亲本自交系种子
arable_land|condition|core|制种/大田
freshwater|condition|common|灌溉/降水
nitrogen_fertilizer|material|common|高产出需氮肥配合
phosphate_fertilizer|material|optional|磷肥
soil_fertility|condition|common|地力
>> 杂交玉米种子；高产玉米
## 杂交玉米需隔离制种与人工去雄等劳力，未列。

T0110
poultry|material|core|种鸡/肉鸡苗
cereal_grain|material|core|能量饲料
oilseed|material|common|豆粕等蛋白饲料
freshwater|material|core|饮水与清洗
electricity|energy|common|控温、通风、供料
steel|tool_material|common|笼具/喂饲设备
building_land|condition|common|鸡舍用地
>> 集约化肉鸡/鸡蛋
## 工厂化养殖还依赖兽药、疫苗、配合饲料，资源目录未细列。

T0111
cereal_grain|material|core|半矮秆小麦种子/亲本
arable_land|condition|core|高产田块
freshwater|material|core|灌溉（水肥配合是增产关键）
nitrogen_fertilizer|material|core|氮肥
phosphate_fertilizer|material|optional|磷肥
soil_fertility|condition|common|地力
>> 半矮秆高产小麦
## 绿色革命品种依赖水、肥、农药/除草剂与推广体系；此处只列主要物质投入。

T0112
cereal_grain|material|core|不育系/恢复系水稻种子与亲本
arable_land|condition|core|水田
freshwater|material|core|灌溉/蓄水
nitrogen_fertilizer|material|common|氮肥
phosphate_fertilizer|material|optional|磷肥
soil_fertility|condition|common|地力
>> 杂交水稻种子；稻谷
## 制种需隔离与人工辅助授粉等；未列。

T0113
stone|material|core|石镐头（燧石/硬岩）
timber|tool_material|common|木柄
plant_fiber|auxiliary|common|绑缚斧柄
bone_antler|tool_material|optional|鹿角镐
>> 掘土；采矿
## 石镐用于开采燧石矿等；金属镐另有上游冶金节点（未单列）。

T0114
native_copper|material|core|自然铜块
stone|tool_material|common|锤/砧
timber|tool_material|optional|木柄
charcoal|energy|optional|退火加热
>> 铜制小件/饰片
## 自然铜储量稀少；冷锻加工硬化可再退火。

T0115
clay|material|core|耐火黏土
fuelwood|energy|common|烧制坩埚
graphite|material|optional|石墨坩埚（后世）
>> 耐火热陶容器
## 早期坩埚为陶质；石墨坩埚是后世改良。

T0116
copper_ore|material|core|铜矿石（孔雀石等氧化矿）
charcoal|energy|core|炉火燃料与还原剂
clay|tool_material|common|炼炉/坩埚
fuelwood|energy|optional|辅助燃料/预热
>> 金属铜（红铜）
## 氧化铜矿较易还原；硫化矿需先焙烧（首版未分）。

T0117
copper_ore|material|core|含砷的铜矿石（如砷铜矿）
charcoal|energy|core|炉火燃料与还原剂
clay|tool_material|common|炼炉/坩埚
fuelwood|energy|optional|辅助燃料
>> 砷铜合金
## 砷铜是铜砷合金；具体矿物与工艺未细分，首版属于概括映射。

T0118
bone_antler|material|core|鹿角（镐头）
timber|tool_material|optional|木柄
stone|tool_material|optional|锤/磨石
>> 掘凿矿层
## 欧洲新石器燧石矿常用鹿角镐；分布/年代为常识性描述。

T0119
flint|material|core|优质燧石矿层
timber|tool_material|common|井框、支柱、梯
stone|tool_material|common|石锤/支护
bone_antler|tool_material|common|鹿角镐
charcoal|energy|optional|照明/取暖
>> 优质燧石
## 新石器竖井/坑道开采；规模与组织未建模。

T0120
copper_metal|material|core|金属铜
tin_metal|material|core|金属锡
charcoal|energy|core|熔炼燃料
clay|tool_material|common|坩埚/铸范
>> 青铜
## 锡可先炼成金属或直接以锡石配入；首版按金属锡处理。配比未定。

T0121
lead_ore|material|core|方铅矿等铅矿石
charcoal|energy|core|炉火燃料与还原剂
clay|tool_material|common|炼炉/坩埚
>> 铅
## 方铅矿常含银，灰吹法炼银 T0129 是后续分离路线。

T0122
meteoric_iron|material|core|陨铁块
charcoal|energy|common|加热燃料
stone|tool_material|common|锤/砧
timber|tool_material|optional|木柄
>> 陨铁珠饰、匕首
## 陨铁来源稀有且偶然；镍铁合金天然较韧。

T0123
stone|material|core|石制阴模
copper_metal|material|core|铜液
tin_metal|material|optional|合金配入
charcoal|energy|common|熔化铜的燃料
clay|material|optional|泥范也可替代石范
>> 铜斧、铜镞等铸件
## 石范耐磨但形状受限；泥范（T0130）更灵活。

T0124
charcoal|energy|core|加热金属坯料
sponge_iron|material|common|块炼铁坯料
bronze|material|common|青铜坯料
copper_metal|material|optional|红铜坯料
stone|tool_material|common|锤/砧
timber|tool_material|optional|木柄/风箱
>> 致密金属坯；锻件
## 泛化节点：对象可为铜、青铜或铁；具体金属择一。

T0125
hides_furs|material|core|皮囊
timber|tool_material|common|风管/框架
plant_fiber|auxiliary|common|皮绳/缝合线
bronze|tool_material|optional|风口/阀门
wrought_iron|tool_material|optional|铁制风口/阀门
>> 向炉内鼓风；提高炉温与燃烧效率
## 皮囊通过往复挤压鼓风；需要人力/畜力驱动（未列为资源）。

T0126
beeswax|material|core|可熔失的蜡模
clay|material|common|型壳/范料
charcoal|energy|common|熔蜡/熔铜
copper_metal|material|core|青铜液
tin_metal|material|optional|青铜合金
>> 精密青铜铸件；雕像、礼器
## 失蜡法可铸造复杂形状；蜡模被熔失后需新蜡。

T0127
gold_ore|material|core|河砂中的砂金
freshwater|material|core|淘洗用水
timber|tool_material|common|淘盘/溜槽
>> 砂金
## 利用金与砂砾比重差富集；具体回收率未定。

T0128
timber|tool_material|common|井框、支柱、梯
stone|tool_material|common|石支护/石锤
wrought_iron|tool_material|common|镐、凿等铁工具
charcoal|energy|optional|井下照明/取暖
copper_ore|material|optional|铜矿体（目标矿种示例）
tin_ore|material|optional|锡矿体（目标矿种示例）
iron_ore|material|optional|铁矿体（目标矿种示例）
gold_ore|material|optional|金矿体（目标矿种示例）
>> 深部矿石
## 泛化采矿方法：目标矿体随矿区而定，列代表矿种为 optional；竖井需排水/通风/支护。

T0129
lead_ore|material|core|含银方铅矿
silver_ore|material|optional|富银矿/自然银替代进料；本条主线为含银方铅矿
lead_metal|auxiliary|common|铅捕集银
charcoal|energy|common|熔炼燃料
clay|tool_material|common|灰吹炉/骨灰皿
atmosphere|auxiliary|common|吹风氧化铅
>> 银
## 灰吹法以铅捕集银、氧化吹去铅；有铅烟毒性（未建模）。

T0130
clay|material|core|泥范/范芯
copper_metal|material|core|铜液
tin_metal|material|optional|配锡
charcoal|energy|common|熔铜燃料
sand|material|optional|范料羼砂
manure|auxiliary|optional|范料掺牛粪/稻壳等有机纤维
>> 青铜礼器、工具
## 泥范可做复杂器形；范料配方因地区而异。

T0131
iron_ore|material|core|铁矿石
charcoal|energy|core|燃料与还原剂
clay|tool_material|common|块炼炉
atmosphere|auxiliary|common|鼓风供氧
>> 块炼铁（海绵铁）
## 低温固态还原得到海绵状铁，含渣需锻打；首版不涉炉温数字。

T0132
sponge_iron|material|core|块炼铁坯
charcoal|energy|core|加热燃料
stone|tool_material|common|锤/砧
timber|tool_material|optional|柄/风箱
>> 锻接铁坯；复合锻件
## 加热叠合锤打使接触面固结；需反复加热。

T0133
iron_ore|material|core|铁矿石
charcoal|energy|core|燃料与还原剂
limestone|auxiliary|common|熔剂（造渣）
clay|tool_material|common|炉体
atmosphere|auxiliary|common|鼓风
brick|tool_material|optional|耐火砖炉衬（后期）
>> 生铁（铁水）
## 需较高炉温；鼓风皮囊/高炉等节点另列。

T0134
pig_iron|material|core|白口铸铁件
charcoal|energy|common|退火燃料
clay|tool_material|common|退火炉/箱
>> 可锻铸铁
## 通过退火脱碳/石墨化使铸铁变软；工艺参数未定。

T0135
wrought_iron|material|common|低碳铁料
charcoal|material|core|渗碳剂与燃料
clay|tool_material|core|密封坩埚
iron_ore|material|optional|可加入少量矿石/氧化剂
>> 高碳钢（坩埚钢）
## 坩埚钢需要密闭高温长时间；具体配料与炉温未定。

T0136
wrought_iron|material|core|低碳铁件
charcoal|material|core|渗碳介质/燃料
clay|tool_material|common|渗碳箱/炉
bone_antler|auxiliary|optional|骨炭/含氮渗剂
>> 表面硬化钢件
## 碳渗入表层形成高碳层；渗层深度/时间未定。

T0137
water_head|energy|core|驱动水轮的水流
timber|tool_material|core|水轮、轴、叶片
wrought_iron|tool_material|optional|轴/铁箍
stone|tool_material|common|轴承/基座
>> 旋转动力（磨粉、鼓风、提水）
## 水车是早期水能转换装置；具体要求的地形落差未定。

T0138
steel|material|common|加热的钢件
charcoal|energy|common|加热燃料
freshwater|material|common|水淬介质
animal_fats|auxiliary|optional|油淬介质
wrought_iron|material|optional|低碳铁件渗碳后淬火
>> 硬化钢件
## 淬火提高硬度但可能变脆；回火（未列）可调韧性。

T0139
natural_gas|material|core|天然气
bamboo|tool_material|core|竹管引气/井管
wrought_iron|tool_material|common|钻头/工具
timber|tool_material|common|井架
brine|condition|common|井卤（煮盐目的）
charcoal|energy|optional|后备燃料
>> 天然气；井盐
## 四川自贡卓筒井/天然气井传统；与 T0147 卓筒井相关。

T0140
pig_iron|material|core|生铁
charcoal|energy|common|炉燃料
clay|tool_material|common|炉衬
atmosphere|auxiliary|common|搅拌氧化脱碳
>> 钢料
## 炒钢在炉内搅拌生铁液脱碳；氧源可为空气。

T0141
water_head|energy|core|水流水能
wrought_iron|tool_material|common|连杆/轴/铁件
timber|tool_material|common|水车/机架
hides_furs|material|common|鼓风皮囊
>> 水力鼓风
## 水排用水力驱动皮囊向冶铁炉连续鼓风；是水力与冶金的结合。

T0142
coal|material|core|地下煤层
timber|tool_material|common|矿井支护
wrought_iron|tool_material|common|镐/凿/铁工具
charcoal|energy|optional|照明/取暖
>> 煤
## 宋以后规模化用于冶铁；具体起源与规模未定。

T0143
sponge_iron|material|common|铁料
wrought_iron|material|common|铁坯
charcoal|energy|core|折叠锻打加热
freshwater|material|optional|淬火/清洗
clay|tool_material|optional|炉具
>> 优质钢材（百炼钢）
## 反复加热折叠锻打排出夹杂；靠经验观察，无定量。

T0144
iron_ore|material|core|铁矿石
charcoal|energy|common|早期燃料/还原剂
coke|energy|optional|后期焦炭替代木炭
limestone|auxiliary|common|熔剂
brick|tool_material|common|高炉/热风炉炉体
atmosphere|auxiliary|common|鼓风
>> 生铁
## 高炉是竖式连续炼铁；具体产量无可靠数据。焦炭路线见 T0155。

T0145
pig_iron|material|core|生铁液
wrought_iron|material|core|熟铁料
charcoal|energy|core|加热燃料
clay|tool_material|common|炉/坩埚
>> 灌钢（高碳钢）
## 生铁液淋入熟铁料合炼；操作细节有不同流派。

T0146
wind_energy|energy|core|风
timber|tool_material|common|塔架/风轮叶片
cloth|tool_material|common|风帆叶片
wrought_iron|tool_material|optional|轴/传动铁件
stone|tool_material|common|基座/磨盘
>> 风动力（提水、磨粮）
## 风车在风能资源好的地方可用；无风时无产出（未建模）。

T0147
wrought_iron|tool_material|common|铁钻头
bamboo|tool_material|common|竹缆/井管
timber|tool_material|optional|井架
charcoal|energy|optional|照明/炉用
>> 深井盐卤
## 卓筒井用小口径冲击钻取卤；产出归 brine，不提纯为盐（见制盐）。

T0148
zinc_ore|material|core|菱锌矿/闪锌矿
charcoal|energy|core|还原剂与燃料
clay|tool_material|core|坩埚/冷凝器
>> 锌（蒸馏冷凝）
## 锌沸点低，需密闭加热与冷凝；工艺细节未展开。

T0149
copper_ore|material|core|铜矿石（氧化铜/胆矾等）
wrought_iron|material|core|铁，置换铜离子
freshwater|material|common|溶解铜盐的水
charcoal|energy|optional|焙烧硫化矿
>> 铜
## 湿法炼铜：铁置换硫酸铜溶液；需先把矿石氧化/溶解。

T0150
copper_metal|material|common|铜棒/铜坯
gold_metal|material|optional|金丝原料
silver_metal|material|optional|银丝原料
steel|material|optional|钢丝原料
stone|tool_material|common|拉丝模具（硬石）
charcoal|energy|optional|退火
animal_fats|auxiliary|optional|拉拔润滑
>> 金属细丝
## 拉丝需逐级缩小的模具；具体金属择一。

T0151
atmosphere|condition|core|送入井下的新鲜空气
timber|tool_material|common|风道/风窗/风箱
hides_furs|material|common|风箱皮囊
wrought_iron|tool_material|optional|铁风管/机件
charcoal|energy|optional|通风炉/照明
>> 井下通风；稀释瓦斯
## 核心是换气量；首版未给风量阈值，以 atmosphere+设备材料近似。

T0152
gold_ore|material|core|含金矿石/砂金
mercury_metal|material|core|水银
mercury_ore|material|optional|若就地炼汞再混汞则需辰砂矿；默认来料为汞
freshwater|material|common|矿浆/洗矿水
charcoal|energy|optional|蒸馏回收汞加热
clay|tool_material|optional|曲颈罐/承接器
>> 金（汞齐提金）
## 汞齐化后加热蒸汞；汞有毒且污染（未建模）。

T0153
brick|tool_material|core|耐火炉顶/炉体砖
wrought_iron|tool_material|common|炉门/机件
coal|energy|common|加热燃料
charcoal|energy|optional|木炭替代
limestone|auxiliary|optional|炉衬/造渣
>> 炉料高温加热（熔炼、退火）
## 反射炉使火焰热辐射到炉料，减少灰分污染；用途多样。

T0154
coal|material|core|炼焦煤
brick|tool_material|common|焦炉炉体
>> 焦炭；副产煤焦油、煤气
## 隔绝空气干馏；首版不区分焦煤/肥煤，产出率未定。

T0155
iron_ore|material|core|铁矿石
coke|energy|core|焦炭（还原剂+燃料）
limestone|auxiliary|common|熔剂
brick|tool_material|common|高炉炉衬
atmosphere|auxiliary|common|鼓风
>> 生铁
## 焦炭替代木炭，减少对森林的依赖（见 T0144）。

T0156
wrought_iron|tool_material|common|气缸、连杆、机架
pig_iron|tool_material|common|铸铁件
coal|energy|core|锅炉燃料
freshwater|material|core|锅炉用水（蒸汽来源）
brass|tool_material|common|阀门/配件
copper_metal|tool_material|common|锅炉管/铜件
steel|tool_material|optional|后期钢制零件
>> 机械动力；矿井抽水
## 早期蒸汽机为大气式/纽科门式，耗煤高；瓦特改良见 T0159。

T0157
pig_iron|material|core|生铁锭
coke|energy|core|焦炭
limestone|auxiliary|common|熔剂
brick|tool_material|common|炉衬
atmosphere|auxiliary|common|鼓风
>> 铁水（供铸造）
## 冲天炉为竖式熔铁炉；具体燃烧比未定。

T0158
steel|material|common|待镀铁件/钢件
zinc_metal|material|core|熔融锌
coal|energy|common|加热
clay|tool_material|optional|镀锌坩埚
>> 镀锌铁件/钢板
## 热镀锌把锌镀在铁件表面防腐蚀；锌层厚度未定。

T0159
wrought_iron|tool_material|core|气缸/连杆/机架
pig_iron|tool_material|common|铸铁件
coal|energy|core|锅炉燃料
freshwater|material|core|锅炉用水
brass|tool_material|common|阀门/配件
steel|tool_material|optional|后期钢件
>> 高效蒸汽动力（矿井抽水、传动）
## 瓦特蒸汽机增设分离冷凝器；具体效率提升数值未严谨考证，不列。

T0160
pig_iron|material|core|生铁
coal|energy|common|反射炉燃料
brick|tool_material|common|反射炉炉体
atmosphere|auxiliary|common|搅拌氧化脱碳
charcoal|energy|optional|木炭替代
>> 熟铁（搅拌铁/热铁）
## 搅炼在氧化气氛下脱碳；劳动强度大，具体工艺未建模。

T0161
steel|material|core|钢坯
pig_iron|tool_material|common|轧辊/机架
coal|energy|common|蒸汽动力
freshwater|auxiliary|optional|冷却水
electricity|energy|optional|电机驱动
>> 钢板、条钢、钢轨
## 轧钢机用旋转轧辊连续变形成形；具体型号未分。

T0162
coal|material|core|煤
brick|tool_material|common|煤气发生炉/干馏炉
wrought_iron|tool_material|common|管道/炉件
freshwater|auxiliary|optional|水封/冷却
>> 煤制气（可燃煤气）
## 副产煤焦油；煤气热值未定。

T0163
copper_metal|material|core|铜片（正极）
zinc_metal|material|core|锌片（负极）
brine|auxiliary|common|盐水电解质
sulfuric_acid|auxiliary|optional|稀酸电解质
cloth|auxiliary|optional|浸液隔层
>> 持续电流
## 伏打电堆把化学能直接转成电能；不是资源“电”投入，而是产出。

T0164
wrought_iron|tool_material|core|气缸/锅炉/机架
steel|tool_material|common|高压部件
coal|energy|core|锅炉燃料
freshwater|material|core|锅炉用水
brass|tool_material|optional|阀门/配件
>> 紧凑高功率蒸汽动力；机车/船舶动力
## 高压蒸汽提高热效率，但需要更坚固的锅炉与密封。

T0165
coal_gas|material|core|可燃煤气
wrought_iron|tool_material|common|灯管/灯柱
glass|tool_material|optional|灯罩/灯具
brass|tool_material|optional|阀门/接头
>> 煤气照明
## 煤气灯先在街道/工厂使用，后逐步被电灯替代。

T0166
electricity|energy|core|电解电源
graphite|tool_material|common|电极
salt|material|optional|熔盐/盐水电介质
brine|material|optional|含盐水溶液
>> 电解精炼/电积金属
## 泛化工艺：对象金属不同则原料不同（见 T0184 铜、T0195 铝）；首版只列共性投入。

T0167
charcoal|material|core|炭棒/炭极
copper_metal|tool_material|common|导线/电极支架
electricity|energy|core|电弧电源
glass|tool_material|optional|灯罩
>> 电弧照明
## 弧光强、耗电大；早期用于街道/灯塔。

T0168
wrought_iron|tool_material|common|金属网罩/灯体
brass|tool_material|common|灯体/接头
glass|tool_material|optional|灯罩
animal_fats|material|optional|灯油（鲸油/兽脂）
>> 矿工安全照明
## 安全矿灯靠金属网罩阻止火焰点燃瓦斯；确切网数/结构未定。

T0169
copper_metal|tool_material|core|通电线圈
wrought_iron|tool_material|core|软铁芯
electricity|energy|common|产生磁场的电流
cloth|auxiliary|optional|线圈绝缘包布
steel|tool_material|optional|外壳/磁轭
>> 磁场；电动机/发电机基础
## 电磁铁需要通电线圈与铁芯；永磁体不在此列。

T0170
water_head|energy|core|水流落差/动能
wrought_iron|tool_material|common|转轮/轴/机壳
steel|tool_material|common|现代转轮/部件
pig_iron|tool_material|common|机壳/铸件
brick|tool_material|optional|厂房/引水结构
>> 水能→机械能
## 冲击式/反击式水轮机未细分；首版与老式水车按技术节点区分。

T0171
brick|tool_material|core|耐火砖热风炉炉体
wrought_iron|tool_material|core|热风管/换热器
steel|tool_material|common|管道/外壳
coal|energy|common|加热燃料
coal_gas|energy|optional|煤气加热
limestone|auxiliary|optional|炉衬材料
>> 预热鼓风；降低焦比
## 热风炉预热进入高炉的空气，是炼铁节能的关键。

T0172
copper_metal|tool_material|core|线圈
wrought_iron|tool_material|common|磁芯/机壳
steel|tool_material|common|轴/外壳
coal|energy|common|蒸汽动力（原动机）
water_head|energy|optional|水力驱动
vulcanized_rubber|tool_material|optional|绝缘
cloth|auxiliary|optional|绝缘包布
>> 直流电
## 发电机把机械能转成电能；需要原动机（蒸汽机/水轮机等，资源投入用它耗的能源近似）。

T0173
copper_metal|tool_material|core|定子/转子绕组
steel|material|common|磁芯/轴
pig_iron|tool_material|common|机壳
electricity|energy|core|输入电能
vulcanized_rubber|tool_material|optional|绝缘
>> 机械能（电动机动力）
## 电动机把电能转成机械能；首版把 electricity 列为 energy 投入。

T0174
steel|material|core|钢丝
coal|energy|common|炼钢/拉丝能耗
lubricant|auxiliary|optional|拉拔/使用润滑
>> 钢丝绳（矿井提升、索道、船舶）
## 钢丝扭结成绳；具体用途/强度未分。

T0175
hydrogen_gas|material|core|氢气
oxygen_gas|material|common|氧气
atmosphere|material|optional|空气作为氧源
plastic|tool_material|common|膜/外壳
graphite|tool_material|common|电极
copper_metal|tool_material|common|导线/集流
>> 直接发电
## 需催化剂（铂等贵金属，未单列）；氢源受限是首版最大不确定。

T0176
electricity|energy|core|电解电源
salt|auxiliary|common|镀液/电解质
sulfuric_acid|auxiliary|common|镀液/前处理
freshwater|material|common|清洗/配液
copper_metal|material|optional|镀铜
silver_metal|material|optional|镀银
gold_metal|material|optional|镀金
zinc_metal|material|optional|镀锌
>> 金属表面镀层（防腐/装饰）
## 镀种多样，择一或多种；首版不列槽液配方。

T0177
pig_iron|material|core|铁水
atmosphere|auxiliary|core|吹入空气（氧）
brick|tool_material|common|转炉炉衬
charcoal|energy|optional|上游铁料所需燃料
alloying_element_ores|material|optional|合金钢配料
>> 钢
## 贝塞麦转炉用空气脱碳；对磷硫控制有限（见碱性转炉 T0187）。

T0178
wrought_iron|tool_material|core|颚板/机架
steel|tool_material|common|耐磨颚板
coal|energy|common|蒸汽驱动
electricity|energy|common|电力驱动
stone|material|optional|待破碎矿石/石料
>> 初碎矿石/石料
## 颚式破碎机用于把矿石粗碎到小块；具体粒度未定。

T0179
wrought_iron|tool_material|common|钻具/井架铁件
steel|tool_material|common|钻杆/钢丝绳
timber|tool_material|common|井架
coal|energy|common|蒸汽机动力
clay|auxiliary|common|泥浆
freshwater|material|optional|配泥浆/冷却
>> 原油；天然气
## 1859 年美国宾夕法尼亚第一口商用油井（常识性叙述）；储层/产率未建模。

T0180
lead_metal|material|core|铅板/铅粉
sulfuric_acid|auxiliary|core|稀硫酸电解液
glass|tool_material|optional|早期容器
plastic|tool_material|optional|现代外壳/隔板
electricity|energy|optional|充电
>> 可充放电的电能储存
## 铅酸电池用 Pb/PbO₂ 与稀硫酸；具体容量未定。

T0181
coal_gas|material|core|煤气燃料
wrought_iron|tool_material|core|气缸/机架
steel|material|common|活塞/阀门
coal|material|common|制气原料
freshwater|auxiliary|optional|冷却水
>> 煤气内燃机动力
## 煤气机是最早的内燃机类型之一；煤气需现场制备。

T0182
pig_iron|material|core|生铁
wrought_iron|material|optional|废钢/熟铁料
coal_gas|energy|common|煤气蓄热炉燃料
coal|energy|common|煤气来源
brick|tool_material|common|炉衬/蓄热室
limestone|auxiliary|common|造渣剂
atmosphere|auxiliary|common|氧化气氛
>> 平炉钢
## 平炉可熔化生铁+废钢并控制成分；具体炉衬/燃料路线未尽。

T0183
copper_metal|tool_material|core|电枢绕组
steel|tool_material|common|磁芯/转轴
wrought_iron|tool_material|common|机壳
coal|energy|common|汽轮机/蒸汽动力
water_head|energy|optional|水力驱动
>> 交流电
## 交流发电机为远距离输电提供电源；与直流发电机 T0172 区分。

T0184
copper_metal|material|core|粗铜阳极
electricity|energy|core|电解电源
sulfuric_acid|auxiliary|core|电解液
freshwater|material|common|配酸/清洗
lead_metal|tool_material|optional|电极板/槽衬
>> 高纯铜
## 电解精炼以粗铜为阳极、纯铜为阴极；具体纯度未定。

T0185
wrought_iron|tool_material|core|转筒/机架
steel|tool_material|common|钢球/衬板
electricity|energy|common|电机驱动
coal|energy|optional|蒸汽驱动
stone|material|optional|待磨矿石/石料
>> 细磨矿料
## 球磨机用钢球冲击磨细矿石；为选矿/冶金备料。

T0186
steel|material|core|气缸/曲轴/连杆
wrought_iron|tool_material|common|机身/机架
gasoline|energy|core|汽油
electricity|energy|optional|点火
coal_gas|energy|optional|煤气（早期煤气机路线）
lubricant|auxiliary|optional|润滑
>> 四冲程内燃机动力
## 四冲程循环：吸气-压缩-做功-排气；首版不绑定具体压缩比。

T0187
pig_iron|material|core|高磷生铁
limestone|material|core|石灰质炉衬/造渣
atmosphere|auxiliary|common|吹风氧化
brick|tool_material|common|转炉炉衬（碱性）
alloying_element_ores|material|optional|合金配料
>> 钢（可脱磷脱硫）
## 碱性转炉用石灰质炉衬处理高磷生铁；反应细节未建模。

T0188
glass|tool_material|core|玻璃泡壳
copper_metal|tool_material|common|导线/灯头
electricity|energy|core|照明电能
bamboo|material|optional|早期碳丝（竹丝炭化）
charcoal|material|optional|碳丝/吸气剂
>> 电照明
## 现代白炽灯用钨丝（未单列）；首版不含钨矿，属于缺项。

T0189
electricity|energy|core|电弧电源
steel|material|core|焊条/母材
wrought_iron|material|common|待焊铁件
limestone|auxiliary|common|焊条药皮
oxygen_gas|auxiliary|optional|助燃/切割
copper_metal|tool_material|optional|电缆/焊钳
>> 金属熔焊
## 电弧热熔化焊条与母材；焊条药皮配方未细分。

T0190
water_head|energy|core|筑坝截流的水能
concrete|tool_material|core|坝体
steel|tool_material|common|水轮机组/闸门
copper_metal|tool_material|common|发电机绕组
>> 水电
## 水电站把水能→机械能→电能；大坝材料以 concrete 表示。

T0191
electricity|material|core|输送的电能
copper_metal|tool_material|common|导线
steel|tool_material|common|铁塔/构架
aluminum_metal|tool_material|common|架空导线
glass|tool_material|optional|绝缘子
plastic|tool_material|optional|电缆绝缘/护套
>> 输配电
## 电网需要发电、输电、配电、用电协同；首版只列导线与结构材料。

T0192
gasoline|energy|core|汽油燃料
steel|material|core|气缸/曲轴/机体
wrought_iron|tool_material|common|机身/机架
aluminum_metal|tool_material|optional|现代缸体/活塞
electricity|energy|optional|点火
vulcanized_rubber|tool_material|optional|密封/轮胎
>> 轻便内燃动力（汽车、飞机）
## 汽油机体积小、功率重量比高；具体热效率未定。

T0193
steel|material|core|汽轮机叶轮/轴
wrought_iron|tool_material|common|机壳/机架
coal|energy|common|锅炉燃料
freshwater|material|common|锅炉给水/冷却
coal_gas|energy|optional|煤气燃料
>> 大功率旋转动力；发电
## 汽轮机用高压蒸汽连续冲击多级叶片；需配套锅炉/凝汽器（未列）。

T0194
copper_metal|tool_material|core|绕组
steel|tool_material|core|铁芯（硅钢）
glass|tool_material|optional|绝缘子
paper|tool_material|optional|绝缘纸
petroleum|auxiliary|optional|绝缘油（需精炼）
plastic|tool_material|optional|绝缘/外壳
>> 升降交流电压
## 变压器利用电磁感应；首版用 petroleum 表示矿物绝缘油来源（未单列油品）。

T0195
alumina|material|core|氧化铝
bauxite|material|common|自产氧化铝的碱法上游；直接入槽为氧化铝
electricity|energy|core|电解电源
cryolite|auxiliary|common|熔剂（降低熔点）
coal_tar|material|common|炭素阳极原料（沥青焦）
graphite|tool_material|optional|炭素电极
steel|tool_material|optional|电解槽/母线
>> 金属铝
## 电解铝耗电巨大；炭阳极、氟盐等未细分。首版确定但粗略。

T0196
electricity|energy|core|焊接电流
steel|material|core|被焊钢板/钢件
copper_metal|tool_material|common|电极（铜合金）
wrought_iron|material|optional|铁件
>> 电阻焊连接
## 利用接触电阻热压合；点焊/缝焊等未分。

T0197
gold_ore|material|core|含金矿石
sodium_cyanide|material|core|氰化浸出药剂
zinc_metal|auxiliary|common|锌粉置换回收金
lime|auxiliary|common|调节碱度
freshwater|material|common|浸出液/清洗
electricity|energy|optional|破碎/搅拌
>> 金
## 氰化物剧毒；首版不描述工艺细节，污染风险未建模。

T0198
copper_metal|tool_material|core|定子绕组
steel|tool_material|core|硅钢片/转子
wrought_iron|tool_material|common|机壳
electricity|energy|core|输入电能
aluminum_metal|tool_material|optional|笼型转子（替代铜）
>> 交流电动机动力
## 感应电动机靠旋转磁场驱动转子；坚固耐用、适合工业。

T0199
wind_energy|energy|core|风能
steel|tool_material|common|塔架
copper_metal|tool_material|core|发电机绕组
wrought_iron|tool_material|common|机架/机件
plastic|tool_material|optional|叶片（现代）
lead_metal|tool_material|optional|蓄电池组
>> 风电；蓄电池充电
## 早期多为多叶片小型风机给蓄电池充电；现代大型风机未细建模。

T0200
electricity|material|core|三相交流电
copper_metal|tool_material|core|输电导线/绕组
steel|tool_material|core|电机铁芯/铁塔
aluminum_metal|tool_material|optional|导线（替代铜）
glass|tool_material|optional|绝缘子
>> 三相输配电系统
## 三相系统由发电机、变压器、电动机组成；首版只列共性材料。

T0201
diesel|energy|core|柴油燃料
steel|material|core|气缸/曲轴/机体
wrought_iron|tool_material|common|机架/机件
aluminum_metal|tool_material|optional|现代缸体
electricity|energy|optional|起动/电器
vulcanized_rubber|tool_material|optional|密封/轮胎
lubricant|auxiliary|optional|润滑
>> 重载内燃动力
## 柴油机靠高压压缩点燃，热效率较高；具体压缩比未定。

T0202
atmosphere|material|core|空气原料
electricity|energy|core|压缩/制冷/分离
steel|tool_material|core|深冷设备/储罐
copper_metal|tool_material|common|换热器/管路
aluminum_metal|tool_material|optional|空分设备流道
>> 氧气、氮气（及氩等稀有气）
## 深冷精馏分离空气；首版产出写氧气/氮气，氩气另列 argon_gas。

T0203
aluminum_metal|material|core|铝粉/铝粒
iron_ore|material|core|氧化铁（铁鳞）
steel|material|core|待焊钢轨/钢件
charcoal|energy|optional|引燃剂
>> 钢轨焊接
## 铝热反应放出高温铁水；铝热剂配比未定。

T0204
electricity|energy|core|电弧电源
graphite|tool_material|core|石墨电极
pig_iron|material|common|生铁
wrought_iron|material|optional|废钢/海绵铁
lime|auxiliary|common|造渣
alloying_element_ores|material|optional|合金钢配料
>> 电炉钢（合金钢）
## 电弧炉炼钢以废钢/海绵铁为主；首版用 pig_iron 代表金属炉料之一。

T0205
steel|material|core|钻杆/钻头
wrought_iron|tool_material|common|转盘/井架
coal|energy|common|蒸汽/发电能源
electricity|energy|common|电机/泵送
clay|auxiliary|common|钻井泥浆
freshwater|material|common|泥浆/冷却
>> 深井（油气井）
## 旋转钻探用循环泥浆清除岩屑；具体钻深未定。

T0206
oxygen_gas|material|core|助燃氧气
acetylene|material|core|乙炔燃气
steel|material|common|待焊/切割钢件
wrought_iron|material|optional|铁件
copper_metal|tool_material|optional|焊嘴/导管
>> 高温火焰焊接/切割
## 乙炔由电石/天然气制取；首版未单列电石。

T0207
geothermal_energy|energy|core|地下热能/地热蒸汽
steel|tool_material|common|汽轮机/井管
copper_metal|tool_material|common|发电机绕组
concrete|tool_material|common|井口/厂房/回灌
freshwater|auxiliary|optional|冷却/回灌
>> 地热电力
## 要求地热资源接近发电所需品质（温度/流量未定）；首版只作场地条件。

T0208
freshwater|material|core|矿浆/浮选用水
electricity|energy|common|破碎/搅拌/浮选
coal_tar|auxiliary|common|浮选药剂原料（起泡剂/捕收剂）
lime|auxiliary|common|pH调整剂
copper_ore|material|optional|硫化铜矿（代表性矿种）
zinc_ore|material|optional|闪锌矿（代表性矿种）
lead_ore|material|optional|方铅矿（代表性矿种）
>> 精矿（铜/铅/锌等）
## 起泡剂/捕收剂配方未细分；浮选法适于细粒硫化矿。

T0209
aluminum_metal|material|core|铝基体
copper_metal|material|common|铜（合金元素）
alloying_element_ores|material|common|镁、锰等合金元素
electricity|energy|common|熔炼/加工
coal|energy|optional|熔炼燃料
>> 硬铝（时效硬化铝合金）
## 具体合金成分/热处理未定；硬铝用于飞机骨架。

T0210
steel|material|core|钢基体
alloying_element_ores|material|core|铬、镍等合金元素
electricity|energy|common|电炉冶炼
coal|energy|optional|冶炼能源
oxygen_gas|auxiliary|optional|精炼脱碳
>> 不锈钢
## 铬/镍含量与钢种未定；依赖稀缺合金元素（见合金元素矿概述）。

T0211
wrought_iron|tool_material|core|减速箱/驴头/机架
steel|tool_material|common|游梁/连杆/钢丝绳
electricity|energy|core|电机驱动
lubricant|auxiliary|optional|润滑
>> 机械采油
## 游梁式抽油机用于低产油井；泵杆/井下泵未单列。

T0212
steel|material|core|涡轮/压气机/机壳
alloying_element_ores|material|common|耐热合金元素
wrought_iron|tool_material|common|机架
natural_gas|energy|common|气体燃料
coal_gas|energy|optional|煤气燃料
atmosphere|auxiliary|core|压气机进气/燃烧空气
>> 燃气动力；发电/航空动力
## 燃气轮机高温部件依赖镍基高温合金（未细分）。

T0213
argon_gas|material|core|氩气保护气
electricity|energy|core|焊接电源
steel|material|optional|钢焊件
aluminum_metal|material|optional|铝焊件
alloying_element_ores|material|optional|焊丝合金
copper_metal|tool_material|optional|电缆/焊枪
>> 氩弧保护焊
## 氩气由空分得到；首版不区分 TIG/MIG。

T0214
uranium_ore|material|core|铀矿石（核燃料）
graphite|material|core|慢化剂（石墨堆）
steel|tool_material|common|堆体/压力管
concrete|tool_material|common|屏蔽/厂房
freshwater|material|common|冷却剂
alloying_element_ores|material|optional|包壳/结构合金
>> 可控核裂变热能
## 首版不描述浓缩/钚生产；核安全与废料未建模。

T0215
freshwater|material|core|压裂液
sand|material|core|支撑剂（压裂砂）
steel|tool_material|common|套管/高压管线
cement|tool_material|common|固井
electricity|energy|common|泵送动力
>> 增产原油/天然气
## 压裂液添加剂（聚合物、酸等）未列，属不确定；容易污染地下水（未建模）。

T0216
pig_iron|material|core|铁水
oxygen_gas|material|core|顶吹纯氧
lime|auxiliary|core|造渣剂
brick|tool_material|optional|炉衬
alloying_element_ores|material|optional|合金配料
>> 钢
## 氧气顶吹转炉炼钢速度快、品种广；具体吹氧制度未定。

T0217
uranium_ore|material|core|铀燃料
concrete|tool_material|core|反应堆屏蔽/厂房
steel|tool_material|core|压力壳/汽轮机
copper_metal|tool_material|core|发电机绕组
freshwater|material|common|冷却
alloying_element_ores|material|optional|包壳/耐热合金
graphite|material|optional|石墨慢化堆型
>> 核电
## 核电站用堆芯产蒸汽驱动汽轮发电机组；首版不细分堆型。

T0218
refined_silicon|material|core|单晶硅/半导体硅
solar_energy|energy|core|太阳光能（运行期）
silver_metal|material|common|电极浆料
aluminum_metal|material|common|背电极/边框
glass|tool_material|common|盖板玻璃
plastic|tool_material|common|封装胶膜/背板
electricity|energy|common|制造过程耗电
coal|energy|optional|硅冶炼还原剂/能源
>> 光伏发电
## 光伏电池制造链复杂（多晶硅→硅片→电池）；首版只取代表性物资。

T0219
freshwater|material|core|压裂液
sand|material|core|支撑剂
steel|tool_material|common|水平井套管
cement|tool_material|common|固井
electricity|energy|common|泵送/钻井动力
>> 页岩气
## 需水平钻+水力压裂；压裂液添加剂未列。环境风险未建模。

T0220
clay|material|core|泥土/黏土
crop_residue|auxiliary|common|草筋/秸秆
freshwater|material|common|和泥用水
sand|material|optional|掺砂
solar_energy|condition|common|日晒干燥
timber|tool_material|optional|木模/夯具
>> 泥砖；泥墙
## 泥砖靠日晒而非窑烧；与烧结砖 T0225 区分。

T0221
freshwater|material|core|灌溉用水（河流/渠水）
arable_land|condition|common|受益的耕地条件
stone|material|common|砌渠/护坡
brick|material|common|渠壁/衬砌
clay|auxiliary|optional|黏土防渗
timber|tool_material|optional|闸门/量水木件
>> 灌溉渠；水浇地
## 是否灌溉由水资源和渠道工程共同决定；需水量未定量。

T0222
timber|tool_material|core|织机木架、综框、梭子
plant_fiber|material|core|棉/麻等经纱与纬纱原料
wool_fleece|material|optional|毛纺原料
silk_cocoon|material|optional|丝织原料
bronze|tool_material|optional|综件/配件
wrought_iron|tool_material|optional|铁件
>> 机织布；织物
## 先纺成纱（T0248/T0120等）再织造；本节点只列织机与被织原料。

T0223
timber|material|core|带榫卯的木构件
stone|tool_material|optional|石斧/石凿
wrought_iron|tool_material|common|凿/锯等加工工具
bone_antler|tool_material|optional|骨凿
>> 榫卯连接的木结构
## 木构连接不使用铁钉也能承力；各节点榫型未分。

T0224
clay|material|core|黄土/黏土（或砂质黏土）
sand|material|optional|掺砂调级配
crop_residue|auxiliary|common|稻草/麦秸加筋
freshwater|material|common|夯土加水
timber|tool_material|optional|夯杵、模板
stone|tool_material|optional|石夯
>> 夯土墙、台基
## 夯土靠分层夯实密实；土料配比与含水率未定。

T0225
clay|material|core|制砖黏土
fuelwood|energy|common|早期砖窑燃料
charcoal|energy|common|烧砖燃料
coal|energy|optional|后期砖窑燃料
freshwater|material|common|制坯加水
sand|auxiliary|optional|掺砂减少收缩
>> 烧结砖
## 烧成温度与黏土成分未定；需要成形、晾干、焙烧。

T0226
lime|material|core|生石灰/消石灰
sand|material|core|砂浆骨料
freshwater|material|common|拌合与消解
pozzolana|material|optional|可选火山灰提高耐水
charcoal|energy|optional|上游石灰煅烧
>> 石灰砂浆
## 石灰砂浆缓慢硬化、抗水有限；配比未定。

T0227
bronze|tool_material|common|砝码/零件
copper_metal|tool_material|optional|铜件
timber|tool_material|common|木横梁
stone|material|optional|石砝码
wrought_iron|tool_material|optional|铁件/刀口
>> 称量（比较重量）
## 需有两个悬挂盘和标定砝码；具体形制未分。

T0228
brick|material|core|砖砌暗沟
stone|material|common|石砌沟壁/盖板
lime|auxiliary|optional|砖缝灰浆
clay|material|optional|陶管/黏土管
freshwater|condition|common|冲刷水
building_land|condition|common|城市用地内铺设
>> 雨水/生活污水排放
## 靠重力坡降排水；水力学参数未定。

T0229
stone|material|core|拱券石块/拱砖
brick|material|common|砖拱
lime|auxiliary|common|砌筑灰浆
timber|tool_material|optional|施工拱架
building_land|condition|common|建造场地
>> 拱券结构
## 楔形砌块受压传力；需侧向支撑/拱脚。

T0230
stone|material|core|刻度盘/晷面
solar_energy|condition|core|阳光（日影来源）
bronze|material|common|晷针
copper_metal|material|optional|铜晷针
timber|tool_material|optional|底座
building_land|condition|optional|安置场地
>> 影时读数
## 日晷依赖晴日与纬度设置；夜间无读数。

T0231
timber|tool_material|core|床身/主轴/木件
wrought_iron|tool_material|common|切削刀具/顶尖
steel|tool_material|optional|高硬度刀具
bronze|tool_material|optional|轴套/轴承
stone|material|common|被加工石料（另一对象示例）
>> 旋削木/金属工件
## 工件随主轴旋转、刀具进给；动力来自人力/脚踏/水轮（未列资源）。

T0232
clay|material|core|夯土坝芯
stone|material|common|石砌溢洪/衬砌
timber|tool_material|optional|施工木件
lime|auxiliary|optional|砌石灰浆
freshwater|condition|common|拦蓄的来水
arable_land|condition|optional|灌区土地
>> 蓄水灌溉
## 古也门马里卜大坝；年代与工程细节未严谨考证。

T0233
groundwater|condition|core|地下含水层
freshwater|material|common|引出的地下水
stone|material|common|竖井/暗渠衬砌
brick|material|optional|砖衬井壁
timber|tool_material|optional|井架/支撑
arable_land|condition|optional|绿洲农田
>> 坎儿井；绿洲灌溉
## 借地下水重力自流；需一定含水层和坡度，数值未定。

T0234
freshwater|condition|core|通航/灌溉水体
arable_land|condition|common|开渠占用的土地
clay|material|optional|黏土防渗
stone|material|optional|护岸
brick|material|optional|砌岸
timber|tool_material|optional|木桩
wrought_iron|tool_material|optional|开挖工具
>> 运河航道；灌溉
## 运河需要连通水源和地势；是否可行需地形数据（未建）。

T0235
timber|tool_material|core|秤杆
bronze|tool_material|common|秤砣
wrought_iron|tool_material|optional|铁秤砣
stone|material|optional|石砣
>> 称重
## 杠杆平衡读数；与天平（T0227）不同，为一端悬物的杆秤。

T0236
freshwater|material|core|输送的清水
stone|material|core|石砌输水槽/桥墩
brick|material|common|砖拱/渠壁
concrete|material|common|罗马混凝土
lime|auxiliary|common|砌筑灰浆
lead_metal|tool_material|optional|铅管/接头
>> 城市供水
## 靠重力坡降连续供水；流量与坡度未定。

T0237
bronze|tool_material|common|青铜齿轮
copper_metal|tool_material|optional|铜齿轮
wrought_iron|tool_material|common|铁齿轮/轴
steel|tool_material|optional|钢齿轮
timber|tool_material|optional|木齿轮/机架
>> 转动/扭矩传递
## 齿形、模数与传动比未定；缺润滑会磨损。

T0238
bronze|material|core|泵缸/活塞
copper_metal|material|common|泵体
timber|tool_material|optional|支架/连杆
leather|material|common|皮碗密封
wrought_iron|material|optional|铁件
freshwater|material|common|被泵送的水
>> 提水；消防水柱
## 双缸活塞泵，人力驱动（动力未列为资源）。

T0239
freshwater|condition|core|岷江水系
arable_land|condition|common|成都平原灌区土地
stone|material|common|鱼嘴/飞沙堰等石构
bamboo|material|core|竹笼装石
timber|tool_material|optional|堰具
>> 无坝引水；灌溉
## 鱼嘴分水、飞沙堰溢洪、宝瓶口引水（常识性概述）。

T0240
timber|tool_material|core|螺旋叶片与筒体
freshwater|material|common|提升的水
bronze|tool_material|optional|青铜螺旋
wrought_iron|tool_material|optional|铁螺旋/轴
>> 提水灌溉/排水
## 阿基米德螺旋泵；需旋转驱动（未列能源）。

T0241
freshwater|condition|core|湘江—漓江连通水体
arable_land|condition|common|渠线占用土地
stone|material|common|陡门/堤石
timber|tool_material|optional|木构
wrought_iron|tool_material|optional|开挖工具
>> 运河航运；灌溉
## 越岭运河需开凿分水岭；工程土方量未定量。

T0242
lime|material|core|石灰
pozzolana|material|core|火山灰
stone|material|common|碎石骨料
sand|material|common|砂
freshwater|material|common|拌合水
>> 罗马混凝土
## 火山灰与石灰发生水硬反应；具体配比失传/未定。

T0243
bronze|tool_material|core|浑仪环圈/窥管
copper_metal|tool_material|optional|铜环
stone|material|optional|基座
timber|tool_material|optional|机座
>> 天体坐标观测
## 由多重同心环测赤经赤纬等；观测需晴天（未列条件）。

T0244
timber|tool_material|common|木曲柄
bronze|tool_material|optional|铜曲柄
wrought_iron|tool_material|common|铁曲柄/轴
steel|tool_material|optional|曲柄
>> 转动↔往复运动转换
## 曲柄连接转轴与连杆；具体尺寸未定。

T0245
stone|material|common|石砌穹顶
brick|material|common|砖砌穹顶
concrete|material|core|可浇筑穹顶混凝土
lime|auxiliary|common|砌筑灰浆
timber|tool_material|optional|施工拱架
>> 大跨度穹顶
## 万神殿为代表；需要起拱和侧推力平衡（未建模）。

T0246
bronze|material|core|地动仪樽体/龙口
copper_metal|material|optional|铜件
wrought_iron|tool_material|optional|附件
timber|tool_material|optional|基架
pottery|material|optional|丸/容器
>> 触发报震（方向指示）
## 张衡候风地动仪；仅能指示大致方位，不能预测。内部机构失传。

T0247
timber|tool_material|core|链轮、链板、车架
bamboo|material|optional|竹筒/竹件
plant_fiber|auxiliary|optional|绳索
wrought_iron|tool_material|optional|铁镟/铁件
freshwater|material|common|提升的水
>> 提水灌溉；排水
## 龙骨水车用木链带括板连续提水；人力或畜力驱动。

T0248
timber|tool_material|core|纺轮、木架
bamboo|tool_material|optional|锭杆
wrought_iron|tool_material|optional|铁件
animal_fats|auxiliary|optional|轴润滑
plant_fiber|material|core|棉/麻/毛等纤维原料
silk_cocoon|material|optional|缫丝/丝纺原料
>> 纱线
## 纺车把纤维加捻成纱；不同纤维工艺略异。

T0249
stone|material|core|拱石/桥墩石
lime|auxiliary|optional|砌缝灰浆
wrought_iron|tool_material|optional|铁件/拉杆
timber|tool_material|optional|施工拱架
building_land|condition|common|桥位沿岸
>> 石拱桥
## 赵州桥敞肩石拱代表；跨径与承载未定。

T0250
freshwater|condition|core|运河航道水体
arable_land|condition|common|开挖占用的农田
timber|tool_material|optional|船闸/施工木件
stone|material|common|堤岸/闸基
brick|material|common|闸壁/护岸
wrought_iron|tool_material|optional|铁工具
>> 漕运航道；灌溉
## 大运河南北人工水道体系；土方与维持耗水未定量。

T0251
stone|material|core|闸墙/闸基
brick|material|core|闸室砌体
timber|material|core|闸门
leather|material|optional|止水皮条
wrought_iron|tool_material|optional|铁件/启闭机构
freshwater|condition|common|被调节的水位
>> 过船（克服水位差）
## 双闸门自动省水、船闸池运行；水位控制原理未建模。

T0252
stone|material|core|巨型石梁/桥墩
lime|auxiliary|optional|灰浆
wrought_iron|tool_material|optional|铁件
timber|tool_material|optional|施工脚手架
building_land|condition|common|桥位
>> 石梁桥
## 洛阳桥筏形基础/牡蛎固基；生物胶结未列单独资源（不确定是否宜建模）。

T0253
timber|tool_material|common|机架、枢轮
bronze|tool_material|core|铜壶/齿轮等
copper_metal|tool_material|common|铜制件
wrought_iron|tool_material|optional|铁件
bamboo|material|optional|刻箭
freshwater|material|core|驱动水流
>> 水运天文钟计时/报时
## 苏颂水运仪象台；兼天文观测；靠恒定水流驱动。

T0254
stone|material|core|飞扶壁与拱券石
lime|auxiliary|common|灰浆
timber|tool_material|optional|施工脚手架
building_land|condition|optional|教堂建造场地
>> 抵消拱顶侧推力
## 飞扶壁把侧推力传到外侧扶壁墩；具体结构力学未建模。

T0255
bronze|tool_material|core|钟体/齿轮
brass|tool_material|common|齿轮/摆杆
wrought_iron|tool_material|common|轴/机架
steel|tool_material|optional|轮轴
timber|material|optional|外壳
stone|material|optional|钟塔
>> 塔钟计时
## 重锤驱动，擒纵机构控制走时；重力作为动力未单列为资源。

T0256
glass|material|core|玻璃管
freshwater|material|optional|早期空气温度计液柱
ethanol|material|optional|酒精温度计液柱
mercury_metal|material|optional|水银温度计液柱
copper_metal|tool_material|optional|外壳/刻度件
>> 温度指示
## 伽利略气体温度计受气压影响；后改进为液体温度计。

T0257
pottery|material|core|陶瓷便盆/便池
brick|material|common|水箱/排水管
lead_metal|material|common|水管
bronze|tool_material|optional|水阀
brass|tool_material|optional|阀门/配件
wrought_iron|tool_material|optional|铁件
freshwater|condition|core|冲洗水
>> 冲水厕所；卫生排污
## 需要排水系统配合；淡水消耗未定量。

T0258
brass|tool_material|core|主尺/游标
steel|tool_material|common|钢制尺身
wrought_iron|tool_material|optional|铁件
bronze|tool_material|optional|铜卡尺
timber|tool_material|optional|早期尺身
>> 精密长度测量
## 游标把主尺小数分度放大；精度等级未列。

T0259
glass|material|core|玻璃气压管
mercury_metal|material|core|水银柱
leather|material|optional|皮封/囊
timber|tool_material|optional|支架
brass|tool_material|optional|刻度盘/接头
>> 大气压读数/天气参考
## 托里拆利水银气压计；玻璃密封与刻度精度未定。

T0260
brass|tool_material|core|摆锤/齿轮/表盘
timber|material|common|木壳/摆杆
wrought_iron|tool_material|common|机架/重锤
steel|tool_material|optional|轴/游丝
glass|tool_material|optional|玻璃罩
>> 精密计时（秒级日差）
## 摆的等时性；日误差量级仅是历史概述，本世界不做数值承诺。

T0261
bronze|tool_material|core|反射镜（铜锡合金）
copper_metal|material|optional|镜用铜
tin_metal|material|optional|镜用锡
glass|tool_material|common|目镜/透镜
brass|tool_material|common|镜筒
timber|tool_material|optional|支架
>> 天文观测（反射望远镜）
## 牛顿用凹面反射镜消除色差；镜面研磨工艺未列。

T0262
steel|material|core|游丝弹簧
brass|tool_material|common|摆轮/机芯件
bronze|tool_material|optional|机芯
gold_metal|material|optional|装饰/触点
>> 小型化钟表调速
## 游丝摆轮是钟表关键部件；弹性材料要求高，首版以钢近似。

T0263
wrought_iron|tool_material|core|泵壳/叶轮/轴
steel|tool_material|common|轴/叶轮
leather|material|common|密封皮碗
brass|tool_material|optional|阀门/配件
freshwater|material|core|泵送的水
>> 离心提水
## 帕潘离心泵；需旋转动力（未列；人力/畜力/蒸汽）。

T0264
wrought_iron|material|core|大铁链（承重索）
timber|material|common|桥面木板
steel|tool_material|optional|钢索替代件
stone|material|optional|桥台
>> 铁索桥
## 泸定桥式铁链承重、木板铺面；链节锻接质量关键。

T0265
glass|material|core|玻璃毛细管
mercury_metal|material|core|水银
brass|tool_material|optional|刻度/外壳
steel|tool_material|optional|外壳
>> 可比温度的读数
## 华伦海特水银温度计确立温标；具体温标换算不入数据。

T0266
brass|tool_material|core|六分仪架/刻度弧
glass|tool_material|common|镜片
bronze|tool_material|optional|架体
timber|tool_material|optional|握柄
steel|tool_material|optional|螺钉/轴
>> 测天体高度角（定位）
## 六分仪需地平与天体可见；夜间/阴天受限（未列条件）。

T0267
brass|tool_material|core|机芯夹板/齿轮
steel|tool_material|core|发条/轴/擒纵
glass|tool_material|optional|玻璃罩
bronze|tool_material|optional|轴承
gold_metal|tool_material|optional|宝石轴承/装饰
>> 经度测定所需精密时间
## 哈里森航海钟；以行走精准计经度（原理未建模）。

T0268
wrought_iron|material|core|镗床铸铁机身/镗杆
steel|material|core|镗刀
timber|tool_material|optional|底座/支架
coal|energy|common|早期驱动燃料
electricity|energy|optional|电机驱动
>> 高精度气缸内孔
## 威尔金森镗床为蒸汽机汽缸加工；精度数值未定。

T0269
pig_iron|material|core|铸铁拱构件
coal|energy|common|熔铁燃料
charcoal|energy|optional|早期木炭
limestone|auxiliary|optional|造渣/炉衬
clay|tool_material|optional|铸型材料
>> 铸铁桥
## 世界首座铸铁拱桥（常识），脆性大、跨径受限。

T0270
steel|material|core|钢球/内外圈
alloying_element_ores|material|optional|铬等轴承钢合金
pig_iron|tool_material|optional|轴承座
brass|tool_material|optional|保持架
lubricant|auxiliary|optional|润滑
>> 低摩擦滚动轴承
## 点接触/线接触减少摩擦；精度与钢种要求高（未定量）。

T0271
steel|material|core|液压缸/柱塞
wrought_iron|material|common|机架/泵体
leather|material|common|密封件
brass|tool_material|optional|阀/接头
freshwater|material|common|液压介质（水）
timber|tool_material|optional|机架
electricity|energy|optional|现代泵驱动力
>> 高压压榨/举升/锻造
## 布拉马液压机；水压密封与高压容器工艺未细。

T0272
steel|material|common|可互换钢制零件
wrought_iron|material|common|铁制零件
brass|material|optional|黄铜零件
timber|material|optional|木制零件
coal|energy|optional|加工动力
electricity|energy|optional|现代机床动力
>> 成批可互换零件；标准化装配
## 此节点是工艺/组织制度，主要为知识、量具与公差规范，材料只是示范载体。

T0273
steel|material|common|丝杠/刀具/轴
wrought_iron|tool_material|core|床身/机架
bronze|tool_material|optional|螺母/轴套
timber|tool_material|optional|早期床身
coal|energy|optional|驱动能源
electricity|energy|optional|电机驱动
>> 精密螺纹/圆柱面
## 莫兹利丝杠车床；它与标准螺纹（T0285）互为条件，首版不互设为资源。

T0274
timber|tool_material|core|机架/综框/织梭
paper|material|common|穿孔卡片
plant_fiber|material|core|经/纬纱原料
silk_cocoon|material|optional|丝织原料
wool_fleece|material|optional|毛织原料
wrought_iron|tool_material|optional|铁件
>> 复杂花纹织物
## 雅卡尔提花机；穿孔卡控制提升经线，属于早期可编程机构。

T0275
wrought_iron|tool_material|core|铣床机架/工作台
steel|material|common|铣刀/主轴
coal|energy|optional|早期驱动燃料
electricity|energy|core|现代电机驱动
timber|tool_material|optional|早期机架
leather|auxiliary|optional|皮带传动
>> 铣削平面/沟槽
## 惠特尼铣床；与车床（T0231/T0273）不同在于旋转多刃刀具。

T0276
timber|material|core|桁架木杆件/桥面
wrought_iron|tool_material|common|螺栓/连接铁件
steel|tool_material|optional|现代连接件/拉杆
stone|material|optional|桥台/桥墩
paint|material|optional|木构防护
>> 木桁架桥
## 三角桁架将荷载转为杆件轴力；跨径与设计未定。

T0277
limestone|material|core|石灰质原料
clay|material|core|黏土质原料
gypsum|auxiliary|core|缓凝剂（掺加二水石膏）
coal|energy|common|回转窑/立窑燃料
charcoal|energy|optional|早期替代燃料
freshwater|material|optional|湿法粉磨/冷却
>> 水泥熟料→水泥
## 煅烧温度约千余度、熟料矿物等属常识；首版不给具体配比。

T0278
wrought_iron|material|core|盾壳/千斤顶/机件
steel|material|optional|现代钢件
brick|material|core|隧道衬砌
lime|auxiliary|optional|砌筑灰浆
timber|tool_material|optional|早期盾构木件
coal|energy|optional|动力
>> 隧道掘进与衬砌
## 布鲁内尔盾构；地下水/沉降风险未建模。

T0279
steel|material|core|行星齿轮/半轴齿轮
pig_iron|tool_material|common|差速器壳
bronze|tool_material|optional|铜合金轴套
lubricant|auxiliary|optional|齿轮润滑
>> 左右轮差速
## 行星齿轮差速器；常见于汽车（T0192等），机理未建模。

T0280
sand|material|core|滤层砂
stone|material|common|砾石承托层
brick|material|common|滤池砖壁
freshwater|material|core|待过滤水
cement|tool_material|optional|滤池/抹面
>> 慢滤净水（较清出水）
## 砂床生物膜过滤；去除微生物机理未建模，不保证杀菌。

T0281
steel|material|core|锻件/锤头/砧座
wrought_iron|material|common|机架/轴
pig_iron|tool_material|common|锤头/机座
coal|energy|core|蒸汽动力燃料
freshwater|material|common|锅炉给水
brick|tool_material|optional|炉体/烟道
>> 锻造大型钢轴/锻件
## 内史密斯蒸汽锤；以蒸汽推动重锤做功。

T0282
wrought_iron|material|core|铲斗/机身
steel|material|core|铲刃/钢丝绳
pig_iron|tool_material|common|配重/铸铁件
coal|energy|core|蒸汽机燃料
freshwater|material|optional|锅炉用水
timber|tool_material|optional|枕木/垫材
>> 土方开挖（运河/铁路）
## 奥的斯蒸汽铲；需轨道或履带底盘（未分）。

T0283
steel|material|common|砂轮磨料/主轴(近似)
stone|material|optional|天然磨石
electricity|energy|core|砂轮驱动
coal|energy|optional|蒸汽驱动
lubricant|auxiliary|optional|磨削冷却/润滑
freshwater|material|optional|磨削冷却液
>> 精磨金属表面
## 真实砂轮常用棕刚玉/碳化硅等磨料，首版资源表缺专门磨料，以 stone/steel 近似，属已知缺项。

T0284
steel|material|core|钢铆钉/钢板
wrought_iron|material|common|铁铆钉/铁板
coal|energy|common|加热铆钉
charcoal|energy|optional|早期加热燃料
>> 钢板/型材永久连接
## 热铆冷却后收缩夹紧；每条缝需大量铆钉人力（未定）。

T0285
steel|material|common|统一螺纹紧固件
brass|tool_material|optional|量规/精密件
coal|energy|optional|加工能源
>> 可互换标准螺纹/紧固件
## 核心是标准、牙型、公差与量具体系（T0294/T0300等）；首版材料投入仅列代表性钢材，偏知识制度。

T0286
steel|material|core|精密螺杆/测微套筒
brass|tool_material|optional|测微盘
bronze|tool_material|optional|量具架
coal|energy|optional|加工能源
>> 精密外径/厚度测量
## 以螺纹导程放大位移、棘轮定力；读数精度未列。

T0287
brass|material|core|布尔登管/指针机芯
copper_metal|material|common|铜管
steel|material|common|接头/表壳
glass|tool_material|optional|表罩
mercury_metal|material|optional|早期液柱压力表
>> 压力读数
## 布尔登管受压变形驱动指针；用于锅炉/管道监测。

T0288
brick|material|core|气室工作间/沉井井筒
stone|material|common|基础
concrete|material|common|重力沉箱/井壁
timber|tool_material|optional|沉箱施工木件
wrought_iron|material|common|压气机/管线
coal|energy|common|压缩空气动力源
electricity|energy|optional|电机驱动空压机
>> 水下/地下基础干作业
## 压气沉箱；工人需压缩空气（减压病风险未建模）。

T0289
wrought_iron|material|core|导轨/电梯轿厢/安全钳
steel|material|core|钢索/导轨/悬挂绳
brass|tool_material|optional|操纵件
timber|tool_material|optional|轿厢木饰
electricity|energy|core|现代电梯动力
coal|energy|optional|早期蒸汽驱动
>> 载人垂直运输
## 奥的斯安全制动器；安全电梯使高层建筑可行。

T0290
pig_iron|material|core|铸铁散热片/锅炉
wrought_iron|material|common|锅炉/管道
steel|material|common|管道/现代散热器
copper_metal|material|optional|铜管
coal|energy|core|燃料（炉火）
charcoal|energy|optional|木炭替代
freshwater|material|core|供暖热水/蒸汽
>> 室内供暖
## 以热水或蒸汽供热；北方寒冷地区需求更高（环境条件未建模）。

T0291
brick|material|core|截流排污干管
cement|material|common|混凝土管/砌体
concrete|material|common|现代混凝土干管
stone|material|optional|石砌
lime|auxiliary|optional|砌缝
freshwater|condition|common|雨污径流
>> 城市污水外排
## 巴扎尔杰特截流式下水道；污染物输运/处理未建模。

T0292
cement|material|core|水泥
steel|material|core|钢筋
sand|material|common|细骨料
stone|material|common|粗骨料
freshwater|material|common|拌合水
>> 钢筋混凝土（建筑/桥梁主材）
## 混凝土抗压、钢筋抗拉；配筋率与强度等级未定。

T0293
freshwater|condition|core|运河水体
arable_land|condition|core|开凿占用土地
stone|material|common|护岸石
brick|material|optional|护岸/建筑
cement|material|common|混凝土护岸
steel|material|common|挖泥/工程设备钢材
coal|energy|common|早期蒸汽机械动力
>> 无船闸海运河运
## 苏伊士运河；海上航程缩短。土壤与地质条件未建模。

T0294
steel|material|core|通止规/钢量规
brass|tool_material|optional|精密量规
bronze|tool_material|optional|耐磨块
coal|energy|optional|加工能耗
>> 极限尺寸检验（通/止）
## 极限量规是标准化大批量生产配套工具。

T0295
steel|material|core|套筒/销轴/链板
wrought_iron|material|optional|早期铁链条
brass|tool_material|optional|耐磨衬套
lubricant|auxiliary|optional|链条润滑
>> 机械动力传递
## 雷诺德滚子链；用于自行车、机械传动（自行车未列）。

T0296
steel|material|core|主缆钢丝/吊索/桥面钢
stone|material|common|桥塔/锚碇
concrete|material|common|锚碇/桥塔
wrought_iron|tool_material|optional|辅助件
timber|tool_material|optional|施工脚手架
>> 大跨悬索桥
## 布鲁克林大桥；钢丝主缆悬吊桥面。抗风/疲劳未建模。

T0297
steel|material|core|钢梁/钢柱框架
brick|material|common|围护墙体
stone|material|optional|饰面/基础
concrete|material|common|楼板/基础
timber|tool_material|optional|施工木件
building_land|condition|core|城市中心地块
>> 高层建筑框架
## 芝加哥家庭保险大楼开创钢框架摩天楼；层数/高度未定。

T0298
timber|tool_material|core|织机机架
wrought_iron|material|common|铁制件/换梭机构
steel|material|common|现代钢件
brass|tool_material|optional|配件
plant_fiber|material|core|纱线原料
paper|material|optional|纸带/花纹信息载体
coal|energy|optional|动力
>> 自动换梭织布
## 诺斯罗普自动织机；早期自动换梭仍需人工看管。

T0299
steel|material|core|梯级/导轨/桁架
vulcanized_rubber|material|common|扶手带
brass|tool_material|optional|扶手导轨
electricity|energy|core|驱动电能
timber|tool_material|optional|早期扶梯木件
>> 楼宇人流输送
## 奥的斯自动扶梯；与安全电梯（T0289）不同为连续输送。

T0300
steel|material|core|精密钢量块
alloying_element_ores|material|optional|高铬/钨合金钢
brass|tool_material|optional|校准附件
coal|energy|optional|加工能源
>> 长度基准/量具校准
## 约翰松量块；关键在精密研磨与尺寸溯源，具体等级未列。

T0301
steel|material|core|机壳/盘管
copper_metal|material|common|换热盘管
brass|tool_material|optional|阀门
refrigerant|material|core|制冷剂（氨/氟利昂类）
electricity|energy|core|压缩机驱动
freshwater|material|common|冷却水/冷凝介质
>> 车间温湿度调节
## 开利空调；首版不区分吸收式/压缩式，制冷剂环境影响未建模。

T0302
steel|material|common|输送线/工装
vulcanized_rubber|material|optional|传送带
electricity|energy|common|输送线/电机驱动
timber|material|optional|包装材料
lubricant|auxiliary|optional|机械润滑
>> 流水线批量装配（汽车等）
## 福特移动装配线；是生产组织技术，资源投入多为间接支撑，非原料配方。

T0303
freshwater|condition|core|人工湖/船闸水道
arable_land|condition|core|地峡开凿占用土地
concrete|material|common|船闸/混凝土结构
steel|material|common|机械设备/闸门
cement|material|common|混凝土材料
coal|energy|common|早期工程蒸汽动力
>> 船闸运河通航
## 巴拿马运河1914通航（常识）；地形与规模未建模。

T0304
steel|material|core|铲刀/履带/推土机具
pig_iron|tool_material|common|机体/配重
diesel|energy|core|柴油燃料
vulcanized_rubber|material|optional|轮胎型/密封
lubricant|auxiliary|optional|液压/机械润滑
>> 土方平整/筑路
## 推土机由拖拉机发展而来；具体机型未分。

T0305
cement|material|core|水泥
steel|material|core|预应力钢索/钢筋
sand|material|common|细骨料
stone|material|common|粗骨料
freshwater|material|common|拌合与养护
alloying_element_ores|material|optional|高强钢丝合金
>> 预应力混凝土
## 张拉钢筋预先受压提高抗裂；张拉设备/锚具未单列。

T0306
steel|material|core|镜筒/真空腔体
copper_metal|material|common|电磁透镜线圈
glass|material|common|观察窗/镜片
alloying_element_ores|material|common|钨等灯丝/极靴材料
electricity|energy|core|电子枪/电磁透镜电源
plastic|tool_material|optional|绝缘/外壳
refined_silicon|material|optional|电子探测器
>> 超微结构成像
## 以电子束代光；需真空与高压（未建模）。钨未单列，用合金元素矿近似。

T0307
cement|material|core|坝体混凝土胶材
concrete|material|core|大体积坝体混凝土
steel|material|common|钢筋/闸门/机组
sand|material|common|细骨料
stone|material|common|粗骨料
freshwater|condition|core|被拦蓄的水
>> 混凝土拱坝挡水/泄洪
## 胡佛大坝为代表；混凝土水化与坝基条件未建模。

T0308
steel|material|core|床身/导轨/刀具
refined_silicon|material|core|控制器芯片/半导体
copper_metal|material|common|导线/电机
aluminum_metal|material|optional|结构件
plastic|tool_material|common|外壳/电缆绝缘
electricity|energy|core|控制系统/电机用电
brass|tool_material|optional|精密零件
>> 数字控制精密加工
## 数控机床依赖数控系统、伺服电机与刀具；资源以代表性电子/金属投入近似。

T0309
clay|material|core|耐火泥/窑体
brick|material|common|窑砖
charcoal|energy|common|烧窑燃料
fuelwood|energy|common|早期窑燃料
coal|energy|optional|煤窑燃料
stone|tool_material|optional|窑基
>> 控制烧成陶器/玻璃
## 控制火候是核心；具体窑温/曲线未定。

T0310
clay|material|core|制砖黏土
freshwater|material|common|和泥
sand|auxiliary|optional|掺砂
crop_residue|auxiliary|optional|土坯掺草筋
solar_energy|condition|optional|日晒干燥
fuelwood|energy|optional|烧砖燃料
>> 土砖/砌墙砖
## 本节点为砖的一般节点，可为土坯或烧结砖；是否烧结取决于燃料与窑炉路径。

T0311
limestone|material|core|煅烧用的石灰石（碳酸钙）
fuelwood|energy|common|早期石灰窑燃料
charcoal|energy|common|石灰窑燃料
coal|energy|optional|煤窑燃料
freshwater|material|optional|消解为熟石灰
clay|tool_material|optional|石灰窑
>> 生石灰；熟石灰（消解后）
## 煅烧生成生石灰，遇水放热消解；温度与纯度未定。

T0312
stone|tool_material|core|燧石/黑曜石钻具
bronze|tool_material|optional|青铜钻具
steel|tool_material|optional|钢制环钻
bone_antler|tool_material|optional|骨制钻具
medicinal_plants|auxiliary|optional|经验止血/镇痛草药
plant_fiber|auxiliary|optional|包扎纤维
>> 颅骨开孔（缓解颅内压/清除骨片）
## 最早的神经外科操作之一；需解剖知识，高风险。首版不描述适应证，绝非医疗建议。

T0313
lacquer_sap|material|core|漆树割取的天然漆液
timber|tool_material|optional|割漆刀/搅拌木件
pottery|tool_material|optional|盛漆容器
hides_furs|material|optional|过滤用皮/布
>> 器物漆面（防腐、装饰）
## 生漆主要含漆酚，接触可致敏；从漆树割取，树本身按林木/材料源看待（无专门漆树林分）。

T0314
plant_ash|material|core|草木灰（钾钙助熔）
clay|material|common|釉料黏土/陶坯
sand|material|common|石英质砂
limestone|auxiliary|optional|钙质助熔/稳定
mineral_pigments|auxiliary|optional|铁/铜/钴等着色
kaolin|material|optional|高岭土釉料
charcoal|energy|common|烧釉燃料
fuelwood|energy|optional|木柴窑燃料
>> 陶器表面玻璃质釉层
## 釉料配方依陶系差异很大；铅釉另有 health 风险但未列专门铅釉资源。烧成温度未定。

T0315
timber|tool_material|core|陶轮木盘/轴/架
clay|material|core|拉坯成形黏土
stone|material|optional|重石飞轮
bronze|tool_material|optional|轴套/轴承
animal_fats|auxiliary|optional|轴润滑
>> 规整的轮制陶器
## 陶轮靠人力/惯性旋转；转速与陶器尺寸未定量。

T0316
sand|material|core|石英砂（二氧化硅）
soda_ash|auxiliary|core|助熔剂（钠钙玻璃）
limestone|auxiliary|common|钙质稳定剂
charcoal|energy|common|玻璃窑燃料
fuelwood|energy|optional|木柴燃料
coal|energy|optional|煤窑燃料
clay|tool_material|optional|坩埚/窑衬
plant_ash|auxiliary|optional|早期植物灰助熔
>> 玻璃
## 钠钙玻璃大体为砂-碱-石灰；温度约千余度、具体配比未定。玻璃是中间材料，见 T0326 吹制。

T0317
medicinal_plants|material|core|根/茎/叶/果实等药用植物
freshwater|material|common|煎煮/浸出用水
charcoal|energy|common|煎药/加热
fuelwood|energy|optional|柴火加热
pottery|tool_material|common|药罐/容器
ethanol|auxiliary|optional|浸提酊剂
sugar|material|optional|蜂蜜/糖调和（炼蜜）
>> 草药制剂
## 多为经验知识，具体药物/配方未分；疗效与毒性未建模，不给剂量。

T0318
animal_fats|material|core|动物油脂（制皂主料）
plant_ash|material|core|草木灰碱液（早期碱源）
caustic_soda|auxiliary|optional|工业烧碱（替代草木灰碱）
freshwater|material|common|溶碱/皂化/盐析洗涤
charcoal|energy|common|熬皂加热
salt|auxiliary|optional|盐析/皂化高盐
>> 肥皂；甘油（副产）
## 油脂与碱皂化生成甘油与皂；首版同列植物灰碱与工业烧碱两条路线（后者可选）。配方/碱度未定。

T0319
sulfur|material|core|天然硫黄/火山喷气凝华硫
fuelwood|energy|common|熔融/升华提纯燃料
charcoal|energy|optional|燃料替代
clay|tool_material|optional|提纯容器
freshwater|material|optional|冷却/洗涤
>> 较纯硫黄（制火药/硫酸/熏蒸）
## 资源 sulfur 表示硫矿/粗硫，本节点是提纯/处理工艺；也可以黄铁矿焙烧为来源（未单列）。

T0320
natural_rubber_latex|material|core|橡胶树乳汁（天然胶乳）
fuelwood|energy|common|烟熏/晾干能源
freshwater|material|common|清洗凝固胶
acetic_acid|auxiliary|optional|乙酸凝固剂（醋）
lime|auxiliary|optional|凝固助剂
timber|tool_material|optional|集乳容器/熏房木件
>> 生橡胶（烟片/胶块）
## 从橡胶树割取胶乳凝固；橡胶树未单设资源。本品为未经硫化的生胶（硫化见 T0349）。

T0321
bronze|material|common|青铜刀片
steel|material|core|钢制手术刀片/刀柄
stone|tool_material|optional|黑曜石/燧石刀片
bone_antler|tool_material|optional|骨制刀柄
>> 外科切开刀具
## 早期用石/青铜，近代用钢；需锋利、可消毒，具体材料按时代选择。

T0322
steel|material|core|手术刀/钳/剪等器械
bronze|tool_material|optional|早期青铜器械
plant_fiber|material|common|缝合线（麻/棉）
medicinal_plants|auxiliary|optional|草药/止血剂
freshwater|material|optional|清洗/煮沸消毒
ethanol|auxiliary|optional|消毒（近代）
>> 切开、止血、缝合、清创
## 此节点主要是外科技艺与解剖知识；器械与敷料为物质条件，麻醉另见 T0352。

T0323
nitre|material|core|天然硝酸盐矿/硝土
manure|auxiliary|optional|堆肥制硝的氮源
charcoal|energy|common|浸提液蒸浓燃料
freshwater|material|common|溶浸与结晶
plant_ash|auxiliary|optional|草木灰提供钾盐副产
>> 硝石（硝酸钾/钠）
## 天然硝石来自干旱区蒸发盐或富氮表土；提纯需浸取重结晶。资源表有 nitre，但尚无专门硝田设施。

T0324
freshwater|material|optional|解剖前清洗
ethanol|auxiliary|optional|标本固定/防腐
medicinal_plants|auxiliary|optional|防腐香料/药物
>> 人体结构与解剖知识
## 核心是尸体解剖观察与医学知识，不把尸体列作可交易资源；本行几乎无直接物质原料，防腐材料为可选条件。

T0325
medicinal_plants|material|core|艾绒等灸用药材
steel|tool_material|common|钢制针具
bronze|tool_material|optional|青铜针
silver_metal|material|optional|银针
gold_metal|material|optional|金针
>> 针刺/艾灸疗法
## 以经络穴位知识为核心；针具可反复使用，艾绒为可消耗草药。

T0326
glass|material|core|熔融玻璃料
sand|material|common|石英砂
soda_ash|auxiliary|common|钠质助熔剂
limestone|auxiliary|common|钙质稳定剂
charcoal|energy|common|玻璃熔窑燃料
fuelwood|energy|optional|木柴窑燃料
coal|energy|optional|煤窑燃料
wrought_iron|tool_material|common|空心吹管/挑料杆
>> 中空玻璃器皿
## 先有玻璃（T0316），再靠吹管成形；具体温度曲线和玻璃配方未定。

T0327
kaolin|material|core|高岭土瓷胎原料
clay|material|common|其他制瓷黏土
plant_ash|auxiliary|optional|草木灰釉/助熔
stone|material|optional|石英/长石质原料（目录缺专门项）
charcoal|energy|common|烧瓷燃料
fuelwood|energy|optional|早期柴窑燃料
coal|energy|optional|煤窑燃料
freshwater|material|common|淘洗练泥
>> 瓷器
## 高岭土、高温釉烧是核心；长石/石英未单列，用 stone/plant_ash 近似。烧成温度约千度级别，首版不给数值。

T0328
charcoal|energy|common|蒸馏加热燃料
coal|energy|optional|煤加热
freshwater|material|common|冷凝冷却水
copper_metal|tool_material|common|蒸馏器/冷凝管
glass|tool_material|optional|玻璃蒸馏器
petroleum|material|optional|石油分馏原料示例
ethanol|material|optional|酒精蒸馏原料示例
>> 提纯/分离的馏分（依原料而定）
## 泛化工艺节点：油、酒、药品原料各异，均需加热-冷凝；具体设备与馏分未绑定。首版不给收率。

T0329
nitre|material|core|硝石（硝酸钾）
sulfur|material|core|硫黄
charcoal|material|core|木炭粉
freshwater|material|optional|润湿/拌合安全用水
bronze|tool_material|optional|碾磨/筛具
>> 黑火药
## 经典配比约为硝石75%、硫黄10%、木炭15%（常识性约数，非本世界定标）；易燃易爆风险未建模。

T0330
plant_fiber|auxiliary|optional|棉花/纤维沾接种物
freshwater|material|optional|清洁用水
ethanol|auxiliary|optional|消毒
>> 天花获得性免疫（人痘）
## 需要取轻型天花患者的痘痂/痘液作为接种物，病原体未列入资源目录；主要是医学知识与人体免疫现象，无常规原料。首版记 uncertainties。

T0331
oilseed|material|core|亚麻籽等干性油原料（榨油前）
mineral_pigments|material|core|着色颜料（赭石/铅白等）
dye_materials_natural|material|optional|天然染料调色
animal_fats|material|optional|其他乾性/半干性油
lacquer_sap|material|optional|漆/天然树脂改性
timber|tool_material|optional|调漆工具
>> 油漆涂层（干性油+颜料）
## 亚麻仁油由 oilseed 榨取，油料与成漆之间有工序；首版调用 oilseed 近似。铅白等含毒颜料未区分。

T0332
glass|material|core|矫正透镜玻璃
stone|material|optional|磨镜/抛光磨料
brass|tool_material|optional|镜框/镜腿
steel|tool_material|optional|现代镜架
leather|material|optional|皮套/绑带
>> 矫正视力的眼镜
## 透镜研磨与验光知识关键；首版缺专门光学玻璃/研磨料分类，粗粒度归属 glass/stone。

T0333
sulfur|material|core|硫黄（燃烧制SO₂）
freshwater|material|core|吸收成酸/稀酸
oxygen_gas|auxiliary|common|氧化用氧（可用空气）
nitre|auxiliary|optional|铅室法氮氧化物循环原料
lead_metal|tool_material|common|铅室/铅管
glass|tool_material|optional|实验容器
coal|energy|optional|加热/动力
>> 硫酸（铅室法/接触法）
## 接触法需钒/铂催化剂，未列资源；具体浓度/流程未定。硫酸是强腐蚀品。

T0334
freshwater|material|optional|清洁用水
lime|auxiliary|optional|消毒/粉刷
>> 隔离观察与检疫制度
## 核心是制度、人员与知识；隔离不必然消耗特定材料，故不把消耗品硬写成核心投入。可选清洁消毒材料示例。

T0335
ethanol|material|core|乙醇原料
sulfuric_acid|auxiliary|core|脱水剂/催化剂
charcoal|energy|common|加热蒸馏能源
glass|tool_material|optional|冷凝器/接收器
copper_metal|tool_material|optional|蒸馏器
freshwater|auxiliary|optional|冷却水
>> 乙醚
## 乙醇在硫酸作用下脱水制乙醚；高度易燃、易挥发。用量与纯度未定。

T0336
steel|material|core|产科钳叶/手柄
bronze|tool_material|optional|早期青铜产钳
brass|tool_material|optional|配件
leather|tool_material|optional|握柄包覆
>> 助产钳取胎头
## 需产科知识与无菌条件；首版不描述临床适应证。

T0337
nitre|material|core|硝石（硝酸盐）
sulfuric_acid|material|core|与硝酸盐复分解制硝酸
glass|tool_material|common|曲颈瓶/冷凝器（耐蚀）
charcoal|energy|common|加热/蒸馏燃料
freshwater|material|optional|冷却/吸收
>> 硝酸
## 硝酸强氧化、强腐蚀；尾气/安全未建模。浓度未定。

T0338
glass|material|core|体温计玻璃管
mercury_metal|material|core|水银（或乙醇替代）
ethanol|material|optional|酒精温度计液柱
steel|tool_material|optional|保护套
>> 体温读数
## 与通用温度计 T0256/T0265 的区别是量程与刻度面向体温；水银有毒（未建模）。

T0339
animal_fats|material|core|油脂皂化/水解原料
oilseed|material|optional|植物油脂原料
caustic_soda|auxiliary|common|皂化用碱
lime|auxiliary|optional|皂化/精炼用灰乳
freshwater|material|common|水解/洗涤
sulfuric_acid|auxiliary|optional|酸化回收甘油
>> 甘油
## 油脂皂化得肥皂与甘油；此处产出甘油，肥皂见 T0318。具体收率未定。

T0340
coal|material|core|烟煤/焦煤干馏原料
brick|tool_material|common|焦炉/干馏炉炉体
charcoal|energy|optional|早期加热燃料
>> 煤焦油（副产煤气、焦炭）
## 与 T0154 焦炭互为联产；煤焦油是化工芳烃重要来源。产率未定。

T0341
rock_salt|material|core|岩盐/粗盐（氯化钠）
limestone|material|core|石灰石（路布兰法/石灰）
coal|energy|core|加热与还原燃料
coke|energy|optional|氨碱法用焦炭
sulfuric_acid|auxiliary|optional|路布兰法原料
ammonia_synth|auxiliary|optional|氨碱法氨源
brine|material|optional|盐水原料
>> 纯碱（碳酸钠）
## 两条历史工艺路线不同，路布兰法耗煤/酸、副产污染；首版同时列可选投入而不指定唯一路线。

T0342
wild_germplasm|material|uncertain|病原株/生物种质来源（目录无专门项，近似）
ethanol|auxiliary|optional|灭活/制剂保存
glycerol|material|optional|稳定剂
glass|tool_material|common|疫苗瓶
freshwater|material|optional|清洗/配制
>> 疫苗制剂（获得性免疫）
## 关键原料是特定减毒/灭活病原体及其培养细胞，资源目录尚无微生物/培养基专门项，用 wild_germplasm 近似且标 uncertain。重要缺项。

T0343
salt|material|core|氯化钠（制氯/次氯酸盐）
lime|material|core|消石灰
electricity|energy|common|电解盐水制氯
freshwater|material|optional|配液
sulfuric_acid|auxiliary|optional|干燥/配套工艺
>> 漂白粉（含氯消毒剂）
## 氯气与消石灰反应制漂白粉；也可用次氯酸钠替代。具体有效氯含量未定。

T0344
medicinal_plants|material|core|罂粟未成熟蒴果乳汁（阿片），以药用植物通项近似
ethanol|auxiliary|common|浸提/沉淀溶剂
lime|auxiliary|optional|阿片浸液处理
sulfuric_acid|auxiliary|optional|沉淀/提纯
charcoal|energy|optional|加热/干燥
>> 吗啡
## 罂粟及阿片未单列资源，medicinal_plants 只是粗粒度代理，来源/地域与提取细节未定。吗啡有成瘾性（未建模）。

T0345
freshwater|material|core|原水/清水
sand|material|common|砂滤层
stone|material|optional|承托砾石
bleaching_powder|auxiliary|optional|氯消毒
salt|auxiliary|optional|制次氯酸盐
cement|material|common|混凝土管/井
wrought_iron|tool_material|common|铸铁水管/泵件
steel|material|optional|钢管
electricity|energy|common|泵送/净水用电
>> 合格自来水（管网供水）
## 需要净化、消毒、管网、压力；水质标准与能耗未定量。氯消毒副产物未建模。

T0346
brass|material|core|胸件/耳管
steel|material|optional|胸件
vulcanized_rubber|material|common|软管
timber|tool_material|optional|早期木质听诊筒
cloth|auxiliary|optional|耳塞/擦拭布
>> 听诊心音与呼吸音
## 软管与胸件组成，声音经空气传导；单用简单耳管也是历史路径。

T0347
medicinal_plants|material|core|金鸡纳树皮，以药用植物通项近似
ethanol|auxiliary|common|浸提/结晶溶剂
lime|auxiliary|optional|沉淀调控
sulfuric_acid|auxiliary|optional|成盐/提纯
charcoal|energy|optional|加热/干燥
>> 奎宁（抗疟）
## 金鸡纳树原本未单列，药用植物通项仅为代理；来源地域与树皮产量未建模。产量/剂型未定。

T0348
salt|material|core|氯化钠（配盐水/生理盐水）
freshwater|material|core|无菌/洁净输液用水
glass|tool_material|common|输液瓶/输液管早期
plastic|tool_material|optional|输液袋/管
vulcanized_rubber|material|optional|输液软管
steel|tool_material|optional|针头
>> 静脉补液（纠正脱水）
## 需无菌操作与等渗液配制；葡萄糖等具体药液未列。热原/感染风险未建模。

T0349
natural_rubber_latex|material|core|天然橡胶胶乳/生胶
sulfur|material|core|硫化交联剂
charcoal|energy|common|加热硫化燃料
coal|energy|optional|加热
zinc_metal|auxiliary|optional|硫化活化剂（氧化锌）
clay|auxiliary|optional|填充剂
>> 硫化橡胶（提高弹性/耐热）
## 硫与橡胶交联；硫化温度、时间、硫量均未定。与 T0320 生胶区分。

T0350
phosphate_rock|material|core|磷矿石（磷灰石/磷块岩）
sulfuric_acid|material|core|分解磷矿制过磷酸钙
freshwater|material|optional|反应/造粒
steel|tool_material|optional|破碎/反应设备
coal|energy|optional|干燥能源
>> 磷肥（过磷酸钙等）
## 硫酸用量与品位未定；镉等杂质和磷矿不可再生未建模。

T0351
natural_rubber_latex|material|core|乳胶薄膜原料
vulcanized_rubber|material|optional|硫化胶膜/合成胶替代
sulfur|auxiliary|optional|硫化
glass|tool_material|optional|浸模成形芯模
timber|tool_material|optional|早期模具
lubricant|auxiliary|optional|脱模/润滑
>> 避孕套（乳胶/橡胶薄膜）
## 需浸模、硫化、脱模；可结合 T0349。现代也可用聚氨酯/硅胶（资源未列）。

T0352
ether|material|core|麻醉用乙醚
oxygen_gas|auxiliary|optional|给氧/复苏支持
glass|tool_material|optional|麻醉滴瓶/面罩
steel|tool_material|optional|器械
vulcanized_rubber|material|optional|面罩/软管
plant_fiber|material|optional|纱布敷料
>> 吸入麻醉（可逆镇痛）
## 以乙醚等抑制痛觉；剂量、危险与监测未建模。强调可逆而非“治愈”。

T0353
bleaching_powder|material|core|含氯石灰消毒液原料
freshwater|material|core|配制清洗用水
soap|material|optional|皂液清洁
ethanol|auxiliary|optional|酒精擦手
lime|auxiliary|optional|氯石灰配制
>> 洗手消毒（降低医院感染）
## 塞梅尔魏斯用含氯石灰水洗手的历史事例；具体浓度/接触时间未定，不构成现代医疗建议。

T0354
glycerol|material|core|丙三醇（甘油）
nitric_acid|material|core|硝化剂
sulfuric_acid|auxiliary|core|混酸脱水/催化
soda_ash|auxiliary|optional|中和洗余酸
freshwater|material|common|水洗/冷却
>> 硝化甘油
## 高能机械敏感炸药，实际需深冷/钝化等安全流程；首版不述工艺细节。安全风险最大，未建模。

T0355
salt|material|core|氯化钠（盐水/卤水电解）
freshwater|material|common|化盐/碱液配制
electricity|energy|common|电解盐水
lime|auxiliary|optional|纯碱苛化
soda_ash|material|optional|苛化制烧碱原料
>> 烧碱（氢氧化钠）
## 氯碱法联产氯气/氢气；石灰苛化是早期路线。强腐蚀性未建模。

T0356
glass|material|core|针筒主体（玻璃）
steel|material|core|金属针头
vulcanized_rubber|material|optional|活塞密封
brass|tool_material|optional|接头
plastic|tool_material|optional|现代一次性塑料针筒
>> 注射/抽液
## 需无菌、通畅与刻度；重复使用与交叉感染未建模。

T0357
glass|tool_material|core|注射器/药瓶
steel|tool_material|common|针头
ethanol|auxiliary|optional|皮肤消毒
vulcanized_rubber|tool_material|optional|胶塞
>> 皮下给药
## 核心是特定药液（如胰岛素、疫苗），药品依赖具体技术节点，未把药品列为通用资源；此处只列器具/消毒。无 salts 等错键。

T0358
coal_tar|material|core|煤焦油芳烃（苯胺/萘等中间体）
sulfuric_acid|auxiliary|common|磺化/成盐
nitric_acid|auxiliary|common|硝化
soda_ash|auxiliary|optional|中和
freshwater|material|common|溶解/水洗
electricity|energy|optional|泵/搅拌/加热
coal|energy|common|加热/动力
steel|tool_material|optional|反应釜
copper_metal|tool_material|optional|反应器/催化剂
>> 合成染料（苯胺紫等）
## 首版不细分每种染料的中间体/工艺；具体原料依染料品种变，煤焦油是共同上游示例。

T0359
petroleum|material|core|原油
steel|tool_material|common|分馏塔/管线/储罐
brick|tool_material|optional|炉/加热炉
coal|energy|common|加热/蒸汽动力
electricity|energy|common|泵/换热/精制
freshwater|auxiliary|common|冷却/锅炉给水
sulfuric_acid|auxiliary|optional|精制
caustic_soda|auxiliary|optional|碱洗
>> 汽油、煤油、柴油、润滑油等分馏产品
## 按沸点分馏，重油可再裂化（T0393）；各馏分产率依原油性质，首版不给收率。污染风险未建模。

T0360
milk_raw|material|core|待消毒的乳汁（代表对象）
pottery|tool_material|optional|早期容器
glass|tool_material|optional|玻璃瓶/管
steel|tool_material|optional|不锈钢换热器
charcoal|energy|common|加热燃料
coal|energy|optional|加热
electricity|energy|optional|连续式巴氏装置
>> 耐热/灭菌后液体（牛奶、酒等）
## 巴氏消毒为受控加热+迅速冷却；具体温度-时间曲线未给。首版以乳为例，酒类同样适用。

T0361
coal_tar|material|core|甲苯等芳烃（煤焦油/石油来源）
nitric_acid|material|core|硝化剂
sulfuric_acid|auxiliary|core|混酸催化剂
soda_ash|auxiliary|optional|中和
freshwater|material|common|水洗/冷却
>> TNT（梯恩梯）
## 甲苯未单列，coal_tar 为粗上游代理（分馏后使用）。爆炸与毒性风险未建模；不提供工艺参数。

T0362
coal_tar|material|core|煤焦油分馏之苯酚（石炭酸）
freshwater|material|common|配制消毒液
soap|material|optional|清洁
lime|auxiliary|optional|器具消毒
ethanol|auxiliary|optional|替代消毒剂
steel|tool_material|optional|消毒器械容器
>> 手术/创口及器械消毒
## 苯酚对组织有腐蚀，浓度未定；首版仅作历史消毒法。煤焦油为上游原料。

T0363
plant_fiber|material|core|纤维素（棉/木浆）
nitric_acid|material|core|硝化制硝化纤维素
sulfuric_acid|auxiliary|core|混酸脱水
timber|material|uncertain|樟脑来源林木（近似；目录缺樟脑专门项）
ethanol|auxiliary|optional|溶剂/稳定
freshwater|material|common|洗涤/沉析
>> 赛璐珞（初级塑料）
## 樟脑是增塑剂，需从樟树提取，首版无专门资源；用 timber 近似但仍不确定。高度易燃。

T0364
steel|material|core|钳体/齿/锁扣
brass|tool_material|optional|配件
alloying_element_ores|material|optional|不锈钢合金元素
>> 夹闭血管止血
## 带锁扣的金属钳可留置于创口内；需灭菌与手术知识。

T0365
steel|tool_material|core|手术刀/镊/吸引器等
plant_fiber|material|common|缝合线/敷料
ethanol|auxiliary|optional|消毒
soap|material|optional|术者清洁
electricity|energy|common|照明/吸引泵/监护
>> 剖宫产（切开腹壁子宫取胎）
## 需要产科知识、麻醉、无菌与器械；以剖宫产相关直接耗材为主，血液制品未列。首版无“成功概率”。

T0366
steel|material|core|高压灭菌锅体
freshwater|material|core|产生饱和蒸汽的水
electricity|energy|common|加热/控制
coal|energy|optional|蒸汽加热
fuelwood|energy|optional|早期加热
vulcanized_rubber|auxiliary|optional|密封圈
>> 灭菌器械/敷料/培养物
## 耐高压饱和蒸汽是关键；压力/温度/时间未定。只说明历史灭菌法，非操作指引。

T0367
medicinal_plants|material|core|古柯叶等局部麻醉植物原料（通项近似）
ethanol|auxiliary|common|提取/溶剂
freshwater|material|optional|配制
steel|tool_material|optional|注射器针头
glass|tool_material|optional|注射器/药瓶
>> 局部痛觉阻断
## 可卡因等局麻药的关键植物/合成中间体未单列；用 medicinal_plants 近似。必属剧药/管制，未建模。

T0368
wild_germplasm|material|uncertain|狂犬病病毒株/生物种质（目录无专门项）
glass|tool_material|common|疫苗瓶
glycerol|auxiliary|optional|灭活/稳定
ethanol|auxiliary|optional|灭活
freshwater|material|optional|配制/清洗
>> 狂犬病疫苗（暴露后）
## 需病原体培养（历史上用感染动物神经组织）；目录缺生物培养物，标 uncertain。冷链与疫苗效价未建模。

T0369
steel|material|core|回转窑钢筒/轮带
brick|tool_material|common|窑内耐火衬砖
limestone|material|common|石灰质生料
clay|material|common|黏土质生料
coal|energy|core|窑燃料
electricity|energy|optional|电机驱动/粉磨
gypsum|auxiliary|optional|熟料磨水泥时缓凝
>> 熟料/水泥
## 倾斜筒体边转边煅烧；首版只记共性投入，产能/煤耗未定。

T0370
livestock|material|core|免疫动物（马等，用于产抗血清）
wild_germplasm|material|uncertain|白喉病原/毒素（目录缺专门项）
salt|auxiliary|common|生理盐水/缓冲
glass|tool_material|common|疫苗瓶/分离容器
ethanol|auxiliary|optional|防腐/分离
electricity|energy|optional|冷藏/离心
freshwater|material|optional|配制
>> 白喉抗毒素（抗血清）
## 以动物免疫产生抗体；动物福利/类毒素制备未建模。抗毒素与疫苗不同，属被动免疫。

T0371
steel|material|core|机架/外壳/球管结构件
copper_metal|material|core|高压变压器/线圈
glass|tool_material|core|X射线管真空玻璃壳
lead_metal|material|common|防护屏蔽
refined_silicon|material|optional|现代控制电子器件
aluminum_metal|tool_material|optional|外壳/滤线
alloying_element_ores|material|optional|钨阳极/靶材（未单列）
electricity|energy|core|高压/灯丝电源
>> X射线透视/摄影用射线
## 实际X射线管需钨靶（未列），首版以合金元素矿近似；电离辐射安全未建模。

T0372
silver_metal|material|core|感光卤化银
electricity|energy|core|X光机曝光/暗室照明
plant_fiber|material|optional|纤维素片基
glass|tool_material|optional|玻璃干板
freshwater|material|common|显影/定影后水洗
acetic_acid|auxiliary|optional|定影液（硫代硫酸盐+乙酸）
>> X光胶片影像
## 与T0371区别：本节点是感光记录/胶片。X光机为设备未作资源；胶片是核心耗材。废显影液污染未建模。

T0373
vulcanized_rubber|material|core|充气袖带/橡皮管
cloth|material|common|袖带织物
brass|tool_material|common|压力表/接头
mercury_metal|material|optional|水银血压计液柱
steel|tool_material|optional|表壳/阀
glass|tool_material|optional|玻璃管
>> 动脉血压读数
## 柯氏音听诊法需听诊器；示波法电子血压计另涉电子件（未细分）。具体读数阈值不属资源。

T0374
coal_tar|material|core|苯酚（由煤焦油/石油制取）
acetic_acid|material|core|水杨酸乙酰化试剂/乙酸水杨酸合成
sulfuric_acid|auxiliary|optional|催化/酸处理
caustic_soda|auxiliary|optional|碱处理
freshwater|material|common|水洗/结晶
coal|energy|common|加热/动力
>> 阿司匹林（乙酰水杨酸）
## 工业路线以苯酚/水杨酸为原料；传统柳树皮水杨苷为替代路线（medicinal_plants 可选）。不给剂量/工艺参数。

T0375
coal_tar|material|core|苯/萘等芳烃（煤焦油分馏）
sulfuric_acid|auxiliary|common|磺化
caustic_soda|auxiliary|optional|碱熔
coal|energy|common|合成/加热
electricity|energy|optional|动力
freshwater|material|common|水洗/溶解
steel|tool_material|optional|高压反应器
>> 合成靛蓝
## 早期工业还依赖苯胺/氯乙酸等中间体（未逐项列）；首版仅粗到煤焦油上游。污染风险未建模。

T0376
plant_fiber|material|core|棉纤维/纱布
cloth|material|common|织物（口罩）
steel|tool_material|optional|鼻夹金属丝
vulcanized_rubber|material|optional|弹性耳带
ethanol|auxiliary|optional|消毒
>> 医用口罩（遮挡飞沫）
## 历史纱布口罩与现代多层医用口罩不同；材料相近，首版不区分过滤等级/防护效率。

T0377
glass|tool_material|common|输血瓶/输血器
salt|material|common|生理盐水/抗凝剂（枸橼酸钠）原料
freshwater|material|common|配液/清洗
vulcanized_rubber|tool_material|optional|输血软管
steel|tool_material|optional|针头
plastic|tool_material|optional|血袋
>> 相合血液输注（补充血容量）
## 人体血液、血型鉴定试剂未列资源（属人体生物材料/专门制品）；输血有免疫风险，未建模。核心材料缺项。

T0378
freshwater|condition|core|蚊虫孳生的积水环境
petroleum|material|common|煤油/油剂封水面
cloth|material|common|蚊帐/窗帘纱网
timber|tool_material|optional|窗框
steel|tool_material|optional|排水沟栅/筛网
plant_fiber|material|optional|纱窗纤维
>> 降低蚊媒密度
## 清积水、油封、纱窗为环境干预；DDT等杀虫剂另见 T0395。生态与抗药性未建模。

T0379
copper_metal|material|core|电极/导线
refined_silicon|material|core|放大器/电子元件
plastic|tool_material|common|机壳/电缆绝缘
paper|material|common|记录纸（纸基心电图）
electricity|energy|core|供电
silver_metal|material|optional|高导电电极
steel|tool_material|optional|机架
>> 心电信号记录
## 体表电极采集心电活动；诊断解读依赖医学知识。具体导联系统/灵敏度未定。

T0380
petroleum|material|core|石化原料（石脑油/乙烯等）
natural_gas|material|optional|轻烃原料/能源
coal|energy|optional|煤化工路线/能源
electricity|energy|common|聚合/加工用电
freshwater|auxiliary|optional|冷却/聚合工艺用水
steel|tool_material|common|反应釜/模具/螺杆挤出机
>> 塑料（合成树脂基材）
## 泛称塑料：具体类型（酚醛、聚氯乙烯、聚乙烯等）工艺差别大；首版只列石化上游共性投入。石油可替代为煤/生物基路线（未列）。

T0381
freshwater|material|core|待消毒饮用水
salt|material|common|制氯/次氯酸盐原料
bleaching_powder|auxiliary|optional|漂白粉投加
electricity|energy|common|电解制氯/加药
lime|auxiliary|optional|pH调节
>> 氯化消毒饮用水
## 消毒减少霍乱/伤寒等水媒病原；投加量、接触时间与副产物未建模，非操作指引。

T0382
petroleum|material|core|丁二烯/苯乙烯等烃类单体（石化来源）
natural_gas|material|optional|单体原料/能源
coal|energy|optional|煤化工原料路线
electricity|energy|common|聚合用电
freshwater|auxiliary|optional|冷却/乳液聚合介质
steel|tool_material|common|反应釜/储罐
>> 合成橡胶（弹性体）
## 与天然橡胶（T0320/天然胶乳）区别为人工聚合；具体品种（丁苯、顺丁、氯丁等）未分。首版列石化上游通例。

T0383
atmosphere|material|core|空气中的氮气（不可耗竭的原料流）
natural_gas|material|common|水蒸气重整制氢（天然气路线）
coal|material|common|煤气化制氢（煤路线）
freshwater|material|optional|电解水/供汽制氢
electricity|energy|common|合成/压缩/空分
coke|energy|optional|煤气化碳源
steel|tool_material|common|高压合成塔/换热器
iron_ore|tool_material|optional|铁基催化剂（上游）
>> 合成氨
## Haber-Bosch：N₂+3H₂高压催化合成；首版把空气氮作可循环取的流量。氢源多路线因此天然气/煤/水并列为 common/optional，未强行择一；温度压力能耗数值未定。

T0384
ammonia_synth|material|core|合成氨
sulfuric_acid|auxiliary|optional|制硫酸铵
nitric_acid|auxiliary|optional|制硝酸铵
limestone|auxiliary|optional|石灰中和/土壤调理
coal|energy|common|合成/加工能源
electricity|energy|common|压缩/造粒
freshwater|material|optional|配制溶液
>> 合成氮肥（硫酸铵、硝酸铵、尿素等）
## 合成氨仍是关键氮源；尿素需要CO₂（未单列）。首版只列共性可选酸，不固定产品。

T0385
livestock|material|core|动物胰脏（屠宰副产物）
salt|auxiliary|common|盐析/生理盐类
ethanol|auxiliary|common|提取溶剂
steel|tool_material|common|提取/纯化设备
electricity|energy|common|冷藏/离心/纯化
freshwater|material|optional|配制
>> 胰岛素（降血糖）
## 早期从猪/牛胰脏提取；现代重组胰岛素（见T0402）路线不同。生物制品活性/纯度未建模。

T0386
wild_germplasm|material|uncertain|减毒牛型结核杆菌（菌株；目录无专门项）
glycerol|material|common|分枝杆菌培养基成分
freshwater|material|common|配制培养基
salt|auxiliary|optional|无机盐培养基成分
glass|tool_material|common|疫苗瓶/培养容器
ethanol|auxiliary|optional|灭活/消毒
>> 卡介苗（结核疫苗）
## 卡介苗用减毒活菌；首版以 wild_germplasm 标 uncertain，发酵/培养专门输入未列。冷链与活菌数未建模。

T0387
fermentation_culture|material|core|青霉菌培养物/菌种
cereal_grain|material|common|谷类浸出液提供营养（玉米浆近似）
sugarcane|material|optional|糖源
oxygen_gas|auxiliary|optional|好氧通气（量产后）
ethanol|auxiliary|optional|提取/沉淀溶剂
steel|tool_material|common|发酵罐/提取设备
electricity|energy|common|搅拌/通气/温控
glass|tool_material|optional|实验室玻璃器皿
>> 青霉素（抗生素）
## 早期表面培养产量低，量产见T0396；具体菌株/培养基未定。抗生素滥用风险未建模。

T0388
steel|material|core|负压舱体/泵部件
electricity|energy|core|驱动风箱/泵
vulcanized_rubber|material|optional|密封垫
glass|tool_material|optional|观察窗
brass|tool_material|optional|阀/接头
timber|material|optional|早期机架
>> 负压辅助呼吸（“铁肺”）
## 负压箱周期减压使胸廓扩张；首版不涉通气参数。仅历史设备，不作医疗建议。

T0389
petroleum|material|core|乙烯（轻油裂解/石化原料）
natural_gas|material|optional|乙烷裂解原料
electricity|energy|common|聚合/加工用电
coal|energy|optional|能源
freshwater|auxiliary|optional|冷却
steel|tool_material|common|反应器/挤出机/模具
>> 聚乙烯（塑料）
## 与 T0380 总称塑料区别是具体乙烯聚合物；密度/品种未分。石油路线为例。

T0390
coal_tar|material|core|喹啉类芳烃前体（煤焦油衍生物近似）
sulfuric_acid|auxiliary|optional|成盐/磺化
nitric_acid|auxiliary|optional|硝化
caustic_soda|auxiliary|optional|碱处理
ethanol|auxiliary|optional|结晶/溶剂
freshwater|material|common|水洗/配制
electricity|energy|optional|反应加热/动力
>> 氯喹（合成抗疟药）
## 合成路线涉及多个中间体未逐项列；coal_tar 仅是芳烃上游粗代理。具体工艺/剂量不列；抗药性未建模。

T0391
coal_tar|material|core|煤焦油芳烃（苯、甲苯、苯酚等，首版粗代理）
petroleum|material|optional|石化芳烃路线
electricity|energy|common|聚合/纺丝/加热
freshwater|auxiliary|optional|冷却/凝固浴
coal|energy|optional|能源
steel|tool_material|common|反应釜/纺丝设备
>> 尼龙（合成纤维）
## 历史上尼龙6,6来自煤焦油衍生物；现代石化路线常见，coal_tar 与 petroleum 均为可选上游芳香烃，但将前者列 core 是示意性的路线。中间体己二酸/己二胺未列。

T0392
coal_tar|material|core|苯基芳烃上游（煤焦油粗代理）
ammonia_synth|auxiliary|optional|氨基化/铵盐
sulfuric_acid|auxiliary|optional|磺酰化/酸处理
nitric_acid|auxiliary|optional|硝化
caustic_soda|auxiliary|optional|中和
ethanol|auxiliary|optional|溶剂/结晶
freshwater|material|common|水洗/配制
electricity|energy|optional|加热/动力
>> 磺胺药（抗菌）
## 具体品种与合成中间体未列；coal_tar 作为上游芳烃代理。首版不涉剂量与耐药性。

T0393
petroleum|material|core|重质油/减压瓦斯油
clay|material|optional|天然铝硅酸盐类催化剂（首版粗代理）
steel|tool_material|common|反应器/再生器/管线
coal|energy|common|加热/蒸汽
electricity|energy|common|泵送/控制
freshwater|auxiliary|optional|冷却/蒸汽
>> 高辛烷值汽油/轻质油品
## 催化裂化催化剂多为合成沸石，目录无专门项，clay 只是近似且不确定。产率/辛烷值未定；炼厂污染未建模。

T0394
electricity|energy|core|冷藏/储运用电
salt|material|common|枸橼酸钠等抗凝剂原料
glass|tool_material|common|储血瓶
plastic|tool_material|optional|血袋/管路
ethanol|auxiliary|optional|消毒
freshwater|material|common|配制抗凝液
>> 冷藏保存的血液制品
## 血液本身是人源生物材料，未作资源；需血型和冷链。首版不规定保存期/温度具体值。

T0395
coal_tar|material|core|苯/氯苯等芳烃上游（粗代理）
salt|material|common|氯源（制氯）
sulfuric_acid|auxiliary|optional|反应/干燥
ethanol|auxiliary|optional|溶剂
electricity|energy|common|电解/合成/加工
steel|tool_material|common|反应釜/储罐
freshwater|material|common|冷却/洗涤
>> 滴滴涕（有机氯杀虫剂）
## DDT在环境中残留/富集并受限，首版不承诺产量/安全性。具体合成步骤不列。参见 T0378 防蚊。

T0396
fermentation_culture|material|core|高产青霉菌株接种培养物
cereal_grain|material|core|玉米浆/葡萄糖等发酵营养源
oxygen_gas|auxiliary|core|好氧搅拌深层通气
electricity|energy|common|搅拌/通气/温控
steel|tool_material|common|发酵罐/离心机/提取塔
ethanol|auxiliary|optional|提取溶剂
freshwater|auxiliary|optional|培养基/冷却
>> 青霉素（量产）
## 深层发酵使产量提高；仍依赖菌种与无菌操作。首版不列具体培养基/收率，库存用途未分。

T0397
fermentation_culture|material|core|灰色链霉菌培养物
cereal_grain|material|common|发酵培养基营养（淀粉/谷物浸出）
oxygen_gas|auxiliary|common|通气
ethanol|auxiliary|optional|提取
steel|tool_material|common|发酵罐/提取设备
electricity|energy|common|温控/搅拌/通气
freshwater|material|optional|培养基/冷却
>> 链霉素（抗结核抗生素）
## 放线菌发酵产抗生素；具体菌种/培养基未细。耐药性未建模。

T0398
fermentation_culture|material|core|四环素类产生菌（链霉菌培养物）
cereal_grain|material|common|发酵培养基碳氮源
oxygen_gas|auxiliary|common|通气
ethanol|auxiliary|optional|提取
steel|tool_material|common|发酵罐/分离设备
electricity|energy|common|温控/搅拌/通气
freshwater|material|optional|培养基/冷却
>> 四环素类广谱抗生素
## 与T0387/T0397同属微生物发酵，具体菌株与提取纯化未分；首版不给药效数据。

T0399
wild_germplasm|material|uncertain|脊髓灰质炎病毒株/生物种质（专门项缺）
ethanol|auxiliary|optional|灭活/消毒
glycerol|auxiliary|optional|稳定剂
glass|tool_material|common|疫苗瓶
salt|auxiliary|optional|缓冲液
freshwater|material|optional|配制/清洗
electricity|energy|optional|冷链/加工
>> 脊髓灰质炎疫苗（灭活或减毒）
## 生产需病毒株和细胞培养（目录无细胞培养基专门项）；wild_germplasm 为粗代理且 uncertain。疫苗类型（Salk/Sabin）未区分。

T0400
medicinal_plants|material|core|薯蓣等甾体植物原料（通项近似）
ethanol|auxiliary|common|提取/重结晶溶剂
acetic_acid|auxiliary|optional|乙酰化/溶剂
sulfuric_acid|auxiliary|optional|水解/脱水
glass|tool_material|optional|实验室器皿
steel|tool_material|optional|反应/提取设备
electricity|energy|optional|加热/搅拌/干燥
>> 口服避孕药（合成雌激素/孕激素）
## 关键甾体中间体及合成激素未单列为资源，medicinal_plants 仅作植物甾体来源粗代理，不确定；剂量/适应症不列。

T0401
steel|material|core|机架/旋转结构
copper_metal|material|common|X射线管/线圈/线缆
refined_silicon|material|core|探测器/计算机电子器件
plastic|tool_material|common|外壳/绝缘
glass|tool_material|optional|X射线管/闪烁体
lead_metal|material|optional|屏蔽
electricity|energy|core|高压/扫描/计算用电
silver_metal|material|optional|探测器电极
alloying_element_ores|material|optional|钨阳极靶（未单列）
>> 人体横断面重建影像
## 需多角度X射线+计算机重建；探测器材料/软件算法未细分。电离辐射剂量未建模。

T0402
fermentation_culture|material|common|宿主微生物培养物（如工程菌）
glass|tool_material|common|试管/培养器皿
plastic|tool_material|common|移液/离心耗材
electricity|energy|core|实验设备/冷链用电
ethanol|auxiliary|optional|沉淀/灭菌
freshwater|material|optional|培养基/缓冲液配制
wild_germplasm|material|uncertain|基因来源/供体生物（粗代理）
>> 重组DNA与改造微生物
## 限制酶、载体、宿主菌、培养基等关键生物试剂未单列，仅以通用 fermentation_culture/wild_germplasm 近似；偏知识/实验室能力，首版存在重要缺项。

T0403
pottery|material|common|刻符陶器载体
mineral_pigments|auxiliary|optional|赭石等刻划/涂绘颜料
stone|tool_material|optional|石质刻划器
bronze|tool_material|optional|锥刻工具
>> 陶器符号（文字萌芽）
## 符号体系主要是知识/社会约定；物质投入只有陶器与刻划工具，并非每种陶符都要独立制造。

T0404
clay|material|core|湿泥板
reeds_sedges|tool_material|core|芦苇笔/压写笔
freshwater|material|common|和泥
solar_energy|condition|optional|日晒干板
timber|tool_material|optional|托板
>> 晒干的泥板文字载体
## 泥板易碎、怕水；可烤硬（需火，未列，属可选）。文字内容与知识传递为主。

T0405
clay|material|core|泥板载体
reeds_sedges|tool_material|core|芦苇笔/压写笔
freshwater|material|common|和泥
solar_energy|condition|optional|晾晒
charcoal|energy|optional|烤硬泥板
>> 楔形文字记录
## 楔形文字体系主要是知识与书写实践；以上为典型物质载体，泥板湿时可抹平重用，干后不可改。

T0406
stone|material|core|石碑/神庙刻铭石面；石凿/石锤同源（工具并入本条）
bronze|tool_material|optional|青铜刻刀/凿
mineral_pigments|auxiliary|optional|着色
reeds_sedges|tool_material|optional|芦苇笔/刷
>> 圣书字铭文
## 也可能书于纸莎草/木/陶片；首版以石刻代表。文字体系本身是知识，载体因社会用途不同。

T0407
reeds_sedges|material|core|纸莎草茎（去皮取髓）
freshwater|condition|common|莎草生长的湿地/浅水
stone|tool_material|optional|石质刮刀
plant_fiber|auxiliary|optional|拼接用浆/纤维
solar_energy|condition|optional|日晒压干
>> 莎草纸书写材料
## 尼罗河三角洲湿地典型；纸莎草植株可不断采收但需水域条件。胶料未列。

T0408
plant_fiber|material|core|棉纤维绳
wool_fleece|material|optional|毛绳（不同颜色/材质编码）
dye_materials_natural|auxiliary|optional|绳染色（若用颜色区分）
>> 结绳记事（信息记录）
## 结绳主要依赖材料与使用规范/约定；羊驼毛等特殊纤维未列（不单设）。记录内容属知识。

T0409
timber|material|core|船板/龙骨木料
wrought_iron|tool_material|common|斧/锯/凿等造船工具
bronze|tool_material|optional|早期青铜工具
plant_fiber|auxiliary|common|麻絮填缝/缆绳
coal_tar|auxiliary|optional|沥青/煤焦油防水填缝
hides_furs|material|optional|蒙皮或索具
>> 木板船
## 需榫接/钉接与填缝；木料需大径材和阴干，森林条件隐含。船型未分。

T0410
timber|material|core|木轮辋/辐条/轮毂
wrought_iron|tool_material|common|铁箍/轴/工具
bronze|tool_material|optional|青铜轴套/饰件
steel|material|optional|现代轮圈
animal_fats|auxiliary|optional|轴润滑
stone|tool_material|optional|加工磨石
>> 辐条车轮
## 轮毂轴孔需耐磨/润滑；车辆整合见 T0411。轮径/载重未定。

T0411
timber|material|core|车架/车厢/辐条轮
draft_animals|material|core|挽马（牵引动力）
wrought_iron|tool_material|common|铁箍/轴/连接件
leather|material|common|缰绳/挽具
plant_fiber|auxiliary|optional|绳索/篷布
fodder|material|common|马匹饲料
bronze|tool_material|optional|装饰/配件
>> 马车运输
## 挽马是活体动力资源（可连续使用但需喂料）；马具/饲养条件未建模。未列马种/载重。

T0412
bone_antler|material|core|龟甲、牛肩胛骨等占卜刻辞材质
bronze|tool_material|common|刻划工具
stone|tool_material|optional|石凿/磨光
mineral_pigments|auxiliary|optional|填色/涂朱砂
>> 甲骨文卜辞
## 龟甲本质是龟类骨甲，目录中以 bone_antler 粗粒度涵盖；文字体系属知识。来源动物种群未列。

T0413
>> 腓尼基字母（辅音字母体系）
## 无直接物质资源的核心投入；文字体系是知识/社会条件。书写材料（陶片、纸莎草等）与书写服务是可选的社会载体，未见与发明一一对应的必需物资。

T0414
>> 希腊字母（加入元音的字母文字）
## 无直接物质资源的核心投入；字母体系与书写规范属知识/制度条件。纸莎草、羊皮等载体未列入“发明字母表”的直接原料（当时载体是既有产物）。

T0415
stone|material|core|烽火台台基/墙体
brick|material|common|砖砌台体
fuelwood|energy|core|昼举烟/夜举火燃料
charcoal|energy|optional|备火炭
timber|tool_material|optional|台内木构
hides_furs|material|optional|皮革信号/烽具包覆
>> 远距接力预警信号
## 以火光烟雾沟通；距离/能见度未建模。无专门“信号矢”资源，fuelwood 为代表。

T0416
bamboo|material|core|竹制算筹
timber|tool_material|optional|木算筹替代
bone_antler|material|optional|骨筹
>> 十进位计算
## 算筹可重复用，核心是运筹方法知识；材料成本极低。首版不列“算盘”（后续）。

T0417
bamboo|material|core|竹管笔杆
hides_furs|material|uncertain|动物毛制笔毫（用兽皮/毛通项，近似）
timber|tool_material|optional|笔管替代
lacquer_sap|auxiliary|optional|笔杆漆饰/固毛
>> 毛笔书写/绘画
## 兔毫/羊毫/狼毫具体毛类未分，hides_furs 仅粗代理；制笔工艺未细。

T0418
bamboo|material|core|刮削成片的竹简
plant_fiber|auxiliary|common|麻绳/皮绳编连
ink|auxiliary|optional|书写墨
bronze|tool_material|optional|刀/锥刻工具
solar_energy|condition|optional|晾晒/干燥
>> 书写用的竹简册
## 竹片需烘烤防蛀（“汗青”），燃料未列，属可选。载体轻便性未建模。

T0419
stone|material|core|灯塔塔身/基座
brick|material|common|塔身砖砌
fuelwood|energy|core|灯火燃料
coal|energy|optional|煤火焰
animal_fats|auxiliary|optional|鲸油/兽脂灯油
glass|tool_material|optional|透镜/灯罩
bronze|tool_material|optional|反光镜/灯室
timber|tool_material|optional|脚手架/塔架
>> 夜间航行灯标
## 建在港口/岬角（harbor_coast 环境条件，未列 inputs）；光程受天气影响，未建模。供能持续消耗燃料。

T0420
timber|material|core|驿站房舍/马厩木构
brick|material|common|站舍砖墙
stone|material|optional|台基/墙
draft_animals|material|core|驿马（接力运输）
fodder|material|core|驿马饲料
freshwater|material|common|饮水
crop_residue|auxiliary|optional|垫草/秸秆
>> 驿传接力（文书/使客服务）
## 驿站制度依赖驿道网络与人力组织；同批马匹可复用但需持续草料。具体里程/换马间隔未定。

T0421
hides_furs|material|core|羊/犊皮等生皮
lime|auxiliary|core|脱毛石灰浴
freshwater|material|common|浸泡/洗涤
timber|tool_material|optional|绷皮/刮毛木架
stone|tool_material|optional|磨光用磨石
>> 羊皮纸/犊皮纸
## 生皮经脱毛、刮制、绷干、刮薄；具体皮种与处理工艺因地区而异，品质均一性未定。

T0422
timber|material|core|舵板与舵柄
bronze|tool_material|common|舵承/连接件
wrought_iron|tool_material|optional|铁箍/铁钉
plant_fiber|auxiliary|common|操舵绳/固定索
animal_fats|auxiliary|optional|转轴润滑
>> 船尾舵（控向装置）
## 舵的操舵索可接至船尾；与帆、船体配合使用，首版不建水动力模型。

T0423
timber|material|core|车架/轮辐/手柄
wrought_iron|material|common|轮箍/轴/铁件
bronze|tool_material|optional|轴套
animal_fats|auxiliary|optional|轴润脂
>> 独轮车
## 单轮人力车；车轮与轴可重复用，载重/寿命未定。木材保护处理未列。

T0424
cloth|material|core|三角帆布
plant_fiber|auxiliary|common|索具/缝线
timber|tool_material|common|桅杆/斜桁
>> 三角帆（拉丁帆）
## 使帆船更灵活能逆风航行；帆布可来自棉/麻，帆具复用但磨损未定量。

T0425
wrought_iron|material|core|马镫环/脚踏
bronze|material|optional|青铜马镫
leather|auxiliary|optional|镫带
plant_fiber|auxiliary|optional|麻制镫带
charcoal|energy|common|锻铁加热
>> 马镫（一对）
## 马镫需皮革/绳索与鞍具连接；首版不建模骑术与骑兵冲击力。

T0426
>> 阿拉伯数字记数法
## 无直接物质资源投入；主要是数学知识、符号系统与传播条件。纸墨只是可选书写载体。

T0427
timber|material|core|水密隔舱板
plant_fiber|auxiliary|common|捻缝麻絮/缆绳
wrought_iron|tool_material|optional|钉/连接件
>> 水密隔舱
## 以隔板分舱提高抗沉性；密封材料可能用桐油/沥青等（未单列），工艺依赖造船知识。

T0428
timber|tool_material|core|梨木/黄杨木等刻版
paper|material|core|印刷用纸
ink|material|core|水性/油性墨
wrought_iron|tool_material|optional|刻刀
charcoal|energy|optional|烘干/加热
>> 雕版印刷的图书/图像
## 每块书版只能印对应内容，可反复上墨印刷；版材树种与刷数未定。墨的烟炱与胶未细分。

T0429
wrought_iron|material|core|马蹄铁用铁
charcoal|energy|common|锻打加热
coal|energy|optional|煤制燃料替代
>> 马蹄铁（铁质蹄铁）
## 需钉装与修蹄技艺；马匹是役畜而非材料投入，不在此列。钉具可归入铁制工具，未细分。

T0430
bamboo|material|core|硬帆竹肋
cloth|material|core|帆布/篷布
plant_fiber|auxiliary|common|编绳/绑扎
timber|tool_material|optional|桅/桁
>> 硬帆（带竹肋的条帆）
## 竹肋分段承力；竹材主产暖湿地区，具体帆面积/肋数未定。

T0431
glass|material|core|凸透镜/透镜片
timber|tool_material|common|遮光箱体
brass|tool_material|optional|调焦筒/固定件
bronze|tool_material|optional|金属件替代
cloth|auxiliary|optional|遮光黑布
>> 暗箱（针孔/透镜成像装置）
## 针孔暗箱可不用玻璃透镜；首版把针孔版与透镜版合为一个节点，透镜玻璃按核心列出。

T0432
wrought_iron|material|core|磁化铁针
bronze|tool_material|optional|罗盘托架
timber|tool_material|optional|罗盘盒
glass|material|optional|玻片/罩
>> 指南针（磁针定向装置）
## 磁石/天然磁铁矿未单列（可视为铁矿石的特殊天然磁化形态，属不确定）；航海罗盘另需木盒、夜光等。

T0433
timber|material|core|框/珠（木制）
bamboo|material|optional|竹制算筹/珠
brass|tool_material|optional|金属档/框
plant_fiber|auxiliary|optional|串珠索
>> 算盘
## 木珠木框为主；算盘也可用骨、瓷、铜珠（未逐一单列），知识规则无材料投入。

T0434
timber|material|core|木制机架/压印木件
wrought_iron|material|common|螺杆/铁件
bronze|material|optional|衬板/轴承
paper|material|common|印刷用纸（消耗）
ink|material|common|印刷油墨（消耗）
charcoal|energy|optional|铸铁件/加热
>> 螺旋印刷机、印刷品
## 借用酿酒/榨油螺杆压印机改良；印版另见金属活字节点。首版不细分机件重量。

T0435
lead_metal|material|core|铅基活字合金
tin_metal|material|core|锡（降熔点/提高流动性）
charcoal|energy|common|熔铸加热
copper_metal|material|optional|铜活字/合金件
clay|tool_material|optional|铸模
gypsum|tool_material|optional|铸型/模
>> 金属活字（铅锡合金字粒）
## 通常另加锑提高硬度，锑未单列（不确定）。字粒可回炉重铸。

T0436
graphite|material|core|石墨芯
clay|auxiliary|optional|黏土粘结/调硬度
timber|material|core|铅笔木杆
paint|material|optional|笔杆漆
charcoal|energy|optional|木材焙烧加热
>> 铅笔
## 天然石墨与黏土按配比烧成笔芯（不同硬度）；首版未单列石墨矿与黏土比例。纯石墨块可直接做芯。

T0437
>> 墨卡托投影海图
## 无直接物质资源投入；核心是数学知识/制图方法，纸墨是可选载体。航海用途依赖指南针 T0432 等。

T0438
timber|material|core|计算尺尺身
ink|material|optional|刻度印刷/绘制
brass|material|optional|滑槽/金属镶件
glass|material|optional|游标透明窗
>> 计算尺
## 木、竹、象牙、金属均可制成；对数刻度与标记无材料投入。精度未建模。

T0439
brass|material|core|齿轮/传动件/机壳
steel|material|common|轴/弹簧/棘轮
wrought_iron|material|optional|机架/重件
timber|material|optional|外壳/底座
lubricant|auxiliary|optional|齿轮润滑
>> 机械计算机（加减/进位装置）
## 巴贝奇式/帕斯卡式机械计算机；精度、齿轮数与加工公差未定。黄铜可用青铜替代。

T0440
draft_animals|material|core|拉车马/骡等
fodder|material|core|牲畜饲草/饲料
timber|material|core|车厢/车架/轮辐
wrought_iron|material|common|轮箍/轴/铁件
leather|material|optional|鞍具/车内装
cloth|material|optional|篷布/坐垫
>> 公共马车/定期客运货运服务
## 车辆可重复使用但马匹每日需草料；首版将牲畜列入核心投入，公共线路属制度/组织条件。

T0441
wrought_iron|material|core|铁轨
coal|energy|common|炼铁/轧制加热
coke|energy|optional|焦炭燃料
stone|material|common|道砟/路基
timber|material|optional|枕木
lime|auxiliary|optional|路基稳定/砂浆
>> 铁轨
## 铁轨与枕木、道砟构成轨道结构；轨距/钢轨断面未定。铁轨早期用熟铁，后转钢轨。

T0442
cloth|material|core|气囊蒙布/纸质囊面
plant_fiber|auxiliary|common|索具/网绳
fuelwood|energy|common|加热空气（炉/火盆）
charcoal|energy|optional|更清洁燃料
timber|tool_material|optional|吊篮/骨架
leather|auxiliary|optional|囊体接缝/吊篮包覆
>> 热气球（载人）
## 充热空气产生浮力，升空需要燃料；蒙布阻气处理材料（如漆/树胶）未细分，首版不建模飞行。

T0443
timber|tool_material|core|信号塔/臂板立柱
wrought_iron|material|common|臂板转动件/连杆
glass|material|optional|望远镜/信号观察镜
brass|tool_material|optional|镜筒/轴承
>> 旗语/臂板电报（光学电报线路）
## 依赖远距离可视的塔位（地形视野）与操作员制度；无机物质核心为木材铁件。煤油灯/日光属可选可见度条件未单列。

T0444
limestone|material|core|石版印刷用细粒石灰岩
paper|material|common|石版印刷用纸
ink|material|common|油性印刷墨
nitric_acid|auxiliary|optional|石面轻微腐蚀制版
timber|tool_material|optional|版材支架/压印木件
>> 石版印刷品
## 利用油水相斥制版，需阿拉伯树胶等保版（未单列）；版石可反复磨平再用，具体磨耗未定。

T0445
steel|material|core|锅炉/汽缸/车轮钢件
wrought_iron|material|common|车架/铁件
coal|energy|core|蒸汽机车燃料
coke|energy|optional|焦炭燃料
freshwater|material|common|锅炉给水
copper_metal|material|optional|锅炉管/铜件
brass|tool_material|optional|阀门/配件
>> 蒸汽机车
## 蒸汽机热效率很低、耗煤耗水大；首版无效率/牵引吨位参数。早期车体还用木材。

T0446
paper|material|core|打孔卡纸板
steel|tool_material|optional|打孔机/冲头
brass|tool_material|optional|导向板/机械计数件
>> 穿孔卡（程序/数据载体）
## 纸卡可来自木浆或破布纸；首版不区分。用于提花机/统计机/早期计算机的程序与数据存储。

T0447
steel|material|core|船壳板/锅炉
wrought_iron|material|common|船体铁件
coal|energy|core|蒸汽机燃料
freshwater|material|common|锅炉给水
timber|material|optional|甲板/舱内木作
copper_metal|material|optional|冷凝器管/铜件
brass|tool_material|optional|阀门/仪表
>> 蒸汽轮船（明轮/早期轮船）
## 用蒸汽机驱动明轮；耗煤、耗水与航速强相关但首版不建模。铁壳轮船是后续节点 T0449。

T0448
steel|material|core|车架/轮辋/链轮
wrought_iron|material|common|铁制车件
vulcanized_rubber|material|common|轮胎（硫化橡胶）
leather|material|optional|车座/把手包覆
lubricant|auxiliary|optional|链条/轴承润滑
paint|material|optional|车架防锈漆
coal|energy|optional|冶炼/加工燃料
>> 自行车
## 充气橡胶胎需硫化橡胶、空气（大气资源可视为免费环境）；首版不区分早期木轮/实心胎与充气胎。

T0449
steel|material|core|铁壳/铆接船板（早期熟铁）
wrought_iron|material|common|铁板/骨架
coal|energy|common|蒸汽机燃料
paint|material|optional|船壳防锈涂料
timber|tool_material|optional|甲板/脚手架
>> 铁壳轮船
## 船壳由铁板铆接；铆钉可归入熟铁/钢制件未细分。耐腐蚀性、船体寿命未定。

T0450
>> 盲文（凸点触读文字）
## 无直接物质资源投入；核心是文字符号系统与教育传播。盲文纸/金属打字板为可选载体。

T0451
steel|material|core|钢轨/机车车辆构件
wrought_iron|material|common|轨枕铁件/车辆
coal|energy|common|蒸汽牵引/冶炼燃料
stone|material|common|道砟/桥隧石料
building_land|condition|common|铁路线路与站场用地
timber|material|optional|枕木/车体木作
concrete|material|optional|桥隧/站台
lubricant|auxiliary|optional|机车/轮轴润滑
>> 铁路运输系统
## 铁路是轨道+机车车辆+线路+组织的系统；首版把路权用地作为条件资源，票务/调度等制度条件未列。

T0452
bronze|material|core|青铜螺旋桨叶
brass|material|optional|黄铜桨/耐蚀件
steel|material|common|轴/连接件
wrought_iron|material|optional|支架
lubricant|auxiliary|optional|轴承润滑
>> 船用螺旋桨
## 桨叶常用锰青铜/镍铝青铜等特殊青铜（合金元素未单列，不确定）；需铸造成形。效率/空泡未建模。

T0453
brass|material|core|齿轮/计数机构
steel|material|common|轴/传动件
wrought_iron|material|optional|机架/连杆
paper|material|optional|穿孔卡
lubricant|auxiliary|optional|齿轮润滑
>> 分析机（差分机/通用机械计算机）
## 巴贝奇设计依靠齿轮与穿孔卡；蒸汽驱动所需煤/水可作为能源输入，但首版未单列。未实际建成。

T0454
copper_metal|material|core|电报线/线圈
wrought_iron|material|common|电磁铁/机件
steel|material|optional|弹簧/触点
electricity|energy|common|电池/电源驱动信号
timber|tool_material|optional|电杆/木箱
glass|material|optional|绝缘子/观察件
paper|material|optional|纸带记录
>> 莫尔斯电报机
## 电源可为伏打电池（锌/铜/酸未细分）；远距离线路需电杆与绝缘子。首版无传输距离/速率参数。

T0455
silver_metal|material|core|镀银铜板镀层
copper_metal|material|core|铜板基板
mercury_metal|auxiliary|common|汞蒸气显影（剧毒）
glass|material|optional|镜头/保护玻璃
leather|material|optional|相机外套/皮盒
timber|tool_material|optional|木盒/机架
>> 银版照片
## 感光卤化银与定影剂等化学品未单列（可涉及碘、溴、硫代硫酸钠），属不确定；首版不建模毒性/工艺细节。

T0456
paper|material|core|邮票纸（防伪/水印纸）
ink|material|common|印刷油墨
>> 邮票（预付邮资凭证）
## 胶粘层常用植物胶/阿拉伯胶等（未单列）；邮票是制度/邮政服务+纸墨记录，首版不细分齿孔/水印工艺。

T0457
steel|material|common|扫描/记录机构
copper_metal|material|common|线圈/导线
electricity|energy|common|驱动/信号电源
paper|material|common|传真记录纸
plastic|material|optional|外壳/绝缘
glass|material|optional|光学镜头/感光件
>> 传真机及传真图文
## 早期传真依赖机械扫描与电报线；光电转换器件与感光纸配方未细分。首版不建模分辨率。

T0458
steel|material|core|滚筒/机架/轴承
wrought_iron|material|common|机架/传动件
paper|material|common|印刷用纸卷
ink|material|common|轮转印刷油墨
coal|energy|optional|蒸汽/煤动力
copper_metal|material|optional|铜滚筒/电气件
lubricant|auxiliary|optional|轴承润滑
>> 轮转印刷机及大批量印刷品
## 连续纸带/卷筒供纸；印版与墨路循环可复用，纸墨消耗未量化。

T0459
copper_metal|material|core|导体线芯
steel|material|common|铠装钢丝/加强件
natural_rubber_latex|material|uncertain|古塔波胶等绝缘层（首版以天然橡胶近似）
plant_fiber|auxiliary|optional|麻/黄麻外层包覆
electricity|energy|optional|电报发送电源
coal|energy|optional|电缆制造/铺设能源
>> 海底电报电缆
## 绝缘材料历史上为古塔波胶，资源表无专门条目，用天然橡胶近似且标不确定；首版无电压/绝缘厚度参数。

T0460
cloth|material|core|气囊蒙布
plant_fiber|auxiliary|common|索具/系留绳
hydrogen_gas|material|common|浮力气体（或热空气/煤气）
steel|material|optional|吊舱/骨架
aluminum_metal|material|optional|轻质骨架
timber|tool_material|optional|吊舱/螺旋桨
gasoline|energy|optional|内燃动力燃料
coal|energy|optional|蒸汽动力燃料
>> 飞艇
## 氢气易燃易爆（安全问题严重）；气囊涂层/密封材料与压载水未细分。首版不建模飞行性能。

T0461
steel|material|core|轨道/支护/机车车辆
concrete|material|common|隧道衬砌/站体
brick|material|optional|站体/隧道衬砌
stone|material|optional|隧道石砌
copper_metal|material|common|电气牵引电缆
coal|energy|common|发电/蒸汽动力
electricity|energy|common|地铁牵引电力
timber|material|optional|施工支护/木构件
>> 地铁（地下城市铁路）
## 需地下空间开挖与通风排水条件；首版不单列地质条件与施工技术，假设在可建城市地层。

T0462
steel|material|core|字锤/连杆/机架
wrought_iron|material|common|机壳/齿轮
brass|material|optional|字杆/装饰件
vulcanized_rubber|material|optional|滚筒
ink|material|common|打字色带/油墨
paper|material|common|打印用纸
timber|tool_material|optional|木箱/底座
>> 打字机及打印文稿
## 机械式逐字击打；色带可用棉布浸墨（未细分）；首版不建模打字速度/字体。

T0463
steel|material|core|唱针/机架/连杆
brass|material|common|滚筒/齿轮/管件
tin_metal|material|optional|锡箔记录介质
beeswax|material|optional|蜡筒/蜡盘（后期）
charcoal|energy|optional|冶炼/加工
timber|tool_material|optional|木底座/箱
>> 留声机及录音
## 爱迪生最初用锡箔滚筒，蜡筒为后续改进；首版把机械录音机与可选介质合并。声音保真未建模。

T0464
copper_metal|material|core|接续线/插孔/线圈
steel|material|common|机架/电磁铁件
wrought_iron|material|common|支架/轴
brass|tool_material|optional|接线端子
vulcanized_rubber|material|optional|手柄绝缘/线缆绝缘
timber|tool_material|optional|交换机木柜
electricity|energy|common|通话/振铃电源
>> 人工交换电话交换机（接线员接续）
## 电话机本身另需碳精话筒等（未单列）；首版不建模通话容量/线路数。需要人工接线员制度条件。

T0465
steel|material|core|轨道/车体骨架
copper_metal|material|common|架空线/电机绕组
electricity|energy|common|牵引电力
coal|energy|common|发电燃料
glass|material|optional|车窗
timber|material|optional|车厢内饰/木构件
vulcanized_rubber|material|optional|轮胎/减震（早期铁轮）
>> 有轨电车
## 架空接触网供电；轨道与电气设备可复用，电耗取决于线路，首版不建模。

T0466
steel|material|core|车架/发动机/轮辋
vulcanized_rubber|material|common|橡胶轮胎
gasoline|energy|core|内燃机燃料
brass|material|optional|化油器/配件
leather|material|optional|车座
lubricant|auxiliary|optional|发动机/链条润滑
paint|material|optional|防锈漆
>> 摩托车
## 内燃机、橡胶轮胎、道路条件共同支撑；首版不含轮胎磨耗/油耗参数。

T0467
steel|material|core|车架/车身/发动机
wrought_iron|material|common|铸铁缸体/传动件
gasoline|energy|core|内燃机燃料
vulcanized_rubber|material|common|充气轮胎
glass|material|common|挡风玻璃/车窗
leather|material|optional|座椅/内饰
copper_metal|material|optional|散热器/电线
brass|material|optional|化油器/灯具
lubricant|auxiliary|optional|机油/润滑脂
paint|material|optional|车身漆
>> 汽车
## 以内燃机驱动四轮机动车；首版不建模百公里油耗和寿命。汽油能量密度高，是核心能源而非技术前置。

T0468
vulcanized_rubber|material|core|硫化橡胶胎体
plant_fiber|material|common|帘线/增强纤维
steel|material|common|胎圈钢丝/子午线钢丝
coal|energy|optional|炭黑原料/加工燃料
>> 充气轮胎
## 内胎与外胎、硫化剂（硫黄）等未细分列出；首版以硫化橡胶成品近似。气压由大气资源提供，属免费环境。

T0469
plastic|material|core|片基（硝酸纤维/醋酸纤维等）
silver_metal|material|common|卤化银感光乳剂（银）
hides_furs|material|optional|明胶原料
acetic_acid|auxiliary|optional|醋酸纤维素原料/溶剂
electricity|energy|optional|生产设备电力
>> 感光胶片
## 硝酸片基易燃、醋酸/安全片基为替代；乳剂、增感剂、显影定影药剂未细分，属首版简化。

T0470
steel|material|core|制表机机械/电磁计数件
brass|material|optional|金属触点/机件
copper_metal|material|common|电磁线圈/导线
electricity|energy|core|电磁计数/驱动电源
paper|material|core|穿孔统计卡
vulcanized_rubber|material|optional|绝缘线包
timber|tool_material|optional|机座/桌
>> 霍尔瑞斯制表机及统计汇总表
## 与人口普查/统计制度配套；首版不建模数据处理速度。卡片纸需可打孔且可读。

T0471
copper_metal|material|core|线束/继电器/接点
steel|material|common|机架/轴
brass|material|optional|接线片
vulcanized_rubber|material|optional|线缆绝缘
plastic|material|optional|外壳/绝缘件
electricity|energy|core|驱动电源
>> 自动电话交换机
## 由拨号脉冲驱动机电继电器/旋转选择机；首版不细分制式，需要电话网络与用户终端。

T0472
cloth|material|core|机翼/尾翼蒙布
timber|material|core|机身骨架/翼梁
plant_fiber|auxiliary|common|张线/索具
steel|material|optional|钢制接头/支架
aluminum_metal|material|optional|轻合金骨架
glass|material|optional|座舱/观察窗
>> 滑翔机
## 无动力靠气流滑翔；上升气流是环境条件，非可占用资源。蒙皮也可用胶合板（木材）。首版不建模气动性能。

T0473
plastic|material|core|胶片片基
silver_metal|material|common|感光乳剂银
glass|material|common|放映/摄影镜头
brass|material|optional|放映机机件
electricity|energy|common|放映/摄影驱动电源
timber|tool_material|optional|放映机箱/影厅结构
>> 电影（拍摄与放映）
## 胶片与摄影机/放映机结合；早期无声/黑白、后来彩色/有声；声音录制另见留声机/磁带节点。首版不建模画幅/帧率。

T0474
copper_metal|material|core|天线/线圈/导线
electricity|energy|core|接收/发射电源
glass|material|common|电子管外壳
steel|material|common|机架/天线塔
brass|tool_material|optional|线圈/接触件
plastic|material|optional|旋钮/绝缘外壳
>> 无线电收发设备及无线电报
## 需电磁波频谱这一公共条件（未作可耗资源）；早期发射机需大功率火花隙，首版不建模频段/距离。

T0475
aluminum_metal|material|core|机身蒙皮/骨架（轻重合金）
steel|material|common|发动机/高强度件
gasoline|energy|core|航空汽油
cloth|material|optional|早期飞机蒙布
timber|material|optional|早期机身骨架
vulcanized_rubber|material|optional|起落架轮胎
glass|material|optional|风挡
copper_metal|material|optional|电线/管线
>> 飞机（固定翼有动力）
## 莱特兄弟式早期飞机木布与铝合金均可能；首版让铝合金为核心较后期，早期机型替代见可选木/布。不建模航空性能。

T0476
steel|material|core|履带板/链节
wrought_iron|material|common|轮/轴/支架
coal|energy|common|炼钢/加工燃料
lubricant|auxiliary|common|销轴/轴承润滑
vulcanized_rubber|material|optional|橡胶衬垫
>> 履带（循环链轨）
## 履带把重量分散并增大附着力；首版不区分拖拉机/坦克用履带，也不建模磨耗。

T0477
steel|material|core|印版滚筒/机架
paper|material|core|印刷用纸
ink|material|common|胶印油墨
vulcanized_rubber|material|common|橡皮布（转印）
aluminum_metal|material|optional|铝/锌印版
zinc_metal|material|optional|锌印版
electricity|energy|optional|制版/驱动电源
lubricant|auxiliary|optional|机械润滑
>> 胶版印刷品
## 借助橡皮布间接转印，适合大批量彩印；印版可用铝板/锌板。润版液（水+添加剂）未细分。

T0478
glass|material|core|电子管玻壳
copper_metal|material|common|电极/引线
steel|material|common|阳极/结构件
electricity|energy|core|灯丝加热/工作电源
plastic|material|optional|外壳/绝缘座
brass|tool_material|optional|管座/接触件
>> 电子管（真空管）
## 管内金属可用钨、钼、镍等（资源表只单列合金元素矿/一般金属，未细分）；抽真空与封装工艺未单列。首版不建模功率/寿命。

T0479
steel|material|core|装甲板/车体
wrought_iron|material|common|发动机/传动件/履带
gasoline|energy|core|发动机燃料
vulcanized_rubber|material|optional|履带衬垫/密封
copper_metal|material|optional|电气/弹药部件
lubricant|auxiliary|optional|机械润滑
>> 坦克（履带装甲战车）
## 一战英国马克型为起点；火炮/弹药另见火炮节点。首版不建模防护/杀伤，仅作物料分解。

T0480
copper_metal|material|core|发射/接收天线与导线
steel|material|common|发射塔/机架
glass|material|common|电子管/光电设备
electricity|energy|core|发射与接收电源
plastic|material|optional|话筒/外壳绝缘
timber|tool_material|optional|演播室/木件
>> 无线电广播服务（语音节目播送）
## 需要频谱（公共条件）与广播制度；收音机为接收端设备（另需铜、电子管等）。首版不建模覆盖范围。

T0481
glass|material|core|显像管玻壳/屏幕
copper_metal|material|common|线圈/导线/电路
steel|material|common|机架/结构件
electricity|energy|core|供电与信号处理
plastic|material|optional|外壳/旋钮
aluminum_metal|material|optional|机体结构
>> 电视机及电视图像
## 早期电子管电视耗电高；摄像头/显像管工艺未细分。首版不建模分辨率与制式。

T0482
copper_metal|material|core|天线/波导/线圈
steel|material|common|机架/天线塔
glass|material|common|电子管/显像管
electricity|energy|core|电源
plastic|material|optional|绝缘/外壳
aluminum_metal|material|optional|天线反射面/轻结构件
>> 雷达（无线电回波探测）
## 需军用/航空等应用场景；发射功率、稀土磁材等未细分。首版不建模探测距离。

T0483
plastic|material|core|磁带片基/带轮
steel|material|common|机架/磁头（铁磁材料）
copper_metal|material|common|线圈/导线
electricity|energy|core|录音机电源
brass|tool_material|optional|机件
mineral_pigments|auxiliary|optional|氧化铁磁粉（矿物颜料近似）
>> 磁带录音机及磁带
## 磁粉常用γ氧化铁（首版用矿物颜料近似，不确定）、黏合剂；首版不建模带宽/转速。

T0484
steel|material|core|涡轮盘/压气机/燃烧室
alloying_element_ores|material|common|镍铬耐热合金元素（需冶炼）
aluminum_metal|material|optional|轻质机匣/压气机
copper_metal|material|optional|导线/轴承
kerosene|energy|core|喷气燃料
lubricant|auxiliary|common|高温润滑
>> 喷气发动机（涡轮喷气/涡扇）
## 耐高温合金依赖镍、铬、钴等；首版只到合金元素矿/金属近似层。涡轮叶片单晶/隔热涂层未建模。

T0485
aluminum_metal|material|core|机身/旋翼/机架轻合金
steel|material|common|旋翼轴/传动等受力件
wrought_iron|material|common|发动机/传动件
gasoline|energy|core|航空活塞发动机燃料
glass|material|optional|风挡
vulcanized_rubber|material|optional|轮胎/减震
copper_metal|material|optional|电气线路
lubricant|auxiliary|optional|机械润滑
>> 直升机
## 需要旋翼气动/传动与操控技术；首版不建模悬停/载荷。钢材在旋翼轴等核心受力件中重要，但已列轻合金为核心。

T0486
aluminum_metal|material|core|机身/机翼轻合金
steel|material|common|起落架/发动机关键件
alloying_element_ores|material|common|耐热合金元素（需冶炼）
kerosene|energy|core|喷气燃料
glass|material|optional|座舱玻璃
vulcanized_rubber|material|optional|轮胎密封
copper_metal|material|optional|线束
>> 喷气式飞机
## 喷气式客机另见 T0489；二者物料相近，区别在用途/载客。首版不建模结构强度。

T0487
glass|material|core|电子管（真空管）玻壳
copper_metal|material|common|导线/电路
steel|material|common|机柜/机架
electricity|energy|core|计算机电源
plastic|material|optional|绝缘/面板
paper|material|optional|穿孔卡/打印纸
brass|tool_material|optional|接插件
>> 电子计算机（电子管通用数字机）
## ENIAC 式电子管计算机耗电/发热巨大；首版不建模运算速度与存储容量。纸卡用于输入。

T0488
refined_silicon|material|core|高纯硅半导体材料
electricity|energy|core|冶炼/拉晶/加工电源
aluminum_metal|material|optional|电极/引线
copper_metal|material|optional|引线框架/导线
gold_metal|material|optional|键合/触点
plastic|material|optional|封装树脂
>> 晶体管
## 掺杂元素（硼、磷、砷等）与高纯气体未单列，属首版缺口；不建模器件参数。

T0489
aluminum_metal|material|core|机身蒙皮/机体
steel|material|common|起落架/发动机
alloying_element_ores|material|common|高温合金元素（需冶炼）
kerosene|energy|core|航空煤油
glass|material|optional|客舱窗
vulcanized_rubber|material|optional|轮胎/密封
copper_metal|material|optional|线束
>> 喷气式客机及民航服务
## 载客运营还需机场、空管、航油供应等系统条件（未单列资源）；首版不建模载客量/航程。

T0490
steel|material|core|集装箱箱体钢（耐候钢等）
paint|material|optional|防腐涂料
timber|material|optional|木地板
vulcanized_rubber|material|optional|门封胶条
coal|energy|optional|炼钢/轧制能源
>> 标准化钢制集装箱
## 标准规格（20/40英尺等）属制度/标准，不是资源；首版只列箱体材料。可反复使用但寿命未定。

T0491
>> 人工智能方法/软件系统
## 无直接物质资源投入；主要是数学、算法、数据与计算知识。运行需要计算机电力，但非该知识节点本身的物质原料。

T0492
refined_silicon|material|core|单晶硅晶圆
electricity|energy|core|晶圆制造/光刻/测试电源
aluminum_metal|material|common|金属化互连/引线
copper_metal|material|optional|互连线/封装
gold_metal|material|optional|键合丝/触点
plastic|material|common|环氧封装材料
glass|material|optional|光掩膜基板（石英玻璃）
>> 集成电路（芯片）
## 制造还需光刻胶、掺杂气体、超纯水、特种气体等（未单列，属不确定/缺口）；首版不建模制程节点与良率。

T0493
electricity|energy|core|带电/曝光/转印电源
paper|material|common|复印纸
steel|material|common|机架/感光鼓（铝基亦可）
copper_metal|material|common|线圈/电极
glass|material|optional|光学镜头/曝光灯
plastic|material|optional|外壳/绝缘
mineral_pigments|auxiliary|optional|碳粉/色粉（首版以矿物颜料近似）
>> 静电复印机及复印件
## 感光鼓用硒/非晶硅等（未单列）；首版不建模分辨率/速度。

T0494
copper_metal|material|common|铜缆/网络接口
glass|material|common|光纤（石英玻璃）
refined_silicon|material|common|路由器/交换芯片/终端
steel|material|common|机柜/塔架/铠装
electricity|energy|core|网络设备供电
plastic|material|optional|线缆绝缘/接头
aluminum_metal|material|optional|线缆屏蔽/结构件
>> 互联网（计算机互联网络）
## 互联网核心是通信协议与网络组织，也依赖大量物理设备；首版把基础设施材料列为common、电力为core，不建模流量/带宽。

T0495
refined_silicon|material|core|芯片/射频/存储
plastic|material|common|外壳/电路板基材
glass|material|common|屏幕玻璃
copper_metal|material|common|电路/天线/电池集流体
gold_metal|material|optional|触点/键合
electricity|energy|core|手机充电/运行
steel|material|optional|结构件/振动马达
>> 手机（蜂窝移动电话终端）
## 电池锂/钴/镍等关键矿产、稀土与显示材料未单列，属明确缺口；首版不建模电池容量。

T0496
refined_silicon|material|core|卫星/接收机电子芯片
steel|material|common|卫星结构/地面站
aluminum_metal|material|common|卫星/接收机轻结构
electricity|energy|core|卫星电源/地面接收供电
copper_metal|material|common|线缆/天线
gold_metal|material|optional|航天电子触点/镀层
plastic|material|optional|外壳/绝缘
>> 全球定位系统（卫星导航定位服务）
## 需要卫星星座、火箭发射与轨道频谱（关键投入未单列）；首版仅列电子/结构材料，不建模定位精度。

T0497
gold_metal|material|optional|金币/金本位储备
silver_metal|material|optional|银币/银本位
bronze|material|optional|青铜币
copper_metal|material|optional|铜币
paper|material|optional|纸币
ink|material|optional|纸币/票据印刷
steel|tool_material|optional|铸币模/冲头
>> 货币（交换媒介）
## 核心是信用/制度/共识，非某种材料；金属、纸墨均为可选载体（不同币制替代）。不硬指定核心资源。

T0498
>> 信用（赊账/借贷关系）
## 无直接物质资源投入；核心是信任、契约执行与制度条件。纸墨账本属于可选记录工具。

T0499
stone|material|optional|法典石碑
clay|material|optional|泥板法典
bronze|material|optional|青铜表/铭文
paper|material|optional|纸质法典
ink|material|optional|书写墨
timber|material|optional|木牍/告示牌
>> 成文法典
## 核心是法律知识与成文制度；材质载体可选，不指定核心。汉谟拉比法典以玄武岩石碑著名，但非唯一形态。

T0500
>> 抵押（担保借贷制度）
## 无直接物质资源投入；核心是产权/合同/法律执行。作为担保的田产财物不被消耗，故不作为资源投入列出。

T0501
gold_metal|material|optional|琥珀金/金币坯料
silver_metal|material|optional|银币坯料
bronze|material|optional|青铜币
copper_metal|material|optional|铜币
steel|tool_material|optional|铸币模/錾具
>> 硬币（打制/铸造货币）
## 核心是货币制度/信用与打制技术；币材随地区可选，不指定唯一核心资源。首版不细分纯度/成色。

T0502
paper|material|core|纸草纸/纸本馆藏
reeds_sedges|material|optional|莎草纸原料
ink|material|optional|抄写墨
clay|material|optional|泥板馆藏（替代载体）
stone|material|optional|馆舍石构
brick|material|optional|馆舍砖
timber|material|optional|书架/屋架
>> 图书馆（藏书、编目与阅览）
## 核心是馆藏、编目与学术制度；载体和建筑差异大。选址/管理知识未列。首版将纸本藏书写成 core，泥板/莎草纸作为替代可能降低适配。

T0503
bronze|material|common|青铜权/量器
brass|material|optional|黄铜砝码/尺
wrought_iron|material|optional|铁尺/铁权
timber|material|common|木尺/木斗
stone|material|optional|石权
glass|material|optional|玻璃量器（后期）
>> 统一度量衡标准器与制度
## 标准器材质因地制宜，无单一核心；核心是标准化制度、基准与检定。首版不建模误差等级。

T0504
>> 拍卖（公开竞价交易制度）
## 无直接物质资源投入；核心是交易规则、信息与市场组织。拍品本身不是投入。

T0505
brick|material|core|砖砌火道/支柱/墙体
stone|material|common|基础/墙石
clay|material|optional|土坯/陶管
concrete|material|optional|罗马混凝土
charcoal|energy|common|燃料（薪炭）
fuelwood|energy|common|木柴燃料
wrought_iron|material|optional|炉箅/金属件
lead_metal|material|optional|铅管（热水）
timber|tool_material|optional|施工木模/支架
>> 地暖系统（地板下火道/墙内烟道）
## 热效率低、需持续燃料和排烟；首版不建模温度/燃料消耗。罗马式集中供暖多服务公共浴室/富户。

T0506
stone|material|core|浴室石材
brick|material|common|砖
concrete|material|optional|混凝土
freshwater|material|core|浴池/清洁水
fuelwood|energy|core|供暖燃料
charcoal|energy|optional|替代燃料
lead_metal|material|optional|水管/铅衬
timber|material|optional|木构
glass|material|optional|玻璃窗
lime|material|optional|砂浆/粉刷
>> 公共浴场（沐浴、热水供暖与社交）
## 燃料与水消耗大；建筑体量/水温未建模。卫生与疾病传播未建模。

T0507
freshwater|material|common|灭火用水
leather|material|optional|水桶/消防水袋
timber|material|optional|梯/钩杆
bronze|material|optional|水枪/阀门
cloth|material|optional|绳索/湿毯
wrought_iron|tool_material|optional|钩/斧工具
>> 消防队（夜巡与灭火服务）
## 无核心物质；核心是常备组织、训练与工具。水不是唯一灭火剂。首版不建模火灾风险。

T0508
>> 罗马法（罗马法大全）
## 无直接物质资源投入；核心是法律知识、法学教育与制度编纂。纸墨是可选载体。

T0509
paper|material|common|试卷用纸
ink|material|common|答卷用墨
timber|tool_material|optional|考场号舍木料
stone|material|optional|贡院/考场石材
brick|material|optional|考场建筑
>> 科举考试制度（分科笔试选官）
## 核心是制度、知识、考官与科举流程；纸墨是考务耗材，不把儒家经典当资源。木砖石仅场景建筑可选。

T0510
paper|material|optional|汇兑凭证/飞钱券
ink|material|optional|券面书印
>> 飞钱（异地汇兑凭证）
## 核心是商人信用、联号与制度；纸墨只是凭证载体，不是核心物质。金属钱币质押属金融安排，不当作投入。

T0511
brick|material|optional|院舍砖墙
stone|material|optional|院舍石料
timber|material|optional|房舍/药柜
freshwater|material|common|清洁/煎药用水
cloth|material|optional|床单/绷带
medicinal_plants|material|optional|药物治疗
lime|material|optional|粉刷/消毒
charcoal|energy|optional|煎药/供暖
>> 医院（收治、分科诊治与教学）
## 核心是医学知识、有组织护理与院舍；建筑/耗材因规模差异大，均非唯一核心。首版不建模疗效。

T0512
paper|material|core|交子/纸币用纸
ink|material|core|印刷墨
timber|tool_material|optional|雕版木料
wrought_iron|tool_material|optional|印版/工具
silver_metal|material|optional|准备金银（价值储备）
copper_metal|material|optional|铜钱储备/辅币
>> 纸币（交子）
## 核心是信用与国家/商户发行制度；纸墨是券材，金属储备并非每套纸币必耗。首版不建模发行准备率。

T0513
>> 大学（博洛尼亚式师生自治高教组织）
## 无直接物质资源投入；核心是知识、教师、学生、学位资格与自治组织。校舍/纸墨不是特定必需原料。

T0514
>> 行会（手工业者自治组织）
## 无直接物质资源投入；核心是师徒制度、行规、质量与价格治理。特定行业的生产原料由各行业技术映射覆盖，不在此重复。

T0515
paper|material|optional|汇票
ink|material|optional|票据书写
>> 汇票（异地兑付票据）
## 核心是信用、商法、代理网络；纸墨是可选载体。首版不把作为保证的金属货币列为投入。

T0516
paper|material|optional|公证文书
ink|material|optional|文书书写
beeswax|material|optional|封蜡/印章
>> 公证（契约认证制度）
## 核心是公证人、法律程序与凭证公信力；纸墨与蜡为可选记录/封缄材料。

T0517
>> 海上保险（风险分摊契约）
## 无直接物质资源投入；核心是保险契约、精算/风险评估与信用制度。单据纸墨可选。

T0518
>> 商业银行（存款、贷款、汇兑组织）
## 无直接物质资源投入；核心是信用、资本、会计与金融制度。不把作为准备的金银/铜钱硬列为直接材料。

T0519
>> 专利制度（限期独占换技术公开）
## 无直接物质资源投入；核心是法律权利、审查组织与公开知识。纸墨文书可选。

T0520
paper|material|common|账簿
ink|material|common|记账墨
>> 复式簿记（借贷双重记账法）
## 核心是记账知识与方法；纸墨是记录耗材。首版不指定核心材料。

T0521
>> 济贫法（教区筹款救济制度）
## 无直接物质资源投入；核心是财政、教区组织与法定救济制度。不把被救济者的口粮自动算成技术投入。

T0522
>> 股份公司（可转让股份与有限责任制度）
## 无直接物质资源投入；核心是公司法、产权与资本市场制度。

T0523
paper|material|core|新闻纸/报纸用纸
ink|material|core|报纸印刷墨
timber|tool_material|optional|印刷机木料
steel|tool_material|optional|印刷机金属件
electricity|energy|optional|后期印刷/通信用电
>> 报纸（定期新闻出版物）
## 新闻内容/采编组织为核心知识条件；纸墨是消耗型物质投入。首版不建模发行量/广告。

T0524
>> 证券交易所（股票债券交易组织）
## 无直接物质资源投入；核心是市场规则、信用、信息与结算制度。纸墨单据可选。

T0525
paper|material|optional|报刊广告版面
ink|material|optional|印刷油墨
electricity|energy|optional|广播/电子广告用电
>> 广告（付费公开推广服务）
## 核心是媒体渠道、信息与商业信用；不指定核心材料。广告载体随媒体变化。

T0526
>> 中央银行（发钞、国库与最后贷款人制度）
## 无直接物质资源投入；核心是主权信用、货币与金融制度。纸币/黄金作为发行或储备不由本节点直接消耗。

T0527
>> 政府预算（年度公开收支计划）
## 无直接物质资源投入；核心是财政会计、公共治理与法律程序。纸墨可选。

T0528
>> 义务教育（强制适龄就学制度）
## 无直接物质资源投入；核心是公共教育制度、师资、知识与财政。纸墨/校舍为可选配套，未作核心。

T0529
>> 清算所（票据集中轧差清算组织）
## 无直接物质资源投入；核心是信用、支付清算规则与机构。票据纸墨可选。

T0530
>> 公制（米/千克等十进制统一计量制度）
## 无直接物质资源投入；核心是计量科学、协议与标准制度。铂铱合金公斤原器等实物基准可作为可选材料，但资源表未单列贵金属铂，暂不列。

T0531
>> 审计（独立核查公共账目制度）
## 无直接物质资源投入；核心是会计知识、独立审计权与行政制度。账簿纸墨可选。

T0532
>> 合作社（成员共有、民主管理、按交易分配）
## 无直接物质资源投入；核心是组织制度与法律/信用条件。经营商品原料由相应生产行业承担。

T0533
glass|material|optional|橱窗/采光
brick|material|optional|店楼砖墙
stone|material|optional|店楼石材
steel|material|optional|铁/钢结构
timber|material|optional|陈列柜/楼板
electricity|energy|optional|照明/电梯用电
>> 百货商店（分部门、明码标价的零售业态）
## 核心是零售组织、商品供应与管理制度；建筑材料与商品品类差异大，均标可选。首版不列具体在售商品。

T0534
>> 有限责任（股东以其出资为限承担债务）
## 无直接物质资源投入；核心是公司法与契约制度。

T0535
>> 分期付款（先得货、按期偿付）
## 无直接物质资源投入；核心是消费信用、合同法与收款组织。标的缝纫机等商品由相应制造技术另外映射。

T0536
paper|material|core|邮购商品目录/订单
ink|material|common|印刷油墨
>> 邮购（目录+邮递+汇款下单的零售）
## 核心是商品目录、邮政网络与信用/结算；纸墨是目录载体。运输车辆与燃料由邮运体系承担，不在此重复。

T0537
>> 商标制度（注册与专用权保护）
## 无直接物质资源投入；核心是法律权利、注册审查与市场信息。标识本身可无限复制，不视为消耗性资源。

T0538
>> 社会保障（养老/伤残强制社会保险）
## 无直接物质资源投入；核心是财政、保险精算与国家制度。不把支付给受益人的货物/服务当作该制度的技术原料。

T0539
stone|material|core|城墙石料
brick|material|common|砖
clay|material|common|夯土/土坯
lime|auxiliary|common|石灰砂浆/粉刷
wrought_iron|material|optional|城门铁件/铁钉
timber|tool_material|optional|脚手架/门楼木构
charcoal|energy|optional|烧砖/炼灰能源
>> 城墙（土石城防工事）
## 城墙材质有夯土、石砌、砖砌多传统；首版把 stone 设 core，clay/brick 为常见替代（若纯夯土城，stone 应降级）。防御性能未建模。

T0540
bronze|material|core|青铜剑体
charcoal|energy|common|熔铜/铸造加热
clay|tool_material|optional|陶范
stone|tool_material|optional|磨石
leather|auxiliary|optional|剑鞘/缠柄
plant_fiber|auxiliary|optional|绑缚
tin_metal|material|common|青铜合金配比（可归入青铜）
>> 青铜剑
## 青铜通常铜锡合金；首版直接给 bronze 成品料并保留锡为common（有重复计料风险，供后续分层处理）。硬度/锋利度未定。

T0541
leather|material|common|皮革甲片/皮甲
bronze|material|common|青铜甲片
steel|material|optional|钢制甲片/板甲
wrought_iron|material|optional|铁甲片
cloth|material|optional|内衬/软甲
plant_fiber|auxiliary|optional|缝线条带
>> 甲胄（皮/青铜/钢等护身装具）
## 多路径替代，不存在单一核心材料；按文明资源选择皮甲/青铜甲/板甲。首版把 leather/bronze 都设为 common，不合用时下游可只选一种；防护值未建模。

T0542
timber|material|core|弩臂/弩身木料
steel|material|common|钢制弩臂/箭头
plant_fiber|auxiliary|common|弓弦/弦索
bronze|material|optional|青铜弩臂/机件
wrought_iron|material|optional|扳机/铁件
leather|auxiliary|optional|握把/皮带
charcoal|energy|optional|锻铁/热处理
>> 十字弓（弩）
## 弩臂可由木、角、复合材或金属制成；首版资源只列木/钢/青铜近似，未单列角材（骨角可作替代）。射程/威力未建模。

T0543
wrought_iron|material|core|火门枪管/枪体
black_powder|material|core|发射药
bronze|material|optional|青铜枪管
timber|tool_material|optional|枪托/木柄
lead_metal|material|optional|铅弹
steel|tool_material|optional|钢制枪件
>> 火门枪（金属短管手持火器）
## 需点火孔与点火操作；早期多为铁管/青铜管，装药与炸膛风险未定量。

T0544
bronze|material|core|青铜炮身
black_powder|material|core|发射药
wrought_iron|material|common|熟铁/铁质炮身（替代）
charcoal|energy|common|铸造/锻造加热
stone|material|optional|石弹
lead_metal|material|optional|铅弹
timber|tool_material|optional|炮架
>> 火炮（管形火药武器）
## 铜/铁炮身与弹丸材质多样，首版把青铜设 core 而 wrought_iron common（铁炮更常见时需调整）。不建模射程/装药量。

T0545
wrought_iron|material|core|火绳枪枪管/机件
black_powder|material|core|发射药
lead_metal|material|common|铅制弹丸
timber|material|common|枪托/木柄
steel|tool_material|optional|钢制枪管
plant_fiber|auxiliary|optional|火绳（硝酸钾浸制麻绳）
brass|material|optional|引药盘/配件
charcoal|energy|optional|冶炼/加工
>> 火绳枪
## 火绳需硝酸钾处理，硝石/炭/硫可归黑火药上游；首版把黑火药成品作核心投入，自产分支从硝石 T0323 起。未建模可靠性。

T0546
stone|material|core|棱堡石砌
brick|material|common|砖砌墙体
clay|material|common|夯土/护坡
lime|auxiliary|common|砂浆
timber|tool_material|optional|施工支架/障碍物
wrought_iron|material|optional|栅栏/门件
>> 棱堡式星形要塞
## 低矮斜墙与交叉火力是军事工程学设计；土方工程巨大，未单列专门土方资源（可归 clay）。未建模防御力。

T0547
steel|material|core|刺刀刀刃
wrought_iron|material|common|铁制刀身（替代）
charcoal|energy|common|锻打/淬火加热
timber|material|optional|刀柄
brass|tool_material|optional|护手/套环
lubricant|auxiliary|optional|防锈/保养
>> 刺刀
## 可塞入枪口或套在枪管上；需与火枪配套。材料/刃型多样，首版统一为钢制近战刃。

T0548
wrought_iron|material|core|枪管/机件
flint|material|core|燧石击发件
black_powder|material|core|发射药
lead_metal|material|common|铅弹
timber|material|common|枪托/木柄
steel|tool_material|optional|钢制枪管/弹簧
brass|material|optional|引药盘/配件
>> 燧发枪（燧石撞钢片点火）
## 燧石可反复取火但会磨损；首版不建模磨损。更耐风雨但可靠率仍有限。

T0549
steel|material|core|耐压艇壳/骨架
wrought_iron|material|common|铁制壳体/压载
lead_metal|material|optional|铅压载
copper_metal|material|optional|管线/电气件
vulcanized_rubber|material|optional|密封
electricity|energy|optional|电池/电动机（后期）
gasoline|energy|optional|内燃机燃料（后期）
>> 潜艇（可潜航艇只）
## 早期靠划桨/手摇推进，后改机械/电池；首版不建模耐压深度/排水量。海水不是投入资源而是环境。

T0550
brass|material|core|黄铜弹壳
copper_metal|material|common|弹壳/弹头铜合金
lead_metal|material|common|弹头铅芯
black_powder|material|common|发射药（早期/替代）
steel|material|optional|钢弹壳
mercury_metal|material|optional|雷汞/火帽击发药
>> 金属定装弹（弹头+火药+火帽）
## 弹壳材料可铜、黄铜、钢；火帽/击发药化学未细分（雷汞含汞，剧毒）。无烟发射药（硝化纤维等）未单列资源，属缺口。

T0551
wrought_iron|material|core|铁甲/铁板船壳
steel|material|common|钢制装甲/构件
coal|energy|core|蒸汽机燃料
black_powder|material|common|舰炮发射药
timber|material|optional|甲板/内部木作
copper_metal|material|optional|管线/包铜底
lubricant|auxiliary|optional|机械润滑
>> 铁甲舰（蒸汽动力主炮军舰）
## 装甲舰需要蒸汽机、火炮等节点；首版不建模装甲厚度、航速。早期装甲用熟铁，后转钢。

T0552
steel|material|core|枪管/机匣/自动机机件
wrought_iron|material|common|铁制机件
lead_metal|material|common|弹头铅芯
brass|material|optional|弹壳
black_powder|material|optional|早期/替代发射药
lubricant|auxiliary|optional|自动机润滑
charcoal|energy|optional|冶炼/加工
>> 机枪（自动连发枪械）
## 马克沁以火药燃气后坐/能量自动装填；无烟火药/硝化纤维等未单列资源，首版不建模射速/弹链。

T0553
steel|material|core|毒气炮弹钢壳
salt|material|core|工业盐/食盐（NaCl，氯碱原料）
electricity|energy|common|电解/化工生产用电
black_powder|material|optional|炮弹发射/抛射药
sulfuric_acid|material|optional|化工酸/脱水剂
ammonia_synth|material|optional|含氮化工原料
coal_tar|material|optional|芳香族毒剂原料（如芥子气相关）
>> 化学毒气炮弹（氯气等化学战剂）
## 化学战剂（氯、光气、芥子气、路易氏剂等）未在资源表单列，只能用盐电解/煤焦油/酸氨等上游近似，属明确缺口；必须标为大规模杀伤性武器，不做使用细节或产出量化，不应在模拟中无警示使用。

T0554
uranium_ore|material|core|铀矿石（可裂变铀同位素来源）
electricity|energy|core|浓缩/生产用电
graphite|material|common|反应堆慢化剂/碳材料
steel|material|common|堆体/结构件
concrete|material|optional|屏蔽/厂房
aluminum_metal|material|optional|包壳/结构
lead_metal|material|optional|辐射屏蔽
nitric_acid|auxiliary|optional|化学处理/炸药
>> 核裂变装置（原子弹）
## 关键同位素分离、重水/石墨慢化、常规炸药透镜、冷却水等未定量单列；铀235/钚239生产路径差异大。巨型毁灭性武器，首版只作粗略上游映射，不作制造步骤或当量，需独立伦理/安全边界。

T0555
lime|material|core|灰泥基料（熟石灰）
sand|material|common|灰泥掺砂
mineral_pigments|material|core|矿物颜料（赭石/朱砂等）
freshwater|material|common|调浆/养护
timber|tool_material|optional|脚手架/画笔木柄
plant_fiber|auxiliary|optional|画具/纤维增强（草筋灰泥）
>> 灰泥壁画（灰泥+彩绘）
## 颜料还可来自植物/动物，首版仅用矿物颜料代表；铅白等有毒颜料未细分。洞窟/墙面载体未单列。

T0556
bone_antler|material|core|鹤类翅骨/禽骨（管状骨）
stone|tool_material|optional|钻孔用石钻
>> 贾湖骨笛
## 以鹤类翅骨钻孔而成，资源表骨角类为通用代理，未单列鹤类猎物；野生动物种群与完整长骨稀缺性未建模。属艺术/仪式乐器。

T0557
stone|material|core|小石块/石粒镶嵌料
glass|material|common|玻璃镶嵌片
lime|auxiliary|common|石灰基床/灰浆
sand|material|optional|砂浆掺料
mineral_pigments|material|optional|彩色石/着色
timber|tool_material|optional|施工木框/刮刀柄
>> 镶嵌画（马赛克）
## 以石块/玻璃片拼嵌图案；玻璃镶嵌为可选传统（首版 common）。石材颜色与切割加工未细分。

T0558
timber|material|core|木制风箱/外壳/音管木料
tin_metal|material|common|锡铅合金音管
lead_metal|material|common|铅锡合金音管
bronze|material|optional|青铜音管/机械件
brass|material|optional|五金/音管
leather|auxiliary|optional|风囊/皮制部件
freshwater|auxiliary|common|水压管风琴用水（水压稳定气压）
electricity|energy|optional|电动鼓风机电源（后期）
>> 管风琴（水力/气动键盘乐器）
## 管风琴音管常用铅锡合金；水压管风琴利用水压稳定气压。体积大、需专门场馆，耗人群维护未建模。材料以锡/铅 common，风箱皮革可选。

T0559
timber|material|optional|木制棋子/棋盘
bone_antler|material|optional|骨/牙制棋子
stone|material|optional|石棋子
mineral_pigments|material|optional|棋子彩绘/颜料
>> 国际象棋（规则与对弈）
## 无核心物质；核心是游戏规则、策略知识与棋具工艺。棋子/棋盘材料可选（木、骨、石等），不指定必需材料。

T0560
timber|tool_material|core|雕版木料
ink|material|core|印刷油墨
paper|material|common|版画用纸
steel|tool_material|optional|刻刀/钢针
copper_metal|material|optional|铜版（凹版/蚀刻）
limestone|material|optional|石版
>> 版画（木刻/铜蚀/石印等复本图像）
## 刻版/印版可反复印刷；不同版种的耗材不同，首版以木版木刻为主并把铜/石版作可选。

T0561
>> 五线谱记谱法（四线/五线谱）
## 无直接物质资源投入；核心是音乐符号与记谱知识。纸墨是可选载体。乐谱印刷见 T0564。

T0562
oilseed|material|core|亚麻籽等干性油油料
mineral_pigments|material|core|矿物颜料（白垩、赭石等）
cloth|material|common|亚麻/棉画布
timber|tool_material|optional|木板画板/画框
plant_fiber|auxiliary|optional|画布/画笔纤维
>> 油画
## 以亚麻籽油调合颜料；首版无“干性油”中间品资源，用 oilseed 近似（不确定/过粗）。颜料还可用动物/植物来源；油画层层罩染工艺知识未建模。

T0563
>> 线性透视法（单一消失点）
## 无直接物质资源投入；核心是几何/绘画透视知识。画布、灰泥墙面与颜料是可选应用载体，透视法本身不消耗材料。

T0564
paper|material|core|乐谱用纸
ink|material|core|印刷墨
lead_metal|material|optional|铅/锡制音乐活字
tin_metal|material|optional|音乐活字合金
brass|material|optional|金属活字/印刷机件
>> 印刷乐谱（音乐活字印刷）
## 三次压印法，需双面印、特殊音符活字；首版不建模排版错误/印次。可与活字印刷 T0435 共用合金材料。

T0565
stone|material|core|歌剧院石构
brick|material|common|砖砌
timber|material|common|舞台/楼座木构
lime|auxiliary|optional|砂浆
cloth|material|optional|幕布/道具/服装
glass|material|optional|窗/镜
electricity|energy|optional|照明/音响（后期）
paint|material|optional|舞台/建筑装饰
>> 商业歌剧院（公共售票演出场馆）
## 核心是建筑+演艺组织+票务商业模式；首版把 stone 设 core 但城市木构/砖木剧院也常见，应视为可选替代。乐谱、乐器等由其他节点映射。

T0566
timber|material|core|木制外壳/音板/琴键
steel|material|common|钢弦/销钉/击弦机件
wrought_iron|material|common|铸铁框架（现代钢琴）
brass|material|optional|踏瓣/连接件
leather|material|optional|槌毡/皮垫（用皮革近似）
bone_antler|material|optional|键面象牙/骨片（历史）
coal|energy|optional|冶炼/加工燃料
>> 钢琴（锤击弦键盘乐器）
## 音板用云杉等木材，弦用高碳钢，框架由木转铸铁；非钢琴专有中间品（毛毡）用皮革近似，属简化。调律/音准未建模。

T0567
leather|material|optional|早期皮质足球
vulcanized_rubber|material|optional|硫化橡胶球胆/球体
plant_fiber|material|optional|球线/网/缝线
pasture|condition|optional|足球场地草坪
>> 足球运动（统一规则的竞技）
## 核心是规则、俱乐部/赛事组织与社会文化条件；无核心物质投入。皮球/橡胶球/草场均非唯一或必需（首版皆 optional）。

@@MAPPING@@
"""

ROLES = {"material", "energy", "condition", "auxiliary", "tool_material"}
NECESSITIES = {"core", "common", "optional", "uncertain"}


def parse_mapping(text: str):
    blocks = {}
    cur_id = None
    cur = None

    def flush():
        nonlocal cur_id, cur
        if cur_id is not None:
            assert cur_id not in blocks, f"duplicate tech block {cur_id}"
            blocks[cur_id] = cur

    for raw in text.splitlines():
        line = raw.strip()
        if not line or line == "@@MAPPING@@":
            continue
        if re.fullmatch(r"T\d{4}", line):
            flush()
            cur_id = line
            cur = {"inputs": [], "outputs": [], "note": ""}
            continue
        assert cur is not None, f"text before tech id: {line[:60]}"
        if line.startswith(">> "):
            cur["outputs"] = [x.strip() for x in line[3:].split("；") if x.strip()]
        elif line.startswith("## "):
            cur["note"] = line[3:].strip()
        else:
            parts = line.split("|", 3)
            assert len(parts) == 4, f"{cur_id}: bad input line: {line}"
            key, role, nec, note = [p.strip() for p in parts]
            assert key in RES_BY_KEY, f"{cur_id}: unknown resource key {key}"
            assert role in ROLES, f"{cur_id}: bad role {role}"
            assert nec in NECESSITIES, f"{cur_id}: bad necessity {nec}"
            assert note, f"{cur_id}: empty note"
            cur["inputs"].append((key, role, nec, note))
    flush()
    return blocks


def write_jsonl(path: Path, rows):
    path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")


def main():
    techs = []
    for line in KNOWLEDGE.read_text(encoding="utf-8").splitlines():
        if line.strip():
            techs.append(json.loads(line))
    tech_by_id = {t["id"]: t for t in techs}
    blocks = parse_mapping(MAPPING_TEXT)

    missing = sorted(set(tech_by_id) - set(blocks))
    extra = sorted(set(blocks) - set(tech_by_id))
    assert not missing, f"missing mappings for {len(missing)} techs: {missing[:20]}"
    assert not extra, f"mapping blocks for unknown techs: {extra[:20]}"

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # resources.jsonl：不写内部 key 字段之外的东西；保留 key 方便下游（可选：也写入）
    res_rows = []
    for r in RESOURCES:
        row = {k: r[k] for k in (
            "id", "name", "category", "category_zh", "unit", "renewability",
            "renewal_note", "occurrence", "spatial_form", "world_hint", "notes")}
        row["schema_version"] = VERSION
        res_rows.append(row)
    write_jsonl(OUT_DIR / "resources.jsonl", res_rows)

    map_rows = []
    for t in techs:
        b = blocks[t["id"]]
        inputs = []
        for (key, role, nec, note) in b["inputs"]:
            r = RES_BY_KEY[key]
            inputs.append({
                "resource_id": r["id"],
                "resource_name": r["name"],
                "role": role,
                "necessity": nec,
                "note": note,
            })
        row = {
            "tech_id": t["id"],
            "tech_name": t["name"],
            "domain": t["domain"],
            "inputs": inputs,
            "outputs": b["outputs"],
            "note": b["note"],
            "has_direct_resource_inputs": len(inputs) > 0,
            "schema_version": VERSION,
        }
        map_rows.append(row)
    write_jsonl(OUT_DIR / "tech_resource_inputs.jsonl", map_rows)

    # 简单终端统计（正式报告由 validate_resources.py 生成）
    n_res = len(res_rows)
    n_tech = len(map_rows)
    with_in = sum(1 for r in map_rows if r["inputs"])
    empty = n_tech - with_in
    total_inputs = sum(len(r["inputs"]) for r in map_rows)
    cats = OrderedDict()
    for r in res_rows:
        cats[r["category"]] = cats.get(r["category"], 0) + 1
    print(f"resources={n_res} techs={n_tech} with_inputs={with_in} empty_inputs={empty} "
          f"total_inputs={total_inputs} avg_inputs={total_inputs / n_tech:.2f}")
    for k, v in cats.items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
