# -*- coding: utf-8 -*-
"""义项模块的手工数据源（v1.12 首批 35 词）。

字段约定：
  pos    词性（显示用）
  kind   verb / noun / adj / logic —— 决定练习分组与卡片配色
  root   本义锚：这个词的「身体感」，一句话、可画出来
  senses 义项列表：
    label  词典/系统标签（可多个别名，用于和 exam_sentences 的 s 字段对齐）
    land   考场落词：中文该写什么（这才是学生要记住的）
    path   延伸路径：为什么会长出这个意思
    trig   搭配触发：看到这些搭配，就锁定这个义项
    eg     补充例证 [[英文, 中文], ...]（真题句没有时兜底，保证每个义项都有语境）
    note   可选：易错提醒

真题句不写在这里，由 build_senses.py 按 label 自动挂载。
"""

SEED = {
  # ---------------- 逻辑连接词 ----------------
  "otherwise": {
    "pos": "adv.", "kind": "logic", "root": "other + wise：在别的方面 / 别的情况下",
    "senses": [
      {"label": ["否则", "并非如此"], "land": "否则／不然",
       "path": "反面假设：如果不这样，后面那个结果就会出现",
       "trig": ["句首 + 逗号", "前句是建议或要求", "与 must / should / need 同现"],
       "eg": [["You must leave now, otherwise you will miss the train.",
               "你必须现在走，否则就赶不上火车了。"]]},
      {"label": ["其他方面", "原本"], "land": "原本／除此以外",
       "path": "例外保留：撇开这一处缺陷，其余部分仍然成立",
       "trig": ["直接修饰形容词", "neat / green / quiet / peaceful 等属性词", "前文刚说过一处缺陷"],
       "eg": [["...through otherwise neat green spaces",
               "……穿过原本整洁的绿地"],
              ["an otherwise perfect plan", "一个原本完美的计划"]],
       "note": "中文没有单词对应这个「标记」，只能译成「原本／本来」，不是它多了一个义项"}
    ]},

  "rather": {
    "pos": "adv.", "kind": "logic", "root": "rather = 更愿意、更确切地说（比较级的老底子）",
    "senses": [
      {"label": ["相当", "颇"], "land": "相当／颇为",
       "path": "程度加强：比预期更……",
       "trig": ["rather + 形容词", "rather a + 名词", "与 good / large / difficult 同现"],
       "eg": [["The results were rather disappointing.", "结果相当令人失望。"]]},
      {"label": ["而不是"], "land": "而不是",
       "path": "选择对比：rather than = 而不是（前后两项对立）",
       "trig": ["rather than", "A rather than B", "句中出现两个对立项"],
       "eg": [["They chose to wait rather than act.", "他们选择等待而不是行动。"]]},
      {"label": ["相反", "而是"], "land": "恰恰相反／而是",
       "path": "修正前句：不是 A，而是 B（or rather = 更准确地说）",
       "trig": ["or rather", "would rather", "前句被否定后转折"],
       "eg": [["He is not a teacher, but rather a researcher.", "他不是老师，而是研究者。"]]}
    ]},

  "indeed": {
    "pos": "adv.", "kind": "logic", "root": "in + deed：在事实里、在行动上",
    "senses": [
      {"label": ["确实", "的确"], "land": "确实／的确",
       "path": "对上文确认并加强",
       "trig": ["句首或句中", "very + adj. + indeed", "与前句同向"],
       "eg": [["The problem is indeed serious.", "这个问题确实严重。"]]},
      {"label": ["实际上", "其实"], "land": "实际上／其实",
       "path": "递进一层：不仅如此，而且事实上更进一步",
       "trig": ["句首 + 逗号", "后接更具体或更极端的信息"],
       "eg": [["Indeed, the situation may be worse than we thought.",
               "实际上，情况可能比我们想的更糟。"]]}
    ]},

  # ---------------- 动词 ----------------
  "lift": {
    "pos": "v.", "kind": "verb", "root": "施加向上的力，使某物离开原来的位置",
    "senses": [
      {"label": ["举起", "抬起", "提升"], "land": "举起／抬起",
       "path": "物理动作本身",
       "trig": ["weight", "lid", "hand", "box", "arm"],
       "eg": [["He lifted the box onto the shelf.", "他把箱子举到架子上。"]]},
      {"label": ["解除", "取消"], "land": "解除／取消／放宽",
       "path": "隐喻：管控 = 压在上面的重物，把重物移走 = 解除",
       "trig": ["ban", "control", "restriction", "sanction", "state of emergency"],
       "eg": [["The government lifted its control over prices.",
               "政府放宽了对价格的管制。"],
              ["They lifted the ban on imports.", "他们取消了进口禁令。"]],
       "note": "宾语是抽象的限制类名词时，几乎一定是「解除」，不是「举起」"},
      {"label": ["提高"], "land": "提高（水平、价格）",
       "path": "隐喻：上 = 多 / 好",
       "trig": ["price", "rate", "standard", "morale", "output"],
       "eg": [["The policy lifted millions out of poverty.", "这项政策让数百万人脱贫。"]]},
      {"label": ["剽窃"], "land": "剽窃／照搬",
       "path": "隐喻：把别人的东西拿走，当成自己的",
       "trig": ["passage", "text", "idea", "sentence"],
       "eg": [["He lifted whole paragraphs from the report.", "他整段整段地照搬了那份报告。"]]}
    ]},

  "address": {
    "pos": "v. / n.", "kind": "verb", "root": "把（话、信）送到某人那里",
    "senses": [
      {"label": ["地址"], "land": "地址",
       "path": "名词本义：信件送达的地方",
       "trig": ["home address", "email address", "mailing address"],
       "eg": [["Please write your address clearly.", "请把地址写清楚。"]]},
      {"label": ["处理", "应对", "解决"], "land": "处理／应对",
       "path": "隐喻：把注意力「送达」问题 → 正面处理",
       "trig": ["issue", "problem", "concern", "question", "challenge", "need"],
       "eg": [["The report addresses the issue of inequality.",
               "这份报告处理了不平等问题。"],
              ["We must address the root cause.", "我们必须解决根本原因。"]],
       "note": "考研里 address 作动词，八成是「处理」，不是「地址」"},
      {"label": ["致辞", "讲话"], "land": "向……讲话／致辞",
       "path": "把话送达一群人",
       "trig": ["meeting", "conference", "audience", "assembly", "nation"],
       "eg": [["She addressed the conference on climate change.",
               "她就气候变化向大会致辞。"]]},
      {"label": ["称呼"], "land": "称呼（为）",
       "path": "把某个称谓送到某人身上",
       "trig": ["address sb as", "as + 头衔"],
       "eg": [["He addressed her as Professor Li.", "他称她为李教授。"]]}
    ]},

  "charge": {
    "pos": "v. / n.", "kind": "verb", "root": "装填、加载（把东西装进去）",
    "senses": [
      {"label": ["费用", "收费"], "land": "费用／收费",
       "path": "往账上「装」一笔钱",
       "trig": ["service charge", "free of charge", "charge sb for"],
       "eg": [["There is no charge for delivery.", "配送免费。"]]},
      {"label": ["指控", "控告"], "land": "指控／控告",
       "path": "把罪责「装」到某人头上",
       "trig": ["charge sb with", "be charged with", "criminal charge"],
       "eg": [["He was charged with fraud.", "他被控欺诈。"]]},
      {"label": ["负责", "掌管"], "land": "负责／掌管",
       "path": "把责任「装」给某人 → 在其身上",
       "trig": ["in charge of", "take charge", "charge of"],
       "eg": [["She is in charge of the project.", "她负责这个项目。"]]},
      {"label": ["充电"], "land": "充电",
       "path": "把电「装」进电池",
       "trig": ["charge a battery", "charge a phone", "recharge"],
       "eg": [["The phone needs charging.", "手机需要充电了。"]]},
      {"label": ["冲锋"], "land": "冲锋／猛冲",
       "path": "装填后向前冲",
       "trig": ["charge at", "charge into", "cavalry charge"],
       "eg": [["The bull charged at the crowd.", "公牛朝人群冲了过去。"]]}
    ]},

  "commit": {
    "pos": "v.", "kind": "verb", "root": "com + mittere：把（自己）完全送出去",
    "senses": [
      {"label": ["承诺", "致力于"], "land": "承诺／致力于",
       "path": "把自己交出去 → 绑定在一个目标上",
       "trig": ["commit to", "commit oneself to", "be committed to"],
       "eg": [["The company is committed to reducing emissions.",
               "该公司致力于减少排放。"]]},
      {"label": ["实施", "犯"], "land": "实施／犯（错、罪）",
       "path": "把行为付诸实行",
       "trig": ["commit a crime", "commit an error", "commit suicide"],
       "eg": [["He committed a serious error.", "他犯了一个严重错误。"]]},
      {"label": ["投入"], "land": "投入（资源、资金）",
       "path": "把资源送进去",
       "trig": ["commit resources", "commit funds", "commit troops"],
       "eg": [["They committed more money to research.", "他们向研究投入了更多资金。"]]}
    ]},

  "deliver": {
    "pos": "v.", "kind": "verb", "root": "de + liber：使脱离、放出（把东西送出去）",
    "senses": [
      {"label": ["递送交付"], "land": "递送／交付",
       "path": "把物品送到对方手上",
       "trig": ["deliver goods", "deliver a package", "deliver to"],
       "eg": [["The parcel will be delivered tomorrow.", "包裹明天送达。"]]},
      {"label": ["发表"], "land": "发表（演讲、 verdict）",
       "path": "把话「送」到听众那里",
       "trig": ["deliver a speech", "deliver a lecture", "deliver a verdict"],
       "eg": [["She delivered a powerful speech.", "她发表了一场有力的演讲。"]]},
      {"label": ["提供带来"], "land": "实现／兑现（结果）",
       "path": "把承诺的东西真正交出来",
       "trig": ["deliver results", "deliver on a promise", "deliver value"],
       "eg": [["The new policy failed to deliver results.",
               "新政策未能兑现成果。"]]},
      {"label": ["施加"], "land": "施加（打击）",
       "path": "把力量送到对方身上",
       "trig": ["deliver a blow", "deliver a shock"],
       "eg": [["The news delivered a blow to the market.", "这一消息给市场一记重击。"]]}
    ]},

  "gain": {
    "pos": "v. / n.", "kind": "verb", "root": "取得、赢得（相对于 lose）",
    "senses": [
      {"label": ["获得"], "land": "获得／取得",
       "path": "得到原本没有的东西",
       "trig": ["gain access", "gain experience", "gain support"],
       "eg": [["They gained access to the archives.", "他们获准查阅档案。"]]},
      {"label": ["增长"], "land": "增加／增长",
       "path": "数量上变多",
       "trig": ["gain weight", "gain 10%", "gain ground"],
       "eg": [["The market gained 2% last week.", "市场上周上涨 2%。"]]},
      {"label": ["收益", "好处"], "land": "收益／好处",
       "path": "名词化：得到的东西",
       "trig": ["economic gains", "efficiency gains", "personal gain"],
       "eg": [["The gains were shared unequally.", "收益分配不均。"]]}
    ]},

  "capture": {
    "pos": "v.", "kind": "verb", "root": "抓住、拿住（capere 抓）",
    "senses": [
      {"label": ["捕捉", "占领"], "land": "捕获／占领",
       "path": "物理上抓住",
       "trig": ["capture a criminal", "capture a city", "capture data"],
       "eg": [["The camera captured the moment.", "相机捕捉到了那一刻。"]]},
      {"label": ["吸引"], "land": "吸引（注意力、市场）",
       "path": "隐喻：把注意力「抓住」",
       "trig": ["capture attention", "capture the market", "capture interest"],
       "eg": [["The story captured public attention.", "这件事吸引了公众注意。"]]},
      {"label": ["体现", "准确表达"], "land": "体现／准确传达",
       "path": "隐喻：把抽象的东西「抓住」并固定下来",
       "trig": ["capture the mood", "capture the spirit", "capture the essence"],
       "eg": [["The photo captures the spirit of the city.", "这张照片体现了这座城市的精神。"]]}
    ]},

  "assemble": {
    "pos": "v.", "kind": "verb", "root": "as + sembler：把（人和物）聚到一起",
    "senses": [
      {"label": ["聚集", "集合"], "land": "聚集／集合",
       "path": "人聚到一起",
       "trig": ["assemble a team", "assemble a crowd", "assembly"],
       "eg": [["The crowd assembled in the square.", "人群在广场聚集。"]]},
      {"label": ["组装"], "land": "组装／装配",
       "path": "零件聚成整体",
       "trig": ["assemble a machine", "assemble a car", "assembly line"],
       "eg": [["The parts are assembled by robots.", "零件由机器人组装。"]]},
      {"label": ["整理", "汇编"], "land": "收集／汇编",
       "path": "把材料聚成一份东西",
       "trig": ["assemble evidence", "assemble data", "assemble a report"],
       "eg": [["They assembled evidence for the case.", "他们为案件收集了证据。"]]}
    ]},

  "advance": {
    "pos": "v. / n.", "kind": "verb", "root": "向前（ad + vance，往前面走）",
    "senses": [
      {"label": ["进步发展"], "land": "进步／进展",
       "path": "向前走 → 抽象化为进展",
       "trig": ["medical advances", "technological advance", "advance in"],
       "eg": [["Recent advances in AI are striking.", "AI 近来的进步令人瞩目。"]]},
      {"label": ["推进促进"], "land": "推进／促进",
       "path": "使某事物向前",
       "trig": ["advance a cause", "advance an interest", "advance the agenda"],
       "eg": [["The deal advanced both sides' interests.", "这项协议促进了双方利益。"]]},
      {"label": ["提前预付"], "land": "提前／预付",
       "path": "把时间或钱往前挪",
       "trig": ["in advance", "advance payment", "advance notice"],
       "eg": [["Please book in advance.", "请提前预订。"]]},
      {"label": ["提出接近"], "land": "提出（观点、理论）",
       "path": "把想法往前推出来",
       "trig": ["advance a theory", "advance an argument", "advance a hypothesis"],
       "eg": [["He advanced a new theory of learning.", "他提出了一个新的学习理论。"]]}
    ]},

  "strike": {
    "pos": "v. / n.", "kind": "verb", "root": "打、击（手打到某物上）",
    "senses": [
      {"label": ["罢工"], "land": "罢工",
       "path": "放下工具 → 停止工作（strike 的历史用法）",
       "trig": ["go on strike", "strike action", "workers strike"],
       "eg": [["The workers went on strike for higher pay.", "工人为加薪罢工。"]]},
      {"label": ["撞击"], "land": "打击／撞击",
       "path": "物理击打",
       "trig": ["strike the ball", "be struck by", "strike a blow"],
       "eg": [["The ship struck an iceberg.", "船撞上了冰山。"]]},
      {"label": ["开始"], "land": "突然开始（做某事）",
       "path": "「一击」 → 动作骤然启动",
       "trig": ["strike up a conversation", "strike a pose", "strike a balance"],
       "eg": [["She struck up a conversation with him.", "她和他攀谈起来。"]]},
      {"label": ["达成"], "land": "达成（协议）",
       "path": "一击定下 → 敲定",
       "trig": ["strike a deal", "strike an agreement", "strike a balance"],
       "eg": [["They struck a deal after long talks.", "长时间谈判后他们达成了协议。"]]},
      {"label": ["震惊"], "land": "使震惊／给人印象",
       "path": "像被打了一下 → 心理冲击",
       "trig": ["be struck by", "strike sb as", "it strikes me that"],
       "eg": [["I was struck by her honesty.", "她的诚实让我震动。"],
              ["It strikes me that we may be wrong.", "我突然觉得我们可能错了。"]]}
    ]},

  "navigate": {
    "pos": "v.", "kind": "verb", "root": "navis + agere：驾船（在海上找路）",
    "senses": [
      {"label": ["导航"], "land": "导航／航行",
       "path": "本义：在空间中找路",
       "trig": ["navigate by stars", "navigate a ship", "navigation"],
       "eg": [["Sailors navigated by the stars.", "水手靠星星导航。"]]},
      {"label": ["穿行", "应对"], "land": "应对／处理（复杂局面）",
       "path": "隐喻：把复杂处境当成一片要穿过去的水域",
       "trig": ["navigate a crisis", "navigate complexity", "navigate change"],
       "eg": [["Companies must navigate a rapidly changing market.",
               "企业必须应对急剧变化的市场。"]]},
      {"label": ["浏览"], "land": "浏览（网页、界面）",
       "path": "在信息空间里找路",
       "trig": ["navigate a website", "navigate the menu", "navigation bar"],
       "eg": [["The site is easy to navigate.", "这个网站很容易浏览。"]]}
    ]},

  "lean": {
    "pos": "v. / adj.", "kind": "verb", "root": "身体偏离垂直方向（靠、倾）",
    "senses": [
      {"label": ["前倾"], "land": "倾斜／靠在",
       "path": "物理姿势",
       "trig": ["lean forward", "lean against", "lean on"],
       "eg": [["He leaned against the wall.", "他靠在墙上。"]]},
      {"label": ["瘦削"], "land": "瘦的／精瘦的",
       "path": "身体少肉 → 形容人",
       "trig": ["lean meat", "a lean figure", "lean and strong"],
       "eg": [["He is tall and lean.", "他又高又瘦。"]]},
      {"label": ["不景气", "精简"], "land": "精简的／紧缩的",
       "path": "隐喻：去掉多余 → 组织变「瘦」",
       "trig": ["lean production", "lean management", "lean times"],
       "eg": [["The firm adopted lean production.", "公司采用了精益生产。"]]},
      {"label": ["倾向"], "land": "倾向于",
       "path": "隐喻：身体倒向哪边 → 立场倒向哪边",
       "trig": ["lean towards", "lean toward", "lean left/right"],
       "eg": [["Voters are leaning towards change.", "选民倾向于变革。"]]}
    ]},

  "feature": {
    "pos": "n. / v.", "kind": "verb", "root": "factura：做出来的形状、面貌",
    "senses": [
      {"label": ["特点", "特征"], "land": "特点／特征",
       "path": "名词：面貌上的显著部分",
       "trig": ["a key feature", "physical features", "distinctive feature"],
       "eg": [["The main feature is its simplicity.", "主要特点是简洁。"]]},
      {"label": ["以…为特色"], "land": "以……为特色／包含",
       "path": "动词：把某物作为面貌的一部分呈现",
       "trig": ["the film features", "feature prominently", "feature in"],
       "eg": [["The exhibition features works by young artists.",
               "展览以青年艺术家的作品为特色。"]]},
      {"label": ["专题"], "land": "专题／特写",
       "path": "媒体里「主打的一块」",
       "trig": ["a feature on", "feature article", "special feature"],
       "eg": [["The magazine ran a feature on the city.", "杂志做了一期这座城市专题。"]]}
    ]},

  "mix": {
    "pos": "v. / n.", "kind": "verb", "root": "把不同东西搅在一起",
    "senses": [
      {"label": ["混合"], "land": "混合／搅拌",
       "path": "物理混合",
       "trig": ["mix A with B", "mix together", "mixture"],
       "eg": [["Mix the flour with water.", "把面粉和水混合。"]]},
      {"label": ["组合", "复杂"], "land": "混合体／组合",
       "path": "名词：混在一起的结果",
       "trig": ["a mix of", "a complex mix", "the right mix"],
       "eg": [["The result is a mix of hope and fear.", "结果是希望与恐惧的混合。"]]},
      {"label": ["混淆"], "land": "混淆／弄混",
       "path": "把两个东西搅到一起 → 分不清",
       "trig": ["mix up", "mix A up with B"],
       "eg": [["People often mix up the two terms.", "人们常把这两个术语混淆。"]]}
    ]},

  # ---------------- 名词 ----------------
  "account": {
    "pos": "n. / v.", "kind": "noun", "root": "计算、记账（把数目算清楚）",
    "senses": [
      {"label": ["账户"], "land": "账户",
       "path": "记账的户头",
       "trig": ["bank account", "social media account", "open an account"],
       "eg": [["He opened a savings account.", "他开了一个储蓄账户。"]]},
      {"label": ["占比例"], "land": "占（比例）",
       "path": "account for = 在总数里「算上多少」",
       "trig": ["account for 30%", "account for a large share"],
       "eg": [["Tourism accounts for 10% of GDP.", "旅游业占 GDP 的 10%。"]]},
      {"label": ["解释说明"], "land": "解释／说明（原因）",
       "path": "account for = 为……给出一个「算法」",
       "trig": ["account for the difference", "account for the rise"],
       "eg": [["How do you account for the change?", "你如何解释这一变化？"]]},
      {"label": ["记载", "描述"], "land": "描述／记载",
       "path": "把见闻「记下来」",
       "trig": ["written accounts", "first-hand account", "by all accounts"],
       "eg": [["We only know it through written accounts.", "我们只能通过文字记载了解它。"]]},
      {"label": ["考虑"], "land": "考虑／顾及",
       "path": "take into account = 把……算进来",
       "trig": ["take into account", "take account of"],
       "eg": [["We must take costs into account.", "我们必须考虑成本。"]]},
      {"label": ["负责"], "land": "负责",
       "path": "为账目负责 → 承担责任",
       "trig": ["account for", "be accountable"],
       "eg": [["Managers must account for their decisions.", "管理者必须为自己的决定负责。"]]}
    ]},

  "case": {
    "pos": "n.", "kind": "noun", "root": "落下、发生的事（casus：发生）",
    "senses": [
      {"label": ["情况"], "land": "情况／情形",
       "path": "发生的一件具体事",
       "trig": ["in that case", "in many cases", "a case of"],
       "eg": [["In that case, we should wait.", "那样的话，我们应该等等。"]]},
      {"label": ["案件"], "land": "案件",
       "path": "交给法庭处理的事",
       "trig": ["court case", "legal case", "the case against"],
       "eg": [["The case went to court.", "案件提交法庭审理。"]]},
      {"label": ["案例", "病例"], "land": "案例／病例",
       "path": "被记录、被研究的一例",
       "trig": ["case study", "clinical case", "a classic case"],
       "eg": [["This is a classic case of overreaction.", "这是反应过度的典型案例。"]]},
      {"label": ["论点", "理由"], "land": "论点／理由",
       "path": "摆出来支持一方的东西",
       "trig": ["make a case for", "the case for/against", "a strong case"],
       "eg": [["She made a strong case for reform.", "她为改革提出了有力理由。"]]}
    ]},

  "figure": {
    "pos": "n. / v.", "kind": "noun", "root": "做出形状（fingere：塑造）",
    "senses": [
      {"label": ["数字"], "land": "数字／数据",
       "path": "塑出来的「数」",
       "trig": ["figures show", "official figures", "sales figures"],
       "eg": [["Official figures show a decline.", "官方数据显示下降。"]]},
      {"label": ["人物"], "land": "人物",
       "path": "有形状的人 → 显眼的人",
       "trig": ["public figure", "key figure", "historical figure"],
       "eg": [["He is a key figure in the field.", "他是该领域的关键人物。"]]},
      {"label": ["体格"], "land": "身材／体型",
       "path": "身体的形状",
       "trig": ["keep one's figure", "a slim figure"],
       "eg": [["She works out to keep her figure.", "她锻炼以保持身材。"]]},
      {"label": ["修辞格"], "land": "（修辞）手法／格",
       "path": "语言塑出来的形状",
       "trig": ["figure of speech", "rhetorical figure"],
       "eg": [["It is just a figure of speech.", "这只是个比喻说法。"]]},
      {"label": ["弄清楚"], "land": "弄清楚／算出",
       "path": "figure out = 把形状弄明白",
       "trig": ["figure out", "figure it out"],
       "eg": [["I can't figure out what he means.", "我弄不懂他什么意思。"]]}
    ]},

  "press": {
    "pos": "v. / n.", "kind": "noun", "root": "压、按（用压力作用于某物）",
    "senses": [
      {"label": ["按压"], "land": "按／压",
       "path": "物理施压",
       "trig": ["press a button", "press down", "pressure"],
       "eg": [["Press the button to start.", "按按钮启动。"]]},
      {"label": ["新闻界"], "land": "新闻界／媒体",
       "path": "印刷机 → 印出来的媒体",
       "trig": ["the press", "press freedom", "press conference"],
       "eg": [["The press covered the story widely.", "媒体广泛报道了此事。"]]},
      {"label": ["出版社"], "land": "出版社",
       "path": "印刷机构",
       "trig": ["university press", "Oxford University Press"],
       "eg": [["The book was published by a university press.", "这本书由大学出版社出版。"]]},
      {"label": ["敦促"], "land": "敦促／施压",
       "path": "隐喻：对人施加压力",
       "trig": ["press sb to do", "press for", "press on"],
       "eg": [["They pressed the government for action.", "他们敦促政府采取行动。"]]}
    ]},

  "scale": {
    "pos": "n. / v.", "kind": "noun", "root": "刻度、梯级（scala：梯子）",
    "senses": [
      {"label": ["规模"], "land": "规模",
       "path": "梯子的「跨度」→ 事物的量级",
       "trig": ["on a large scale", "at scale", "economies of scale"],
       "eg": [["The project failed at scale.", "项目在大规模推广时失败。"]]},
      {"label": ["等级标准"], "land": "等级／量表",
       "path": "刻度 → 分级标准",
       "trig": ["rating scale", "Richter scale", "on a scale of 1 to 10"],
       "eg": [["The earthquake measured 6 on the Richter scale.", "地震震级为里氏 6 级。"]]},
      {"label": ["缩减"], "land": "缩减／缩小",
       "path": "动词：按比例调小",
       "trig": ["scale back", "scale down", "scale up"],
       "eg": [["The company scaled back its plans.", "公司缩减了计划。"]]},
      {"label": ["秤具"], "land": "天平／秤",
       "path": "称重的刻度工具",
       "trig": ["kitchen scale", "bathroom scale"],
       "eg": [["Weigh it on the scale.", "放在秤上称一下。"]]}
    ]},

  "gap": {
    "pos": "n.", "kind": "noun", "root": "裂开的口子（空隙）",
    "senses": [
      {"label": ["差距"], "land": "差距",
       "path": "两端之间的空档 → 抽象为差异",
       "trig": ["the gender pay gap", "bridge the gap", "narrow the gap"],
       "eg": [["The gap between rich and poor widened.", "贫富差距扩大了。"]]},
      {"label": ["空缺", "缺口"], "land": "空白／缺口",
       "path": "该有东西却没有的地方",
       "trig": ["fill the gap", "a gap in the market", "cover the gap"],
       "eg": [["The firm filled a gap in the market.", "这家公司填补了市场空白。"]]},
      {"label": ["间隔"], "land": "间隔／间隙",
       "path": "时间或空间上的空档",
       "trig": ["a gap between", "time gap", "generation gap"],
       "eg": [["There is a two-year gap between the studies.", "两项研究间隔两年。"]]}
    ]},

  "flow": {
    "pos": "n. / v.", "kind": "noun", "root": "水往前流",
    "senses": [
      {"label": ["流动"], "land": "流动",
       "path": "液体本义",
       "trig": ["the flow of water", "flow into", "flow through"],
       "eg": [["The river flows into the sea.", "这条河流入大海。"]]},
      {"label": ["气流"], "land": "流量／流",
       "path": "抽象化：任何东西的持续输送",
       "trig": ["cash flow", "traffic flow", "information flow"],
       "eg": [["Cash flow is the company's main problem.", "现金流是公司的主要问题。"]]},
      {"label": ["流逝"], "land": "（时间）流逝／连贯",
       "path": "时间像水一样过去",
       "trig": ["the flow of time", "flow of the argument"],
       "eg": [["The flow of the argument is clear.", "论证的脉络很清晰。"]]}
    ]},

  "grant": {
    "pos": "v. / n.", "kind": "noun", "root": "答应、准许（认为可信而给出）",
    "senses": [
      {"label": ["授予", "准许"], "land": "授予／准许",
       "path": "把权利或东西给出去",
       "trig": ["grant permission", "grant access", "grant a request"],
       "eg": [["The court granted him bail.", "法庭准予他保释。"]]},
      {"label": ["资助金"], "land": "资助金／拨款",
       "path": "名词：给出的一笔钱",
       "trig": ["research grant", "government grant", "apply for a grant"],
       "eg": [["She received a research grant.", "她获得了一笔研究资助。"]]},
      {"label": ["承认"], "land": "承认（属实）",
       "path": "承认某事可信 → 让一步",
       "trig": ["grant that", "granted", "take for granted"],
       "eg": [["Granted, the plan has risks.", "诚然，这个计划有风险。"],
              ["We take clean water for granted.", "我们把干净的水视为理所当然。"]]}
    ]},

  "mass": {
    "pos": "n. / adj.", "kind": "noun", "root": "一团、一块（可捏在一起的量）",
    "senses": [
      {"label": ["大众"], "land": "大众／大规模的",
       "path": "一大团人 → 普通人整体",
       "trig": ["mass media", "mass market", "mass production"],
       "eg": [["Mass media shape public opinion.", "大众媒体塑造舆论。"]]},
      {"label": ["大量"], "land": "大量／一堆",
       "path": "数量上的「一团」",
       "trig": ["a mass of", "masses of", "in mass"],
       "eg": [["A mass of data was collected.", "收集了大量数据。"]]},
      {"label": ["质量"], "land": "质量（物理）",
       "path": "物理学：物质的量",
       "trig": ["atomic mass", "body mass", "mass and weight"],
       "eg": [["The body mass index is a rough measure.", "体重指数是一种粗略指标。"]]}
    ]},

  "crop": {
    "pos": "n. / v.", "kind": "noun", "root": "从地里割下来的东西",
    "senses": [
      {"label": ["农作物"], "land": "农作物／庄稼",
       "path": "本义",
       "trig": ["grow crops", "cash crop", "crop yield"],
       "eg": [["Farmers grow a variety of crops.", "农民种植多种作物。"]]},
      {"label": ["收成"], "land": "收成",
       "path": "一季割下来的量",
       "trig": ["a good crop", "poor crop", "this year's crop"],
       "eg": [["This year's crop was poor.", "今年收成不好。"]]},
      {"label": ["出现"], "land": "突然出现／冒出来",
       "path": "crop up = 像作物一样冒头",
       "trig": ["crop up", "problems crop up"],
       "eg": [["New problems kept cropping up.", "新问题不断冒出来。"]]}
    ]},

  "flight": {
    "pos": "n.", "kind": "noun", "root": "飞（fly 的名词）",
    "senses": [
      {"label": ["航班", "飞行"], "land": "航班／飞行",
       "path": "本义",
       "trig": ["a direct flight", "book a flight", "in flight"],
       "eg": [["The flight was delayed.", "航班延误了。"]]},
      {"label": ["逃离"], "land": "逃跑／逃离",
       "path": "隐喻：飞走 → 逃",
       "trig": ["take flight", "flight from", "put to flight"],
       "eg": [["The family took flight across the border.", "这家人越境逃亡。"]]},
      {"label": ["一段（阶梯）"], "land": "一段（楼梯）",
       "path": "一层层向上的「飞行段」",
       "trig": ["a flight of stairs", "a flight of steps"],
       "eg": [["She climbed three flights of stairs.", "她爬了三段楼梯。"]]}
    ]},

  "frame": {
    "pos": "n. / v.", "kind": "noun", "root": "框子（把东西围起来的结构）",
    "senses": [
      {"label": ["框架"], "land": "框架",
       "path": "本义：支撑结构",
       "trig": ["legal frame", "frame of reference", "conceptual frame"],
       "eg": [["The theory provides a frame for analysis.", "该理论提供了分析框架。"]]},
      {"label": ["体格"], "land": "体格／骨架",
       "path": "人的「框子」",
       "trig": ["a slim frame", "a large frame"],
       "eg": [["He has a strong frame.", "他体格结实。"]]},
      {"label": ["范围"], "land": "（时间）范围／框架内",
       "path": "框住的区间",
       "trig": ["time frame", "within the frame"],
       "eg": [["We need a clear time frame.", "我们需要明确的时间范围。"]]},
      {"label": ["塑造", "框定"], "land": "框定／构建（议题）",
       "path": "动词：给事物装上框子 → 决定怎么看它",
       "trig": ["frame the debate", "frame an issue", "frame sb"],
       "eg": [["The media framed the issue as a crisis.", "媒体把该问题框定为危机。"]]}
    ]},

  "word": {
    "pos": "n. / v.", "kind": "noun", "root": "说出来的东西（词）",
    "senses": [
      {"label": ["单词", "词"], "land": "词",
       "path": "本义",
       "trig": ["in other words", "a single word", "word choice"],
       "eg": [["In other words, the plan failed.", "换句话说，计划失败了。"]]},
      {"label": ["消息"], "land": "消息",
       "path": "传出来的话 → 消息",
       "trig": ["word spread", "word has it that", "get word"],
       "eg": [["Word spread quickly through the town.", "消息很快传遍全镇。"]]},
      {"label": ["措辞"], "land": "措辞／用词",
       "path": "怎么「说」这件事",
       "trig": ["word it carefully", "word choice", "in strong words"],
       "eg": [["She worded the letter carefully.", "她小心地斟酌了信件的措辞。"]]},
      {"label": ["承诺"], "land": "承诺／诺言",
       "path": "说出去就要兑现的话",
       "trig": ["give one's word", "keep one's word", "break one's word"],
       "eg": [["He gave his word that he would return.", "他承诺会回来。"]]}
    ]},

  "fashion": {
    "pos": "n.", "kind": "noun", "root": "facere：做出来的样子、做法",
    "senses": [
      {"label": ["时尚"], "land": "时尚／流行",
       "path": "当下流行的「做法」",
       "trig": ["in fashion", "fashion industry", "fashionable"],
       "eg": [["Short skirts are back in fashion.", "短裙又流行起来了。"]]},
      {"label": ["塑造"], "land": "（用……方式）做／塑造",
       "path": "动词：把东西做出形状",
       "trig": ["fashion sth from", "fashion a tool"],
       "eg": [["They fashioned a shelter from branches.", "他们用树枝搭了一个棚子。"]]},
      {"label": ["方式"], "land": "方式／做法",
       "path": "in a ... fashion = 以……的方式",
       "trig": ["in a similar fashion", "in a mechanistic fashion", "after this fashion"],
       "eg": [["The data were processed in a similar fashion.", "数据以类似方式处理。"]],
       "note": "in a ... fashion 里的 fashion 几乎从不译「时尚」，一律译「方式」"}
    ]},

  # ---------------- 形容词 ----------------
  "significant": {
    "pos": "adj.", "kind": "adj", "root": "significare：有意味、能说明问题",
    "senses": [
      {"label": ["重要重大"], "land": "重要的／重大的",
       "path": "能说明问题 → 重要",
       "trig": ["a significant role", "significant impact", "significant other"],
       "eg": [["Education plays a significant role.", "教育起着重要作用。"]]},
      {"label": ["显著"], "land": "显著的",
       "path": "统计或观察上「看得出来」",
       "trig": ["statistically significant", "a significant difference"],
       "eg": [["The difference was statistically significant.", "差异在统计上显著。"]]},
      {"label": ["数量可观"], "land": "（数量）可观的",
       "path": "大到不能忽略",
       "trig": ["a significant amount", "a significant number", "significant increase"],
       "eg": [["A significant number of students dropped out.", "有相当数量的学生退学。"]]}
    ]},

  "alert": {
    "pos": "adj. / n. / v.", "kind": "adj", "root": "ad + erigere：立起来（警觉地站起）",
    "senses": [
      {"label": ["警惕的"], "land": "警觉的／警惕的",
       "path": "形容词：保持站立的警觉状态",
       "trig": ["be alert to", "stay alert", "mentally alert"],
       "eg": [["We must be alert to the risks.", "我们必须警惕这些风险。"]]},
      {"label": ["警报"], "land": "警报",
       "path": "名词：让人站起来的信号",
       "trig": ["a security alert", "fire alert", "on alert"],
       "eg": [["The airport was put on high alert.", "机场进入高度戒备状态。"]]},
      {"label": ["提醒"], "land": "提醒／使警觉",
       "path": "动词：让人立起来",
       "trig": ["alert sb to sth", "alert the public"],
       "eg": [["The report alerted the public to the danger.", "报告提醒公众注意危险。"]]}
    ]},

  "civil": {
    "pos": "adj.", "kind": "adj", "root": "civis：公民的（属于城邦的人）",
    "senses": [
      {"label": ["公民的"], "land": "公民的",
       "path": "本义：与公民身份有关",
       "trig": ["civil rights", "civil society", "civil duties"],
       "eg": [["The law protects civil rights.", "法律保护公民权利。"]]},
      {"label": ["民用的"], "land": "民用的",
       "path": "与军事相对",
       "trig": ["civil aviation", "civil use", "civilian"],
       "eg": [["Civil aviation resumed after the war.", "战后民用航空恢复。"]]},
      {"label": ["民事的"], "land": "民事的",
       "path": "与刑事相对",
       "trig": ["civil law", "civil case", "civil dispute"],
       "eg": [["The dispute was settled in civil court.", "纠纷在民事法庭解决。"]]},
      {"label": ["文明的"], "land": "文明的／有礼貌的",
       "path": "有公民教养的样子",
       "trig": ["civil society", "keep it civil", "civil discussion"],
       "eg": [["Keep the discussion civil.", "讨论请保持文明。"]]}
    ]},

  "weather": {
    "pos": "n. / v.", "kind": "verb", "root": "天气（风、雨、暴风的状态）",
    "senses": [
      {"label": ["天气"], "land": "天气",
       "path": "名词本义",
       "trig": ["bad weather", "weather forecast", "in all weathers"],
       "eg": [["The weather turned bad.", "天气变坏了。"]]},
      {"label": ["经受住"], "land": "经受住／挺过",
       "path": "隐喻：暴露在风雨里而不倒",
       "trig": ["weather the storm", "weather a crisis", "weather the recession"],
       "eg": [["The company weathered the recession.", "公司挺过了衰退。"]]}
    ]},

  "subject": {
    "pos": "n. / adj. / v.", "kind": "noun", "root": "sub + ject：被抛到下面的东西",
    "senses": [
      {"label": ["主题", "学科"], "land": "主题／学科",
       "path": "摆在下面供讨论的内容",
       "trig": ["change the subject", "a subject of study", "core subject"],
       "eg": [["Let us return to the subject.", "让我们回到主题。"]]},
      {"label": ["研究对象", "受试者"], "land": "研究对象／受试者",
       "path": "被置于观察之下的人或物",
       "trig": ["test subjects", "human subjects", "subject of study"],
       "eg": [["The subjects were tested twice.", "受试者接受了两次测试。"]]},
      {"label": ["易受", "受支配"], "land": "易受……影响／须经……",
       "path": "be subject to = 被放到某物之下",
       "trig": ["be subject to", "subject to approval", "subject to change"],
       "eg": [["Prices are subject to change.", "价格可能变动。"],
              ["The plan is subject to approval.", "该计划须经批准。"]]},
      {"label": ["使遭受"], "land": "使遭受／使经受",
       "path": "动词：把人抛到某物之下",
       "trig": ["be subjected to", "subject sb to sth"],
       "eg": [["They were subjected to harsh criticism.", "他们遭到了严厉批评。"]]}
    ]}
}
