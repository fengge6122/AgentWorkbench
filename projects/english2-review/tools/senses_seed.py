# -*- coding: utf-8 -*-
"""义项模块的数据源（v1.13）。两条硬约束，由 build_senses.py 强制校验：

  1. 词必须在这 1199 个高频词里（`_build/out/wordbank.json`）——模块只做高频词；
  2. 每个义项必须至少挂一句真题句。所以这里的义项 label **必须逐字等于**
     `exam_sentences.json` 里出现过的 s 字段，否则构建直接报错，不允许「只有自造句」的义项。

写法：SEED[词] = (词性, 分组, 本义锚, [义项...])
  分组 kind： verb / noun / adj / logic（只决定列表分组与配色）
  义项 S(label, land, path, trig, note)
    label 真题里出现过的义项标签（可给多个别名，构建会把它们的句子都挂上）
    land  考场落词：这句翻译时该写进中文的那个词
    path  为什么：从本义走到这层意思的那一步
    trig  看到就定这个义（取真题句里的真实搭配 + 该义的高频搭配）
"""
from senses_util import S  # noqa: F401


SEED = {}

# ============================================================
# 第一批 40 词（按真题考频降序）：view … pressure
# ============================================================

SEED["view"] = ("v./n.", "verb", "视线投向某处 → 拿眼睛、拿想法去打量", [
    S("看待", "看待／评价", "本义：视线投过去，心里怎么打量这个人", ["view sb highly", "view ... as ..."]),
    S("观点", "看法／观点", "转喻：看过去的那个角度 = 看法本身", ["a shortsighted view", "in my view", "point of view"]),
])

SEED["power"] = ("n./v.", "noun", "能推动、能支配的那股力", [
    S("权力", "权力／权限", "转喻：能支配人的那股力 = 权力", ["hold power", "in power", "power over"]),
    S("动力", "动力", "本义：驱动机械的那股力", ["powered by", "power source"]),
    S("电力", "电力", "转喻：力 → 供上来的电", ["renewable power", "power supply", "solar power"]),
    S("力量", "力量／能力", "本义：能起作用的那种劲", ["the power to inspire", "great power"]),
])

SEED["issue"] = ("n./v.", "noun", "让东西出去 → 抛出来的东西", [
    S("问题", "问题／议题", "转喻：被抛到台面上的事 = 议题、问题", ["a critical issue", "raise an issue"]),
    S("发布", "发布／颁布", "本义：让东西出去 → 发出（声明、裁决）", ["issue a statement", "issued a ruling"]),
    S("期号", "一期／期号", "转喻：一次发出去的一批 = 一期", ["in an issue", "a special issue"]),
])

SEED["benefit"] = ("v./n.", "verb", "bene + fit：做好事 → 得到好处", [
    S("受益", "受益／惠及", "动词：落到好处；benefit the community = 让社区受益", ["benefit the community", "benefit from"]),
    S("好处", "好处／福利", "名词：好处本身，真题里常复数", ["all these benefits", "health benefits"]),
])

SEED["court"] = ("n./v.", "noun", "围起来的一块场地", [
    S("球场", "球场", "本义：围起来打球的那块地", ["tennis court", "basketball court"]),
    S("法院", "法院", "转喻：君主／法官所在的那个院子 = 审判的地方", ["the Supreme Court", "in court"]),
    S("宫廷", "宫廷／朝廷", "本义：君主身边的院子与那一圈人", ["court life", "at court"]),
])

SEED["effect"] = ("n./v.", "noun", "e + fect：做出来的那一下", [
    S("生效", "生效", "固定搭配 come into effect，不译「效果」", ["come into effect", "take effect"]),
    S("效果", "效果", "名词：做出来的结果", ["the effect is real", "have an effect"]),
    S("影响", "影响（常复数）", "转喻：结果往外波及 = 影响", ["the effects of", "side effects"]),
])

SEED["process"] = ("n./v.", "noun", "pro + cess：往前推的那一段", [
    S("过程", "过程", "名词：往前推的那一段路", ["in the process", "a process at work"]),
    S("处理", "处理／加工", "动词：把东西一步步往前推 = 加工处理", ["process data", "processing purchases"]),
])

SEED["focus"] = ("v./n.", "verb", "光学：光束聚到一点", [
    S("关注", "关注／侧重", "动词：把注意力对准某处", ["focus on", "focus attention on"]),
    S("集中", "集中", "本义：光束聚拢，focused more on = 更侧重", ["focused more on", "focus resources"]),
    S("焦点", "焦点／重点", "名词：聚到的那一点", ["the focus of", "intense focus on"]),
])

SEED["case"] = ("n.", "noun", "落下来的那件事（cas- 落）", [
    S("情况", "情况／在……情况下", "本义：落下来的具体一件事 = 情况", ["in the case of", "in this case"]),
    S("论点", "论点／论证", "转喻：法庭上摆出来的理由 = 立论（make the case）", ["make the case", "the case for"]),
    S("案件", "案件", "转喻：摆到法庭上的那件事", ["a case", "the case of"]),
    S("防护罩", "罩／外壳", "本义：装东西的箱子 → 护住它的壳", ["protective case", "phone case"]),
])

SEED["reduce"] = ("v.", "verb", "往回引 → 变小", [
    S("减少", "减少／削减", "本义：往回引，数量和程度都往下走", ["reduce costs", "reduce emissions"]),
    S("简化", "简化／归结为", "隐喻：把复杂的东西压小 = 归结为", ["reduce it to", "reduced to"]),
])

SEED["rate"] = ("n./v.", "noun", "按比例算出来的数", [
    S("比率", "率／比率", "本义：按比例算出的数（mortality rates 死亡率）", ["mortality rates", "at a rate of"]),
    S("评价", "评价／评级", "转喻：按标准给分 = 评价", ["rate sth highly", "highly rated"]),
])

SEED["community"] = ("n.", "noun", "共同生活的一群人", [
    S("社区", "社区／街区", "本义：住在同一片地方的人", ["the local community", "community support"]),
    S("界", "界／……界", "转喻：同一个圈子的人 = 界（business community 商界）", ["the business community", "the scientific community"]),
])

SEED["policy"] = ("n.", "noun", "治理用的章程", [
    S("政策", "政策", "本义：政府／机构定下的做法", ["government policy", "policies that evolve"]),
    S("保单", "保单／保障", "转喻：一纸承诺 = 保险单（insurance policy）", ["insurance policy", "insurance policies"]),
])

SEED["local"] = ("adj./n.", "adj", "loc- 地方 → 这个地方的", [
    S("本地", "当地的／本地的", "本义：属于这个地方的", ["local artists", "local authorities"]),
    S("当地人", "当地人", "转喻：加 the／复数 = 地方上的人", ["the locals", "local people"]),
])

SEED["measure"] = ("n./v.", "noun", "拿尺子量 → 量出来的东西", [
    S("措施", "措施", "转喻：用来对付问题的手段，像尺子量问题", ["take measures", "long-term measures"]),
    S("测量", "测量", "本义：拿尺子量", ["measure the pulse", "measure progress"]),
])

SEED["argue"] = ("v.", "verb", "讲理讲到某个结论", [
    S("主张认为", "主张／认为", "转喻：一路论证到某个结论 = 主张（argue that）", ["argue that", "argue for"]),
    S("争辩", "争辩／反驳", "本义：据理力争、跟人辩", ["argue against", "argue with"]),
])

SEED["demand"] = ("v./n.", "verb", "de + mand：下命令 → 一定要", [
    S("需求", "需求", "名词：要的人多 = 需求（in high demand）", ["in high demand", "demand for"]),
    S("要求", "需要／要求", "动词：非要不可，主语是物时译「需要」", ["demand energy", "demand that"]),
])

SEED["risk"] = ("v./n.", "verb", "把筹码押上去 → 可能吃的亏", [
    S("动词冒险", "冒……的风险", "动词：主动把东西押上去", ["risk losing", "risk confidential data"]),
    S("名词风险", "风险", "名词：可能吃的那份亏", ["a risk of", "at risk"]),
])

SEED["involve"] = ("v.", "verb", "in + volve：把东西卷进来", [
    S("涉及", "涉及／包含", "本义：把内容卷进来 = 涉及", ["involve a mix of", "involve"]),
    S("参与", "参与", "转喻：人卷进去 = 参与（be involved in）", ["be involved in", "get involved"]),
    S("卷入", "牵涉／卷入", "隐喻：卷进纠纷、对峙里", ["involved in a stand-off", "involve sb in"]),
])

SEED["concern"] = ("n./v.", "noun", "心里被抓住 → 挂心", [
    S("担忧", "担忧／问题", "名词：让人挂心的那件事", ["a concern", "cause for concern"]),
    S("关心", "关心／关注", "动词：挂心某人某事（be concerned about）", ["be concerned about", "concerned citizens"]),
    S("考量", "考量／关切", "转喻：牵动人心的事 = 决策时要考量的点", ["a prime concern", "of concern"]),
])

SEED["generation"] = ("n.", "noun", "生出来的一批", [
    S("世代", "一代人／子孙后代", "本义：同一批生出来的人", ["future generations", "younger generation"]),
    S("生成", "生成／产生", "本义：使之产生（技术语境）", ["AI generation", "power generation"]),
])

SEED["financial"] = ("adj.", "adj", "钱的事", [
    S("财政金融", "财政／财务的", "本义：跟钱有关的", ["financial pressure", "financial support"]),
    S("经济", "经济（效益）", "转喻：钱 → 经济上的好处", ["financial benefits", "financial gain"]),
])

SEED["individual"] = ("adj./n.", "adj", "不可再分的一个", [
    S("个人", "个人／个体", "名词：一个一个的人", ["individuals surveyed", "each individual"]),
    S("个别的", "单个的／个别的", "形容词：一个一个来的，不是整体", ["individual facts", "individual cases"]),
])

SEED["journal"] = ("n.", "noun", "按日／按期记的册子", [
    S("期刊", "期刊／杂志", "本义：按期出的学术册子", ["the journal Science", "academic journal"]),
    S("日记", "日记／日志", "本义：按日记事的册子", ["keep a journal", "an extensive journal"]),
])

SEED["decline"] = ("v./n.", "verb", "de + cline：往下斜", [
    S("下降", "下降／下滑", "本义：往下斜，数量走低", ["an overall decline", "decline in"]),
    S("拒绝", "拒绝／婉拒", "转喻：把请求推下去 = 婉拒", ["decline the request", "decline to"]),
])

SEED["major"] = ("adj./n.", "adj", "magn- 大 → 更大、更重要", [
    S("重大", "重大的／主要的", "比较级底子：大 → 重要", ["a major problem", "a major role"]),
    S("专业", "专业", "转喻：主修的科目 = 专业（major in）", ["your major", "major in"]),
])

SEED["average"] = ("adj./n./v.", "adj", "把数平摊", [
    S("平均", "平均；平均而言", "本义：把总数平摊", ["an average of", "on average"]),
    S("普通", "普通的／一般的", "转喻：处在平均线上 = 普通", ["the average woman", "an average day"]),
])

SEED["pressure"] = ("n./v.", "noun", "压上去的力", [
    S("压力", "压力", "本义：压在上面的力", ["financial pressure", "under pressure"]),
    S("施压", "施压／迫使", "动词：把力压上去 = 逼", ["pressure those officials", "pressure sb to"]),
])

SEED["tax"] = ("n./v.", "noun", "向公众收取的那份钱", [
    S("税", "税", "本义：政府收的钱", ["income tax", "a tax on"]),
    S("征税", "征税／耗费", "动词：抽走一份（也用于 tax one's patience）", ["tax the rich", "tax one's patience"]),
])

SEED["design"] = ("n./v.", "verb", "de + sign：画出记号 → 造出来", [
    S("设计", "设计", "本义：先画出记号再动手做", ["by design", "product design"]),
    S("旨在", "旨在／为……而设计", "转喻：设计的目的是 = 旨在（be designed to）", ["be designed to", "designed for"]),
])

SEED["approach"] = ("v./n.", "verb", "ad + proach：往近处靠", [
    S("接近", "接近／靠近", "本义：往近处走", ["approach the problem", "as winter approaches"]),
    S("方法", "方法／路径", "转喻：靠近问题的路 = 方法", ["a new approach", "an approach to"]),
    S("联系", "联系（找）", "转喻：靠近某人 = 去接触、去谈", ["approach sb about", "approached"]),
])

SEED["stress"] = ("n./v.", "noun", "拉紧的力", [
    S("压力", "压力／紧张", "本义：被拉紧的状态", ["under stress", "stress levels"]),
    S("强调", "强调", "隐喻：把力压在某一点上 = 强调", ["stress the importance", "stress that"]),
])

SEED["claim"] = ("v./n.", "verb", "喊出来 → 主张、索赔", [
    S("声称", "声称／声称拥有", "本义：喊出来 = 声称（未必为真）", ["claim that", "claim to be"]),
    S("要求", "索要／要求", "转喻：喊出来要东西 = 索赔、认领", ["claim benefits", "claim ownership"]),
])

SEED["evidence"] = ("n.", "noun", "看得见的东西 → 证据", [
    S("证据", "证据", "本义：能摆出来看的东西", ["evidence of", "hard evidence"]),
    S("证明", "证明／表明", "转喻：证据的作用 = 表明", ["evidence suggests", "be evidenced by"]),
])

SEED["intelligence"] = ("n.", "noun", "在中间挑拣出信息的能力", [
    S("智力", "智力／智能", "本义：理解与推理的能力", ["artificial intelligence", "high intelligence"]),
    S("情报", "情报", "转喻：挑拣出来的信息 = 情报", ["intelligence agency", "gather intelligence"]),
])

SEED["intellectual"] = ("adj./n.", "adj", "爱用脑子的", [
    S("智识的", "智识的／思想的", "本义：跟思考有关的", ["intellectual life", "intellectual property"]),
    S("知识分子", "知识分子", "转喻：加 the／复数 = 那批人", ["intellectuals", "the intellectual"]),
])

SEED["significant"] = ("adj.", "adj", "sign 记号 → 有分量的", [
    S("重要重大", "重要的／重大的", "本义：值得当记号标出来的", ["a significant role", "significant"]),
    S("显著", "显著的／明显不同", "统计学义：差异大到不是偶然", ["statistically significant", "significantly"]),
    S("数量可观", "相当多的／可观的", "转喻：大到值得一说 = 数量可观", ["a significant number", "significant amount"]),
])

SEED["define"] = ("v.", "verb", "画边界 → 定死", [
    S("定义", "定义／界定", "本义：把边界画出来", ["define ... as", "the definition"]),
    S("塑造", "塑造／决定", "转喻：边界定住 = 决定它长什么样", ["define who we are", "define the era"]),
    S("确定", "确定／明确", "转喻：把模糊的划清楚", ["clearly defined", "define the scope"]),
])

SEED["professional"] = ("adj./n.", "adj", "以之为职业的", [
    S("专业职业", "专业的／职业的", "本义：靠这个吃饭的", ["professional development", "professional"]),
    S("专业人士", "专业人士", "名词：那批靠这个吃饭的人", ["professionals", "health professionals"]),
])

SEED["fund"] = ("n./v.", "noun", "底子、本钱", [
    S("资金", "资金／基金", "本义：垫在底下的那笔钱", ["raise funds", "public funds"]),
    S("资助", "资助／提供资金", "动词：把钱垫上去 = 出资", ["fund research", "funded by"]),
])

SEED["gap"] = ("n.", "noun", "中间空出来的那道缝", [
    S("差距", "差距／鸿沟", "转喻：两边不对齐 = 差距（knowledge gap）", ["knowledge gap", "the gap between"]),
    S("空缺", "空缺／缺位", "本义：本该有东西却空着", ["fill the gap", "a gap in"]),
    S("间隔", "间隔／空档", "本义：两段之间的空", ["a gap of", "time gap"]),
    S("缺口", "缺口／漏洞", "隐喻：防线上没补上的地方", ["a gap in the market", "security gap"]),
])

SEED["image"] = ("n.", "noun", "照出来的那个样子", [
    S("形象", "形象／观感", "转喻：外面看到的样子 = 形象", ["public image", "brand image"]),
    S("图像", "图像／影像", "本义：照出来、画出来的图", ["text-to-image", "digital image"]),
])

SEED["quality"] = ("n./adj.", "noun", "是什么样的 → 好坏程度", [
    S("质量品质", "质量／品质", "本义：东西本身好坏的程度", ["high quality", "quality of life"]),
    S("优质的", "优质的／高档的", "形容词用法：质量好的", ["quality education", "quality goods"]),
])

SEED["site"] = ("n.", "noun", "占着的那块地方", [
    S("地点", "地点／场地", "本义：一块具体的地", ["construction site", "on site"]),
    S("网站", "网站", "转喻：网上的那块地 = 站点", ["web site", "the site"]),
])

SEED["access"] = ("n./v.", "verb", "ac + cess：走到跟前", [
    S("访问", "访问／进入", "本义：能走到跟前 = 能进得去", ["access the data", "access"]),
    S("获取", "获取／使用权", "转喻：能拿到 = 获取", ["access to", "gain access"]),
    S("进入", "进入／通道", "本义：进得去这件事本身", ["access road", "easy access"]),
])

SEED["base"] = ("n./v.", "noun", "垫在底下的那层", [
    S("基础", "基础／根基", "本义：底下的那一层", ["on the basis of", "base"]),
    S("基于", "以……为基础／基于", "动词：把东西搁在底下 = 基于（be based on）", ["be based on", "based"]),
    S("位于", "设在／位于", "转喻：把据点搁在某地 = 设在", ["be based in", "base camp"]),
])

SEED["gain"] = ("v./n.", "verb", "往自己这边多拿一点", [
    S("获得", "获得／取得", "本义：拿到手", ["gain access", "gain experience"]),
    S("收益", "收益／好处", "名词：拿到手的那部分", ["productivity gains", "gains"]),
    S("增长", "增长／增加", "本义：数量往上走", ["gain weight", "gain momentum"]),
])

SEED["loss"] = ("n.", "noun", "丢掉的那一下", [
    S("减轻", "减轻（loss 的动词原形 lose）", "lose + 抽象名词 = 摆脱、减轻（lose weight 减重）", ["lose weight", "weight loss"]),
    S("损失", "损失／亏损", "本义：丢掉了东西", ["job losses", "a loss of"]),
])

SEED["potential"] = ("adj./n.", "noun", "还没显出来的那份力", [
    S("潜力", "潜力／可能性", "名词：藏着、还没使出来的", ["reach one's potential", "potential for"]),
    S("潜在的", "潜在的／可能的", "形容词：还没发生但会发生的", ["potential customers", "potential risk"]),
])

SEED["simply"] = ("adv.", "adv", "simple 的副词：不加工地", [
    S("仅仅", "仅仅／只不过", "本义：不加任何东西 = 只是", ["simply because", "simply not"]),
    S("简单地", "简单地／干脆", "本义：用最简单的方式", ["put simply", "simply put"]),
])

SEED["account"] = ("n./v.", "noun", "算清楚的那本账", [
    S("占比例", "占（……比例）", "account for：算下来占多少", ["account for 40%", "account for"]),
    S("账户", "账户", "本义：记账的那一栏", ["bank account", "on account"]),
    S("解释说明", "解释／说明", "转喻：把账算给人听 = 解释（account for）", ["account for the difference", "account for"]),
    S("负责", "负责（be accountable）", "转喻：账算到你头上 = 你负责", ["be accountable for", "held to account"]),
    S("记载", "记载／记述", "本义：记进账里 = 记述", ["by all accounts", "an account of"]),
    S("考虑", "考虑（take account of）", "转喻：把这一项算进去 = 考量", ["take account of", "on account of"]),
])

SEED["limit"] = ("n./v.", "noun", "画一道线", [
    S("限度", "限度／极限", "本义：那条不能再越的线", ["the limit", "to the limit"]),
    S("有限的", "有限的", "形容词用法：被线框住 = 有限", ["limited resources", "limited"]),
    S("限制", "限制／限定", "动词：把线画上去", ["limit the use of", "limit"]),
])

SEED["official"] = ("adj./n.", "adj", "offic- 职务 → 职务上的", [
    S("官方的", "官方的／正式的", "本义：代表职务说话的", ["official statement", "official"]),
    S("官员", "官员／工作人员", "转喻：有职务的那个人", ["officials", "a senior official"]),
])

SEED["production"] = ("n.", "noun", "往前引出来的东西", [
    S("生产制作", "生产／制作", "本义：把东西做出来", ["film production", "production"]),
    S("产量", "产量", "转喻：做出来的总量", ["production has fallen", "oil production"]),
])

SEED["sign"] = ("n./v.", "noun", "做个记号", [
    S("标志迹象", "迹象／标志", "本义：能读出来的那个记号", ["a sign of", "warning signs"]),
    S("签署", "签署／签字", "动词：把名字当记号写下", ["sign a contract", "signed"]),
])

SEED["current"] = ("adj./n.", "adj", "cur- 跑 → 正在跑的", [
    S("当前的", "当前的／现行的", "本义：正在跑的这一段 = 现在", ["current situation", "current"]),
    S("水流", "水流／电流", "本义：跑着的那股水或电", ["ocean currents", "electric current"]),
])

SEED["labor"] = ("n./v.", "noun", "出力的那件事", [
    S("劳动", "劳动／劳作", "本义：出力干活", ["manual labor", "labor"]),
    S("劳动力", "劳动力／劳工", "转喻：出力的人 = 劳动力", ["labor force", "child labor"]),
])

SEED["material"] = ("n./adj.", "noun", "做东西用的那堆料", [
    S("材料", "材料／资料", "本义：做东西用的料（也指素材）", ["raw materials", "teaching materials"]),
    S("物质的", "物质的／实体的", "形容词：摸得着的", ["material wealth", "material world"]),
])

SEED["physical"] = ("adj.", "adj", "phy- 自然 → 身体与物质", [
    S("物质的", "物质的／实体的", "本义：看得见摸得着的", ["physical books", "physical world"]),
    S("物理治疗", "物理（疗法）", "固定说法：用物理手段而非药物", ["physical therapy", "physical"]),
    S("身体的", "身体的／体力的", "本义：肉身上的", ["physical activity", "physical health"]),
    S("物理的", "物理的", "学科义：physics 的形容词", ["physical laws", "physical science"]),
])

SEED["argument"] = ("n.", "noun", "讲理讲出来的那套", [
    S("论证", "论证／论据", "本义：一套讲得通的理由", ["a flawed argument", "the argument that"]),
    S("争论", "争论／争吵", "转喻：两边讲不到一起 = 争", ["an argument with", "heated argument"]),
])

SEED["executive"] = ("n./adj.", "noun", "ex + secute：负责执行的人", [
    S("高管", "高管／行政负责人", "转喻：负责执行的人 = 高管", ["chief executive", "executives"]),
    S("执行", "执行（的）", "本义：把决定做下去", ["executive power", "executive order"]),
    S("行政", "行政（的）", "转喻：执行的那条线 = 行政", ["executive branch", "executive"]),
])

SEED["figure"] = ("n./v.", "noun", "做出形状 → 形状、数字、人物", [
    S("数字", "数字／数据", "转喻：写出来的那个形状 = 数字", ["the figures show", "sales figures"]),
    S("修辞格", "修辞（格）／说法", "本义：造出来的说法形状（figure of speech）", ["figure of speech", "a figure"]),
    S("弄清楚", "弄清楚／认为", "动词：把形状拼出来 = 弄明白（figure out）", ["figure out", "figured"]),
    S("雕塑", "雕像／人像", "本义：做出的人形", ["a bronze figure", "figures"]),
    S("人物", "人物／名人", "转喻：有头有脸的那个人 = 人物", ["a public figure", "key figure"]),
])

SEED["promote"] = ("v.", "verb", "往前推 → 推上去", [
    S("促进推广", "促进／推广", "本义：把事往前推", ["promote gender equity", "promote"]),
    S("提拔", "提拔／晋升", "转喻：把人往上推 = 升职", ["be promoted to", "promotion"]),
])

SEED["tech"] = ("n.", "noun", "technology 的口语缩写", [
    S("技术", "技术／科技", "本义：technology 的简写", ["tech industry", "high tech"]),
    S("科技公司", "科技公司（集合用法）", "转喻：说 the techs = 那批科技公司", ["big tech", "tech companies"]),
])

SEED["desire"] = ("n./v.", "noun", "de + sire：向着星星 → 想要", [
    S("欲望", "欲望／渴望", "名词：想要的那个念头", ["a desire for", "desire"]),
    S("渴望", "渴望／想要", "动词：强烈地想要", ["desire to", "desired"]),
])

SEED["identify"] = ("v.", "verb", "ident- 同一个 → 认出是同一个", [
    S("确定", "确定／找出", "本义：认出、定位到", ["identify the cause", "identify"]),
    S("识别", "识别／辨认", "本义：认得出是哪一个", ["identify with", "identifiable"]),
])

SEED["reader"] = ("n.", "noun", "读的那个人／那台机器", [
    S("读卡器", "读卡器／读取器", "本义：把信息读出来的装置", ["card reader", "e-reader"]),
    S("读者", "读者", "本义：读书的那个人", ["readers", "the reader"]),
])

SEED["fashion"] = ("n./v.", "noun", "fac- 做 → 做出来的样子", [
    S("时尚", "时尚／流行样式", "转喻：当下做出来的那个样子", ["in fashion", "fashion industry"]),
    S("塑造", "塑造／做成", "动词：把东西做出形状（fashion sth from）", ["fashion a ... from", "fashioned"]),
])

SEED["justice"] = ("n.", "noun", "just 的抽象名词", [
    S("法官", "法官（美式，Mr./Ms. Justice）", "转喻：主持公道的那个职位 = 大法官", ["Justice Roberts", "the Justice"]),
    S("司法", "司法／审判", "本义：公道被执行的制度", ["justice system", "criminal justice"]),
    S("正义", "正义／公道", "本义：该得的得到", ["social justice", "do justice to"]),
])

SEED["structure"] = ("n./v.", "noun", "stru- 堆起来 → 搭起来的东西", [
    S("结构", "结构／构造", "本义：各部分怎么搭起来", ["social structure", "the structure of"]),
    S("建筑物", "建筑／构建物", "转喻：搭起来的实体", ["a stone structure", "structures"]),
])

SEED["aim"] = ("n./v.", "noun", "瞄准的那个点", [
    S("目标", "目标／目的", "本义：瞄准的点", ["the aim of", "aim"]),
    S("旨在", "旨在／针对", "动词：把目标定在 = 旨在（be aimed at）", ["be aimed at", "aim to"]),
])

SEED["available"] = ("adj.", "adj", "a + vail：能拿得出来的", [
    S("可获得", "可获得的／能用的", "本义：拿得出来给人用", ["available to", "readily available"]),
    S("有空的", "有空的（人）", "转喻：人拿得出来 = 有空", ["be available", "availability"]),
])

SEED["generally"] = ("adv.", "adv", "general 的副词：就整体说", [
    S("通常", "通常／一般地", "本义：一般情况下", ["generally speaking", "generally"]),
    S("总体上", "总体上／大体上", "本义：从整体上看", ["generally accepted", "generally"]),
])

SEED["medium"] = ("n./adj.", "noun", "中间那一档", [
    S("中期", "中期／中等的", "本义：处在中间的程度（medium- to long-term）", ["medium-term", "medium size"]),
    S("媒体", "媒体／媒介（复数 media）", "转喻：把信息带到中间的东西", ["the medium", "media"]),
])

SEED["contribute"] = ("v.", "verb", "con + tribute：一起往里交", [
    S("贡献", "贡献／捐", "本义：往公摊里交一份", ["contribute to", "contribute money"]),
    S("促成", "促成／是……的原因之一", "转喻：交进去的那一份起了作用（contribute to）", ["contribute to the decline", "contributing factor"]),
])

SEED["further"] = ("adv./adj./v.", "adv", "far 的比较级：更往前", [
    S("进一步", "进一步／更多地", "本义：再往前一步", ["further research", "further"]),
    S("更远", "更远的／再往前", "本义：距离上更远", ["further away", "further afield"]),
])

SEED["graduate"] = ("v./n./adj.", "verb", "gradus 台阶 → 走完台阶", [
    S("毕业", "毕业", "本义：一级级走完 = 毕业", ["graduate from", "graduated"]),
    S("研究生", "研究生", "名词：已经上了更高一级台阶的人（美式）", ["graduate students", "a graduate"]),
    S("毕业生", "毕业生", "名词：刚走完台阶的人", ["college graduates", "graduates"]),
])

SEED["patent"] = ("n./v./adj.", "noun", "公开换独占的那张纸", [
    S("专利", "专利", "本义：政府给的那份独占权", ["patent law", "a patent"]),
    S("获专利", "取得专利／申请专利", "动词：去拿这份权", ["patented", "patent an invention"]),
])

SEED["profit"] = ("n./v.", "noun", "往前做出成果", [
    S("利润", "利润／盈利", "本义：收进去比花出去多", ["make a profit", "profits"]),
    S("获利", "获利／得益于", "动词：从中得利（profit from）", ["profit from", "profited"]),
])

SEED["advance"] = ("v./n./adj.", "verb", "ante 往前 → 走到前面", [
    S("进步发展", "进步／发展", "本义：往前走", ["advance in", "advances"]),
    S("提出接近", "提出（想法）／走近", "转喻：把方案往前递 = 提出；人往前走 = 靠近", ["advance a theory", "advance on"]),
    S("推进促进", "推进／促进", "本义：把事往前推", ["advance the cause", "advance"]),
    S("提前预付", "提前／预付", "转喻：把时间或钱往前挪", ["in advance", "advance payment"]),
])

SEED["apply"] = ("v.", "verb", "ad + ply：贴上去", [
    S("施加", "施加／运用", "本义：把力贴上去", ["apply pressure", "apply the rules"]),
    S("应用", "应用／适用", "转喻：把规则贴到场合上", ["apply to", "apply the method"]),
    S("申请", "申请", "转喻：把请求递上去", ["apply for", "applicants"]),
])

SEED["authority"] = ("n.", "noun", "author 的抽象：说话算数的那份权", [
    S("权力机构", "当局／主管机构", "转喻：有权的那个机构（the authorities）", ["local authorities", "the authorities"]),
    S("权力", "权力／权限", "本义：说话算数的资格", ["have the authority to", "authority over"]),
    S("权威", "权威／专家", "转喻：说得最算数的人或书", ["an authority on", "authoritative"]),
])

SEED["moral"] = ("adj./n.", "adj", "mores 风俗 → 该不该", [
    S("寓意", "寓意／道德教训", "名词：故事要你记住的那条理", ["the moral of", "a moral"]),
    S("道德的", "道德的／道义上的", "形容词：该不该的问题", ["moral standards", "moral duty"]),
])

SEED["network"] = ("n./v.", "noun", "net + work：织起来的网", [
    S("网络", "网络", "本义：织成的一片", ["rail network", "social network"]),
    S("联网的", "联网的／网络的", "形容词用法：接进网里的", ["networked", "network security"]),
])

SEED["commission"] = ("n./v.", "noun", "com + miss：托付出去", [
    S("委托", "委托／委托制作", "本义：把事情托给别人做", ["commission a study", "commissioned"]),
    S("委员会", "委员会", "转喻：受托的那批人", ["the commission", "a commission"]),
])

SEED["earn"] = ("v.", "verb", "干活换来的", [
    S("赚得", "赚得／挣得", "本义：干活换钱", ["earn money", "earnings"]),
    S("赢得", "赢得／获得", "转喻：凭本事换来（尊重、名声）", ["earn respect", "earned"]),
    S("招致", "招致／惹来", "转喻：换来的是坏东西（earn a reputation）", ["earn a reputation", "earned criticism"]),
])

SEED["overall"] = ("adj./adv.", "adj", "over + all：盖过全部", [
    S("总体的", "总体的／全面的", "本义：把全部盖在一起看", ["overall decline", "overall"]),
    S("总体而言", "总体而言／总的来说", "副词：总的算下来", ["overall, ...", "overall"]),
])

SEED["struggle"] = ("v./n.", "verb", "使劲挣扎", [
    S("挣扎奋斗", "挣扎／艰难应对", "本义：使足劲还动不了", ["struggle with", "struggling"]),
    S("斗争", "斗争／争斗", "转喻：跟人较劲", ["struggle for", "power struggle"]),
])

SEED["complex"] = ("adj./n.", "adj", "com + plex：缠在一起", [
    S("复杂", "复杂的", "本义：缠在一起理不清", ["complex problem", "increasingly complex"]),
    S("建筑群", "建筑群／综合体", "转喻：连成一片的建筑（shopping complex）", ["shopping complex", "a complex"]),
])

SEED["conduct"] = ("v./n.", "verb", "con + duct：带着往前走", [
    S("进行", "进行／开展", "本义：带着一件事往前走 = 开展", ["conduct research", "conduct a survey"]),
    S("行为", "行为／举止", "名词：一个人带出来的样子", ["code of conduct", "conduct"]),
    S("管理", "管理／指挥", "转喻：带着人走 = 指挥", ["conduct the orchestra", "conducted"]),
])

SEED["content"] = ("n./adj.", "noun", "con + tent：装住的东西", [
    S("内容", "内容／目录", "本义：里面装的东西", ["the content of", "content"]),
    S("满足的", "满足的／甘愿的", "形容词：心里装满了 = 满足（be content with）", ["be content with", "content"]),
])

SEED["due"] = ("adj./n.", "adj", "欠着的、该给的", [
    S("由于", "由于／因为（due to）", "转喻：归因于 = 由于", ["due to", "due largely to"]),
    S("应有的", "应有的／适当的", "本义：该给的那份", ["due process", "with due care"]),
    S("预期", "预期／到期", "转喻：到点该来的 = 预计（be due to）", ["be due to arrive", "due date"]),
])

SEED["intend"] = ("v.", "verb", "in + tend：把心思伸向", [
    S("打算", "打算／意图", "本义：心里朝那个方向伸", ["intend to", "intended"]),
    S("预期", "意在／为……而设", "转喻：设计时就想让它这样（be intended to）", ["be intended to", "intended for"]),
])

SEED["maintain"] = ("v.", "verb", "main + tain：用手一直握着", [
    S("维持", "维持／保持", "本义：一直握着不让它掉", ["maintain standards", "maintain"]),
    S("主张", "主张／坚持说", "转喻：一直咬住这个说法 = 主张", ["maintain that", "maintained"]),
])

SEED["range"] = ("n./v.", "noun", "排成一行的那一段", [
    S("范围变动", "范围／在……之间变动", "名词：从头到尾那一段；动词：在这一段里动", ["a range of", "range from ... to"]),
    S("范围", "范围／射程", "本义：够得着的那一段", ["within range", "range"]),
])

SEED["shift"] = ("v./n.", "verb", "把东西挪一格", [
    S("改变", "改变／转变", "本义：整体挪了位置 = 转向", ["shift the focus", "a shift in"]),
    S("变速", "换挡／变速", "本义：齿轮挪一格", ["gear shift", "shift"]),
    S("转移", "转移／转嫁", "转喻：把负担挪到别处", ["shift the burden", "shift costs"]),
])

SEED["amount"] = ("n./v.", "noun", "往上堆到多少", [
    S("数量金额", "数量／金额", "本义：堆起来的总量", ["a large amount of", "the amount"]),
    S("等于", "等于／相当于（amount to）", "转喻：加起来就等于", ["amount to", "amounts to"]),
])

SEED["balance"] = ("n./v.", "noun", "两边挂着的那杆秤", [
    S("平衡", "平衡／权衡", "本义：两边一样重", ["a delicate balance", "balance"]),
    S("余额", "余额／结余", "转喻：账上还剩的那部分", ["bank balance", "balance"]),
])

SEED["feature"] = ("n./v.", "noun", "做出来的形状 → 突出的那一点", [
    S("以…为特色", "以……为特色／主打", "动词：把某样东西突出出来", ["feature ...", "be featured"]),
    S("特点", "特点／特征", "本义：脸上突出的那一点", ["a key feature", "features"]),
    S("专题", "专题／特写", "转喻：专门做出来的一篇", ["a feature on", "feature article"]),
    S("刊登", "刊登／收录", "转喻：把它摆出来给人看", ["featured in", "feature"]),
])

SEED["performance"] = ("n.", "noun", "perform 的抽象：做出来的那场", [
    S("性能", "性能／表现（物）", "转喻：机器做出来的水平", ["performance of the engine", "high performance"]),
    S("表现", "表现／业绩", "本义：做出来的成绩", ["academic performance", "performance"]),
    S("表演", "表演／演出", "本义：当众做一场", ["a live performance", "performances"]),
])

SEED["preserve"] = ("v./n.", "verb", "pre + serve：提前护住", [
    S("保存", "保存／保留", "本义：护住不让坏", ["preserve the artifacts", "preserved"]),
    S("保护", "保护／维护", "本义：护住不让变", ["preserve the environment", "preserve"]),
    S("专属", "专属于／保留给", "转喻：护住只给某些人（be preserved for）", ["preserved for", "preserve"]),
    S("保持", "保持／维持", "转喻：护住原样 = 保持", ["preserve the status quo", "preserve"]),
])

SEED["type"] = ("n./v.", "noun", "打出来的那个样子", [
    S("类型", "类型／种类", "转喻：同一模子出来的 = 一类", ["a type of", "types"]),
    S("输入", "打字／输入", "本义：往键盘上敲", ["type in", "typed"]),
])

SEED["employment"] = ("n.", "noun", "employ 的抽象：被用起来", [
    S("就业工作", "就业／工作", "本义：有活干这件事", ["employment opportunities", "full employment"]),
    S("雇佣", "雇佣／使用", "本义：把人用起来", ["terms of employment", "employment contract"]),
])

SEED["humanity"] = ("n.", "noun", "human 的抽象", [
    S("人类", "人类（全体）", "本义：所有人合起来", ["all humanity", "crime against humanity"]),
    S("人性", "人性／人道", "本义：人该有的那部分", ["common humanity", "humanity"]),
    S("人文学科", "人文学科", "转喻：研究人的那批学科（humanities）", ["the humanities", "humanities"]),
])

SEED["landscape"] = ("n.", "noun", "land + scape：一片地的样子", [
    S("格局", "格局／局面", "隐喻：把局势看成一片地形 = 格局", ["the political landscape", "landscape"]),
    S("区域", "区域／领域", "转喻：一片地的范围", ["in the landscape", "landscape"]),
    S("风景", "风景／景观", "本义：眼睛看到的那片地", ["a beautiful landscape", "landscapes"]),
])

SEED["link"] = ("n./v.", "noun", "把两样东西扣起来", [
    S("联系", "联系／关联", "转喻：扣在一起的关系", ["a link between", "link"]),
    S("连接", "连接／链接", "本义：扣上、接上", ["link to", "linked"]),
])

SEED["status"] = ("n.", "noun", "站的位置", [
    S("状态", "状态／状况", "本义：此刻站在什么位置", ["the status of", "status"]),
    S("地位", "地位／身份", "转喻：在人群里站的位置", ["social status", "status symbol"]),
])

SEED["target"] = ("n./v.", "noun", "射出去对准的那个", [
    S("目标", "目标／对象", "本义：对准的那个靶", ["a target of", "target"]),
    S("瞄准", "瞄准／把……定为对象", "动词：把靶子对准", ["target sb", "targeted"]),
])

SEED["union"] = ("n.", "noun", "un- 一 → 合成一个", [
    S("联盟", "联盟／联合会", "转喻：合成一个的组织（labor union 工会）", ["labor union", "the union"]),
    S("结合", "结合／联合", "本义：两样并成一样", ["the union of", "union"]),
])

SEED["academic"] = ("adj./n.", "adj", "academy 的形容词", [
    S("学者", "学者／大学教师", "名词：在学院里做研究的人", ["academics", "an academic"]),
    S("学术的", "学术的／学业的", "本义：跟学院研究有关的", ["academic performance", "academic"]),
])

SEED["giant"] = ("n./adj.", "noun", "巨人", [
    S("巨头", "巨头／大公司", "转喻：行业里的巨人 = 巨头", ["tech giants", "a giant"]),
    S("巨大的", "巨大的", "形容词：个头大", ["a giant step", "giant"]),
])

SEED["regulation"] = ("n.", "noun", "regulate 的抽象：定规矩", [
    S("法规", "法规／规章", "本义：定下来的规矩", ["government regulation", "regulations"]),
    S("监管", "监管／管理", "转喻：按规矩管起来", ["regulation of", "regulatory"]),
])

SEED["specific"] = ("adj./n.", "adj", "species 那一类 → 具体到那一类", [
    S("具体特定", "具体的／特定的", "本义：明确指到某一个", ["a specific ...", "specific"]),
    S("细节", "细节／具体情况", "名词复数：具体的那几条", ["specifics", "specifics of"]),
])

SEED["appeal"] = ("v./n.", "verb", "ad + peal：往那边推 → 求、吸", [
    S("呼吁", "呼吁／请求", "本义：向人喊话求助", ["appeal to sb to", "an appeal"]),
    S("吸引", "吸引／有吸引力", "转喻：把人往这边拉 = 吸引（appeal to）", ["appeal to young people", "appealing"]),
    S("上诉", "上诉", "转喻：往上告", ["appeal the ruling", "appeal"]),
])

SEED["association"] = ("n.", "noun", "associate 的抽象", [
    S("协会", "协会／社团", "转喻：联在一起的那批人", ["the association", "trade association"]),
    S("关联", "关联／联系", "本义：两样被联起来", ["in association with", "association between"]),
])

SEED["criticism"] = ("n.", "noun", "critic 的抽象：挑出来评", [
    S("批评", "批评／指责", "本义：挑出毛病", ["come under criticism", "criticism of"]),
    S("评论", "评论／评析", "本义：评析本身", ["literary criticism", "criticism"]),
])

SEED["establish"] = ("v.", "verb", "stabil- 站稳 → 立起来", [
    S("建立", "建立／创立", "本义：让它站稳", ["establish a fund", "established in"]),
    S("确定", "确定／证实", "转喻：把事实立住 = 确认", ["establish the facts", "established"]),
    S("已确立", "已确立的／公认的", "过去分词作定语：已经站住的", ["established practice", "well established"]),
])

SEED["judge"] = ("v./n.", "verb", "判断是非的那个人／那件事", [
    S("判断", "判断／评判", "本义：做出是非结论", ["judge by", "judging from"]),
    S("法官", "法官", "转喻：有资格判的那个人", ["the judge", "judges"]),
])

SEED["particular"] = ("adj./n.", "adj", "part 那一小份 → 特定的", [
    S("尤其", "尤其／特别是（in particular）", "固定说法：把那一份挑出来", ["in particular", "particularly"]),
    S("特定", "特定的／某一个", "本义：单指那一份", ["a particular case", "particular"]),
])

SEED["peer"] = ("n./v.", "noun", "站得一样高的人", [
    S("同龄同伴", "同龄人／同行", "本义：跟你一般高的人", ["peer pressure", "peers"]),
    S("凝视", "凝视／端详", "本义：凑近细看（同音另一义）", ["peer at", "peered"]),
])

SEED["positive"] = ("adj.", "adj", "posit 放定 → 明确、向上", [
    S("积极", "积极的／正面的", "本义：往好的一面", ["positive attitude", "positive"]),
    S("正的", "正的／阳性的", "本义：测试结果为「有」", ["test positive", "positive result"]),
    S("有益健康", "有益的／良性的", "转喻：往好处走 = 有益", ["positive effects", "positive"]),
])

SEED["publication"] = ("n.", "noun", "public 的抽象：公开出去", [
    S("出版物", "出版物／刊物", "转喻：公开出去的那件东西", ["a publication", "publications"]),
    S("出版发表", "出版／发表", "本义：公开出去这件事", ["publication of", "publication"]),
])

SEED["associate"] = ("v./n./adj.", "verb", "ad + soci：结成一伙", [
    S("副职", "副的（职衔）", "转喻：搭在一起的那一位 = 副手", ["associate professor", "associate director"]),
    S("关联", "关联／联想", "本义：把两样联到一起", ["be associated with", "associate A with B"]),
    S("同事", "同事／伙伴", "转喻：结成一伙的人", ["business associates", "an associate"]),
])

SEED["capacity"] = ("n.", "noun", "能装多少", [
    S("容量", "容量／容纳量", "本义：装得下多少", ["seating capacity", "capacity"]),
    S("能力", "能力／产能", "转喻：能做多少 = 能力", ["capacity to", "at full capacity"]),
])

SEED["critical"] = ("adj.", "adj", "crisis 的形容词：到了分岔口", [
    S("关键", "关键的／至关重要的", "本义：到了成败分岔口", ["a critical role", "critical"]),
    S("批判", "批判的／挑剔的", "转喻：往坏处挑 = 批判", ["critical thinking", "critical of"]),
])

SEED["purchase"] = ("v./n.", "verb", "pur + chase：一路追着买", [
    S("购买", "购买", "本义：花钱拿到手", ["purchase ...", "purchasing"]),
    S("购得物", "购得的东西／购买行为", "名词：买回来的那件", ["a purchase", "purchases"]),
])

SEED["reward"] = ("n./v.", "noun", "回过来给的那份", [
    S("奖励", "奖励／报酬", "本义：做了给的那份", ["a reward for", "rewards"]),
    S("回报", "回报／收益", "转喻：投入换回来的", ["financial rewards", "reward"]),
    S("有益的", "值得的／有回报的", "形容词：rewarding = 有回报的", ["a rewarding job", "rewarding"]),
])

SEED["ban"] = ("v./n.", "verb", "公开宣布不许", [
    S("禁止", "禁止／禁用", "本义：下令不许", ["ban ... from", "banned"]),
    S("禁令", "禁令", "名词：那道不许的令", ["a ban on", "lift the ban"]),
])

SEED["emerge"] = ("v.", "verb", "e + merge：从水里冒出来", [
    S("出现", "出现／浮现", "本义：从看不见到看见", ["emerge from", "emerging"]),
    S("新兴的", "新兴的／刚出现的", "分词作定语：才冒出来的", ["emerging markets", "emerging"]),
])

SEED["mass"] = ("n./adj.", "noun", "堆成一大团", [
    S("大众", "大众／群众（the mass of）", "转喻：一大团的人 = 大众", ["mass media", "the masses"]),
    S("群体", "一团／群体", "本义：堆在一起的一团", ["a mass of", "masses"]),
    S("大量", "大量／大批", "本义：数量堆得大", ["a mass of data", "mass production"]),
    S("质量", "质量（物理）", "本义：物质的量（mass）", ["body mass", "mass"]),
])

SEED["reflect"] = ("v.", "verb", "re + flect：折回去", [
    S("反映", "反映／体现", "隐喻：像镜子折回来 = 反映", ["reflect the reality", "reflected in"]),
    S("反思", "反思／仔细想", "转喻：想法折回自己 = 反思", ["reflect on", "reflection"]),
])

SEED["remove"] = ("v.", "verb", "re + move：挪开", [
    S("移除", "移除／去掉", "本义：把它挪走", ["remove ... from", "removed"]),
    S("远离", "远离／脱离", "转喻：人挪开 = 远离", ["remove oneself from", "removed from"]),
])

SEED["signal"] = ("n./v.", "noun", "发出去的记号", [
    S("表明", "表明／标志", "动词：发出一个记号 = 表明", ["signal a change", "signals"]),
    S("信号", "信号／标志", "名词：那个记号本身", ["a signal that", "signal"]),
])

SEED["statement"] = ("n.", "noun", "state 的抽象：摆出来的话", [
    S("声明陈述", "声明／陈述", "本义：正式摆出来的话", ["issue a statement", "a statement"]),
    S("报表", "报表／结算单", "转喻：把钱摆出来的那张纸", ["bank statement", "financial statement"]),
])

SEED["tip"] = ("n./v.", "noun", "尖的那一头", [
    S("小费", "小费", "本义：额外给的一点", ["leave a tip", "tips"]),
    S("建议", "建议／窍门", "转喻：点一下的那句话 = 窍门", ["tips on", "a tip"]),
    S("尖端", "尖端／顶端", "本义：最尖的那头", ["the tip of", "tips"]),
])

SEED["beauty"] = ("n.", "noun", "beau- 好 → 好看", [
    S("美丽", "美／美丽", "本义：好看这件事", ["beauty standards", "beauty"]),
    S("美容", "美容／美妆", "转喻：让人变好看的行当", ["beauty industry", "beauty products"]),
])

SEED["character"] = ("n.", "noun", "刻出来的记号 → 特征、角色", [
    S("角色", "角色／人物", "转喻：故事里刻出来的那个人", ["a character in", "characters"]),
    S("特性", "特征／性质", "本义：刻上去的那个记号", ["the character of", "characteristics"]),
    S("性格", "性格／品格", "转喻：人身上刻着的那些", ["strong character", "character"]),
    S("字符", "字符／字", "本义：写出来的那个记号", ["Chinese characters", "characters"]),
])

SEED["conclude"] = ("v.", "verb", "con + clude：关上门", [
    S("结束", "结束／收尾", "本义：把事关起来", ["conclude with", "concluded"]),
    S("得出结论", "得出结论／推断", "转喻：关门前那一下 = 定论", ["conclude that", "conclusion"]),
])

SEED["construction"] = ("n.", "noun", "construct 的抽象", [
    S("建设", "建设／施工", "本义：搭起来的过程", ["under construction", "construction"]),
    S("建筑", "建筑物", "转喻：搭出来的那个东西", ["a construction", "constructions"]),
    S("构造", "构造／结构", "转喻：怎么搭起来的", ["social construction", "construction of"]),
])

SEED["failure"] = ("n.", "noun", "fail 的抽象：没做成", [
    S("失败", "失败", "本义：没做成", ["a failure", "failure"]),
    S("故障", "故障／失灵", "转喻：机器没做成 = 失灵", ["engine failure", "power failure"]),
])

SEED["favor"] = ("n./v.", "noun", "偏爱的那一边", [
    S("支持", "支持／赞成（in favor of）", "本义：站到那一边", ["in favor of", "favor"]),
    S("偏爱", "偏爱／厚待", "本义：往那一边偏", ["favor one over", "favored"]),
    S("好处", "好处／恩惠", "转喻：偏向你 = 给你好处（do sb a favor）", ["do a favor", "a favor"]),
])

SEED["recognize"] = ("v.", "verb", "re + cognize：再认出来", [
    S("认知", "认识到／意识到", "本义：认出来这件事为真", ["recognize that", "recognized"]),
    S("认可", "认可／承认", "转喻：认它的资格", ["recognize the state", "recognition"]),
    S("辨认", "辨认／认出", "本义：眼睛认出来", ["recognize sb", "recognizable"]),
    S("确认", "确认／承认（事实）", "转喻：把事认下来", ["recognized as", "recognize"]),
])

SEED["select"] = ("v./adj.", "verb", "se + lect：挑出来", [
    S("精选的", "精选的／挑选出来的", "分词作定语：被挑出来的那批", ["a select group", "selected"]),
    S("选择", "选择／挑选", "本义：从一堆里挑", ["select from", "select"]),
])

SEED["threaten"] = ("v.", "verb", "threat 的动词：把危险亮出来", [
    S("威胁", "威胁／扬言", "本义：把危险摆到对方面前", ["threaten to", "threatened"]),
    S("有危险", "危及／使面临危险", "转喻：危险落到某物上", ["threaten the ...", "be threatened"]),
])

SEED["track"] = ("n./v.", "noun", "走过留下的那道痕", [
    S("轨道", "轨道／跑道", "本义：车走过的道", ["fast track", "on track"]),
    S("小径", "小路／路径", "转喻：走出来的那条路", ["a track through", "tracks"]),
    S("追踪", "追踪／跟踪", "动词：顺着痕去找", ["track the progress", "tracking"]),
    S("痕迹", "痕迹／踪迹", "本义：留下的印子", ["tracks", "track record"]),
])

SEED["assume"] = ("v.", "verb", "ad + sume：拿过来", [
    S("假定", "假定／以为", "本义：先拿过来当真的", ["assume that", "assumption"]),
    S("承担", "承担／就任", "转喻：把责任拿到自己身上", ["assume responsibility", "assume office"]),
    S("呈现", "呈现／显出", "转喻：拿上那个样子 = 呈现", ["assume a shape", "assumed"]),
])

SEED["commercial"] = ("adj./n.", "adj", "commerce 的形容词", [
    S("商业的", "商业的／商业化的", "本义：以买卖为目的", ["commercial use", "commercial"]),
    S("广告", "广告（电视/广播）", "转喻：插在节目里的买卖 = 广告", ["a commercial", "commercials"]),
])

SEED["function"] = ("n./v.", "noun", "该起的那份作用", [
    S("功能", "功能／作用", "本义：它是干什么用的", ["the function of", "functions"]),
    S("运作", "运转／运作", "动词：机器照常跑", ["function properly", "functioning"]),
    S("结果", "随……而变（function of）", "数学义：一个量随另一个量变", ["a function of", "function"]),
])

SEED["illustrate"] = ("v.", "verb", "lustr- 光 → 照亮", [
    S("作插图", "配图／插图", "本义：给文字配上图", ["illustrated book", "illustrations"]),
    S("说明", "说明／表明", "转喻：用图把道理照亮 = 说明", ["illustrate that", "illustrate the point"]),
])

SEED["net"] = ("adj./n./v.", "adj", "网 → 去掉该去的以后剩下的", [
    S("净", "净的／纯的", "本义：扣掉该扣的剩下", ["net zero", "net profit"]),
    S("网络", "网络／网", "本义：网本身", ["the net", "network"]),
    S("网", "网／网兜", "本义：打鱼那张网", ["a net", "safety net"]),
    S("连接", "联网／联结", "动词：把点连成网", ["networking", "networked"]),
])

SEED["ruling"] = ("n./adj.", "noun", "rule 的分词：判下来的那一句", [
    S("裁决", "裁决／裁定", "名词：法院定下来的那一句", ["a ruling in", "issue a ruling"]),
    S("执政的", "执政的／当权的", "形容词：正在管事的", ["the ruling party", "ruling"]),
])

SEED["style"] = ("n.", "noun", "stilus 笔 → 下笔的样子", [
    S("风格方式", "风格／方式", "本义：做事下笔的样子", ["a style of", "style"]),
    S("时尚", "时尚／款式", "转喻：当下时兴的样子", ["in style", "style"]),
])

SEED["advocate"] = ("v./n.", "verb", "ad + voc：替人说话", [
    S("倡导者", "倡导者／支持者", "名词：替它说话的人", ["an advocate for", "advocates"]),
    S("倡导", "倡导／主张", "动词：公开替它说话", ["advocate for", "advocates doing"]),
])

SEED["application"] = ("n.", "noun", "apply 的抽象", [
    S("应用", "应用／运用", "本义：把规则贴到场合上", ["application of", "practical application"]),
    S("申请", "申请／申请书", "转喻：把请求递上去", ["an application for", "applications"]),
])

SEED["charge"] = ("v./n.", "verb", "往车上装 → 装了东西、装了责任", [
    S("费用", "费用／收费", "转喻：装上东西要付的价", ["a charge for", "charges"]),
    S("负责", "负责／掌管（in charge of）", "隐喻：责任装在你身上 = 你负责", ["in charge of", "take charge"]),
    S("冲锋", "冲锋／猛冲", "本义：像车一样冲上去", ["charge at", "charged"]),
    S("指控", "指控／控告", "隐喻：把罪责装到某人头上", ["charge sb with", "charged"]),
])

SEED["expression"] = ("n.", "noun", "express 的抽象：压出来", [
    S("表达", "表达／表述", "本义：把里面的挤出来", ["an expression of", "freedom of expression"]),
    S("表情", "表情／神情", "转喻：脸上挤出来的样子", ["facial expression", "expressions"]),
])

SEED["stock"] = ("n./v./adj.", "noun", "一堆存货", [
    S("股票", "股票／股份", "转喻：把公司切成份来存 = 股票", ["stock market", "stocks"]),
    S("高汤", "高汤／原汤", "本义：熬出来的底子", ["chicken stock", "stock"]),
    S("库存", "库存／存货", "本义：堆在仓库里的", ["in stock", "out of stock"]),
])

SEED["variety"] = ("n.", "noun", "vary 的抽象：变出多种", [
    S("种类", "种类／品种", "转喻：变出来的那几种", ["a variety of", "varieties"]),
    S("多样", "多样性／多种多样", "本义：变化本身", ["variety of", "variety"]),
    S("变体", "变体／变种", "转喻：同一个东西变出来的一支", ["a variety of the species", "varieties"]),
])

SEED["artificial"] = ("adj.", "adj", "arti + ficial：做出来的，不是长出来的", [
    S("人工人造", "人工的／人造的", "本义：人造出来的", ["artificial intelligence", "artificial light"]),
    S("人工智能", "人工智能（artificial intelligence）", "固定缩略：AI 的全称里的那个词", ["artificial intelligence", "AI"]),
    S("虚假不自然", "虚假的／做作的", "转喻：不是自然长出来的 = 假", ["artificial smile", "artificial"]),
])

SEED["demonstrate"] = ("v.", "verb", "de + monstrate：摆出来给人看", [
    S("展示", "展示／演示", "本义：摆出来给人看", ["demonstrate how", "demonstrated"]),
    S("证明", "证明／表明", "转喻：摆出来的东西证明了 = 表明", ["demonstrate that", "demonstrates"]),
])

# ============================================================
# 第二批：逻辑词补上 + 考频 16–21 段
# ============================================================

SEED["otherwise"] = ("adv.", "logic", "other + wise：在别的方面／别的情况下", [
    S(["否则", "并非如此"], "否则／不然",
      "反面假设：如果不这样，后面那个结果就会出现", ["句首 + 逗号", "前句是建议或要求", "与 must／should 同现"]),
    S(["其他方面", "原本"], "原本／除此以外",
      "例外保留：撇开这一处缺陷，其余部分仍然成立",
      ["直接修饰形容词", "neat／green／quiet 等属性词", "前文刚说过一处缺陷"],
      note="中文没有单词刚好对应这个「标记」，只能译成「原本／本来」，不是它多了一个义项"),
])

SEED["determine"] = ("v.", "verb", "de + termine：把边界钉死", [
    S("决定", "决定／取决于", "本义：把边界钉住 → 事情由它钉下来", ["determine when and how", "determine the outcome"]),
    S("确定", "确定／查明", "转喻：把事实钉清楚 = 查明", ["determine the goal", "determine whether"]),
])

SEED["impose"] = ("v.", "verb", "im + pose：压上去", [
    S("强制施加", "强加／带来（负担）", "本义：把东西压到别人身上", ["impose a burden", "impose on"]),
    S("征收", "征收／推行（税、规定）", "转喻：把税压到对方头上", ["impose a tax on", "impose a ban"]),
])

SEED["regular"] = ("adj.", "adj", "regula 尺子 → 按规矩来的", [
    S("常规普通", "常规的／普通的", "本义：照规矩走的 = 常规", ["the regular line", "regular customers"]),
    S("定期规律", "定期的／规律的", "本义：按规矩的间隔重复", ["regular checkups", "on a regular basis"]),
    S("整齐", "整齐的／匀称的", "转喻：排得像尺子量过 = 齐", ["regular teeth", "a regular shape"]),
])

SEED["senior"] = ("adj./n.", "adj", "sen- 老 → 年资更长的", [
    S("高年级生", "毕业班学生／高三学生", "转喻：年资最长的学生 = 毕业班", ["high school seniors", "a senior"]),
    S("高级资深", "高级的／资深的", "本义：年资更长、位置更高", ["senior strategist", "senior vice president"]),
    S("年长的", "年长的／老年的", "本义：年纪更大的", ["senior moments", "senior citizens"]),
])

SEED["staff"] = ("n./v.", "noun", "拄着的那根杖 → 撑起机构的人", [
    S("员工", "员工／员工团队", "转喻：撑起这个机构的那批人", ["a member of staff", "staff members"]),
    S("配备人员", "配备人员／由……担任工作人员", "动词：把人配上去", ["staffed by volunteers", "fully staffed"]),
])

SEED["broad"] = ("adj.", "adj", "宽", [
    S("广泛", "广泛的／大范围的", "本义：宽度大 → 覆盖面广", ["broad rights", "a broad range of"]),
    S("宽阔", "宽阔的", "本义：物理上宽", ["a broad dome", "broad shoulders"]),
])

SEED["campaign"] = ("n./v.", "noun", "田野上的行军 → 一场接一场地打", [
    S("运动活动", "宣传活动／活动", "转喻：一场接一场地推 = 运动", ["a branding campaign", "an advertising campaign"]),
    S("发起运动", "发起运动／竞选", "动词：下场去推", ["campaign for", "campaigned to"]),
])

SEED["chief"] = ("adj./n.", "adj", "头", [
    S("首席", "首席／最高（职衔）", "本义：头 = 最高的那一个", ["chief executive", "chief editor"]),
    S("主要", "主要的／首要的", "转喻：排在头位 = 主要", ["the chief reason", "chief concern"]),
    S("主管", "主管／负责人", "转喻：一个部门的那颗头", ["deputy chiefs", "a chief"]),
])

SEED["ideal"] = ("adj./n.", "adj", "idea 的形容词：照心里的样子", [
    S("理想完美", "理想的／最合适的", "本义：符合心里那个最好的样子", ["the ideal state", "ideal conditions"]),
    S("理想", "理想／追求的目标", "名词：心里那个最好的样子", ["an ideal", "ideals"]),
])

SEED["movement"] = ("n.", "noun", "move 的抽象：往一个方向动", [
    S("趋势", "趋势／动向", "转喻：整体往一个方向动 = 趋势", ["this movement has faded", "a movement toward"]),
    S("运动", "运动（社会／政治）", "转喻：一群人往一处动", ["a social movement", "the movement"]),
    S("乐章", "乐章", "本义：音乐往前走的一段", ["the last movement", "the second movement"]),
])

SEED["origin"] = ("n.", "noun", "oriri 升起 → 从哪儿来", [
    S("出身", "出身／血统", "转喻：人是从哪儿来的", ["national origin", "of humble origin"]),
    S("起源", "起源／原产地", "本义：东西从哪儿起来", ["countries of origin", "the origin of"]),
])

SEED["pain"] = ("n.", "noun", "疼", [
    S("疼痛", "疼痛", "本义：身上的疼", ["chest pain", "pain relief"]),
    S("努力", "费力／尽力（at pains to）", "转喻：疼 → 使足劲去做", ["at pains to", "take pains"]),
])

SEED["scale"] = ("n./v.", "noun", "阶梯 → 刻度、量程", [
    S("缩减", "缩减／缩小（scale back）", "转喻：把刻度往下调 = 削减", ["scale back", "scale down"]),
    S("秤具", "秤／体重秤", "本义：带刻度的称量工具", ["on the scale", "a kitchen scale"]),
    S("等级标准", "等级／标度", "本义：刻度上的一格", ["the attractiveness scale", "on a scale of"]),
    S("规模", "规模／范围", "转喻：刻度的量程 = 规模", ["on the scale that", "a large scale"]),
])

SEED["tough"] = ("adj.", "adj", "硬", [
    S("艰难的", "艰难的／难对付的", "本义：硬得咬不动 → 难", ["tougher to distinguish", "a tough time"]),
    S("强硬的", "强硬的／严厉的", "转喻：态度硬", ["a tough line", "tough rules"]),
])

SEED["wrong"] = ("adj./v.", "adj", "歪的", [
    S("错误", "错的／有问题的", "本义：歪了 = 不对", ["what is wrong", "go wrong"]),
    S("不公对待", "委屈／不公对待（wrong sb）", "转喻：把歪的加在别人身上", ["feel wronged", "wrong sb"]),
])

SEED["detail"] = ("n./v.", "noun", "de + tail：切碎 → 细处", [
    S("细节", "细节", "本义：切碎的小块", ["in detail", "the details"]),
    S("详述", "详述／详细说明", "动词：把小块一块块摆出来", ["detailing", "detail the plan"]),
])

SEED["engage"] = ("v.", "verb", "en + gage：把东西扣上", [
    S("参与", "参与／投入（engage in）", "本义：把自己扣进去", ["engage in", "engage with"]),
    S("吸引", "吸引／调动（兴趣）", "转喻：把对方的注意力扣住", ["engage the public", "engaging"]),
    S("聘用", "聘用／雇用", "转喻：把人扣到岗位上", ["engage reviewers", "engaged as"]),
])

SEED["estimate"] = ("v./n.", "verb", "估", [
    S("估计", "据估计／估算", "本义：给出一个大概的数", ["it is estimated that", "estimated"]),
    S("估价", "估价／预算报价", "名词：报出去的那个数", ["fresh estimates", "cost estimates"]),
])

SEED["handle"] = ("v./n.", "verb", "hand 的手柄 → 手里握着", [
    S("处理", "处理／应对", "转喻：握在手里办 = 处理", ["handle the problem", "handle it"]),
    S("把手", "把手／柄", "本义：手抓的那一处", ["the handle", "door handle"]),
])

# ============================================================
# 第三批：考频 17–19 段
# ============================================================

SEED["option"] = ("n.", "noun", "可以挑的那一条", [
    S("选择", "选择／选项", "本义：摆出来让你挑的那一条", ["the best option", "an option"]),
    S("期权", "期权（金融）", "转喻：到期才决定要不要买 = 选择权", ["stock options", "options"]),
])

SEED["original"] = ("adj./n.", "adj", "从源头那儿来的那一个", [
    S("原初的", "最初的／原先的", "本义：最早那一版", ["the original domestication", "original"]),
    S("原件", "原件／真迹", "转喻：最早那一件东西本身", ["the originals", "an original"]),
])

SEED["perceive"] = ("v.", "verb", "per + ceive：抓过来 → 感知", [
    S("认为", "认为／被视为", "转喻：别人怎么看你 = 你被看成什么人", ["how we are perceived", "perceived as"]),
    S("感知", "察觉／感知", "本义：抓取到（看／听／觉得）", ["perceived shortcomings", "perceive a change"]),
])

SEED["perform"] = ("v.", "verb", "per + form：把形式给出来", [
    S("表演", "表演／演出", "本义：在人前做出来", ["be performed out loud", "perform"]),
    S("表现", "表现／业绩", "转喻：做事做出来的水平", ["poorly performing", "performance"]),
    S("执行", "执行／履行（职责）", "转喻：把该做的做出来 = 履行", ["perform its duties", "performed"]),
])

SEED["secure"] = ("adj./v.", "adj", "se + cure：不用愁", [
    S("安全的", "稳定的／可靠的（secure supply）", "本义：不用发愁、不会断的", ["a secure supply", "secure"]),
    S("获得", "拿到／争取到", "动词：把它抓到手", ["secure more profit", "secured"]),
])

SEED["survive"] = ("v.", "verb", "sur + vive：活过头", [
    S("存活", "活下来／存活", "本义：活过去了", ["species that won't survive", "survive"]),
    S("现存的", "现存／留存下来（的）", "转喻：活到今天的 = 现存的", ["the best surviving example", "surviving"]),
])

SEED["amateur"] = ("adj./n.", "adj", "ama + teur：因为爱才做", [
    S("业余的", "业余的／爱好者的", "本义：因为喜欢才做，不靠它吃饭", ["amateur photographer", "amateur"]),
    S("业余者", "业余者／爱好者", "名词：那批不为钱做的人", ["organizations of amateurs", "amateurs"]),
])

SEED["being"] = ("n.", "noun", "be 的分词：正在存在的那个", [
    S("生物个体", "生灵／同类（fellow beings）", "转喻：活着的那个 = 生灵", ["fellow beings", "a human being"]),
    S("存在", "存在／生存", "本义：活着这件事本身", ["a way of being", "being"]),
])

SEED["collection"] = ("n.", "noun", "col + lect：收到一起", [
    S("收集", "收集／采集", "本义：把东西收拢起来这个动作", ["sample collection", "data collection"]),
    S("收藏品", "藏品／特藏", "转喻：收拢起来的那批东西", ["special collections", "a collection"]),
    S("一群", "一群／一批（a collection of）", "转喻：人也被收成一堆 = 一群", ["a collection of geniuses", "a collection of"]),
])

SEED["creation"] = ("n.", "noun", "create 的抽象", [
    S("创造", "创造／创作", "本义：从没有到有这件事", ["at the time of creation", "creation"]),
    S("创造物", "创作／作品", "转喻：造出来的那个东西", ["creations and experiences", "creations"]),
])

SEED["former"] = ("adj./n.", "adj", "fore 前面那一个", [
    S("以前的", "以前的／前任的", "本义：时间上在前面的", ["former health ministers", "former"]),
    S("前者", "前者", "转喻：前面提到的那个（对 latter）", ["the former", "the former becomes ..."]),
])

SEED["fully"] = ("adv.", "adv", "full 的副词：装满地", [
    S("完全地", "完全地／彻底", "本义：一点不剩", ["fully understand", "fully"]),
    S("充分地", "充分地／全面地", "本义：该有的都有", ["spell out fully", "fully"]),
])

SEED["influential"] = ("adj./n.", "adj", "influence 的形容词", [
    S("有影响力者", "有影响力的人（the influential）", "转喻：形容词当名词 = 那批人", ["the initial influential", "the influential"]),
    S("有影响力", "有影响力的", "本义：能带动别人", ["influential figures", "influential"]),
])

SEED["occur"] = ("v.", "verb", "ob + cur：跑到跟前", [
    S("发生出现", "发生／出现", "本义：跑到眼前来了", ["occurs when", "occur"]),
    S("想到", "想到（occur to sb）", "转喻：念头跑到某人脑子里", ["it never occurred to me", "occur to"]),
])

SEED["procedure"] = ("n.", "noun", "pro + cedure：往前走的步骤", [
    S("手术", "手术／医疗操作", "转喻：一整套按步骤做的医疗动作", ["a cosmetic procedure", "procedure"]),
    S("程序", "程序／手续", "本义：按步骤走的那套流程", ["dismissal procedures", "procedure"]),
])

SEED["blame"] = ("v./n.", "verb", "blas- 说坏话 → 归罪", [
    S("责备", "责备／归咎于", "本义：把错说到某人头上", ["concentrate the blame on", "blame"]),
    S("责任", "责任／过错", "名词：该背的那份错", ["some blame belongs to", "the blame"]),
])

SEED["concerned"] = ("adj.", "adj", "concern 的分词：被这事抓住心的", [
    S("担忧", "担心的／担忧的", "本义：心里被这件事占着", ["concerned about climate change", "concerned"]),
    S("相关", "相关的／有关各方（all concerned）", "转喻：被牵涉进来的 = 相关的", ["all concerned", "the parties concerned"]),
    S("关心", "关心／关注（concerned with）", "本义：把心思放在某处", ["concerned with moral questions", "concerned"]),
])

SEED["liberal"] = ("adj.", "adj", "liber 自由 → 放得开", [
    S("自由", "自由的／自由派的", "本义：不受拘束（Liberal Democrats 自民党）", ["the Liberal Democrats", "liberal"]),
    S("通识", "通识的／人文的（liberal arts）", "转喻：放开来学各种学问 = 通识", ["liberal education", "liberal arts"]),
])


def sanity():
    """开发自检：词数、义项数、有没有重复词。"""
    n = len(SEED)
    s = sum(len(v[3]) for v in SEED.values())
    print("seed: %d 词 / %d 义项" % (n, s))


if __name__ == "__main__":
    sanity()
