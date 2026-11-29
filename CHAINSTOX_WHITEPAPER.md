# CHAINSTOX：确定性宏观-微观市场情报与反向预期估值系统白皮书

**A Deterministic, Self-Auditing Macro-to-Micro Market Intelligence and Reverse-Expectations Valuation Protocol**

---

## 摘要（Abstract）

现有的股票研究工具与金融 AI 系统普遍存在四个结构性缺陷：（1）将不同时间维度的价格动量、宏观指标与估值倍数强行加权为一个黑箱“综合评分”（如 `78/100 买入`），导致信息重复计算与周期错配；（2）依赖正向现金流折现（Forward DCF）输出精确到美分的“目标价”，掩盖了终值假设对微小参数扰动的极端敏感性；（3）将未经样本外检验的宏观叙事（如“加息必然杀科技估值”或“VIX 飙升代表未来看跌”）当作静态公理；（4）将财务计算与投资判断直接交给概率性的大语言模型（LLM），引入算术幻觉与不可复现的黑箱推理。

本文提出 **CHAINSTOX**——一套完全确定性（Deterministic）、可自我证伪（Self-Auditing）、从全球宏观流动性传导直达单家公司基本面与预期定价的市场情报与估值系统。系统的核心设计原则是：**代码负责一切算术与规则判定，统计检验负责剔除无效信号，估值引擎回答“当前股价隐含了多高的增长预期”而非“目标价是多少”，而大语言模型仅在密码学式的逐字与逐数校验墙之后负责自然语言转译。** 本文将完整拆解系统的数据拓扑、全部核心数学与计量算法（涵盖单公司双路径 FCFF 对账、WACC、5/10 年渐进混合 DCF、80 步二分法反向 DCF、银行隐含 ROE、跨币种 ADR 桥接、两阶段正交化股价归因、央行政策罗盘、小波-Granger-GARCH 跨市场监测、约束最小二乘影子汇率推导等）、混合运行时工程机制，以及系统在金融建模、会计覆盖、统计样本量、数据源与运行时层面的真实局限性与失效边界。

---

## 1. 问题定义与第一性原理（Introduction & Design Principles）

传统金融终端提供原始数据却不提供可审计的推理链条；而新一代“AI 投研助手”往往只是在行情 API 之上套一层提示词（Prompt Wrapper）。当面对“某家公司当前股价贵不贵、近期涨跌究竟是因为宏观还是基本面”这一核心问题时，传统方案在工程与数学上会在以下四个环节崩溃：

1. **多周期压缩与信号共线性（Horizon Compression & Double Counting）**：1 个月的资金拥挤度、6 个月的盈利预期修正与 5 年期的内在估值回答的是完全正交的问题。把股价动量、估值百分位与宏观打分线性相加，不仅混同了战术交易与长期配置，还会把本质上同源的“价格上涨”信号重复计分三次。
2. **正向 DCF 的伪精确度（False Precision of Forward Target Prices）**：在标准 5 年期 DCF 中，终值（Terminal Value）通常占企业价值（EV）的 $60\% \sim 80\%$。将永续增长率 $g_\infty$ 调整 $0.5\text{pp}$ 或将折现率 $\text{WACC}$ 调整 $1\text{pp}$，公允价值就会剧烈摆动 $25\% \sim 45\%$。用单一主观增长率去宣称某只股票值 \$142.30，在工程上是把输入端的主观猜测伪装成输出端的客观精度。
3. **幸存者偏差与伪宏观叙事（Unverified Macro Storytelling）**：市场充斥着大量听起来合理但缺乏样本外统计显著性的叙事（例如用 6 个月行业动量预测下季领涨板块，或直接用名义指数涨跌衡量个股 Alpha）。如果系统没有内置自动化证伪机制，错误的先验规则就会永久污染判断输出。
4. **随机语言模型的数值腐败（Stochastic LLM Corruption）**：LLM 本质上是基于上下文的概率词元生成器，不具备会计恒等式约束。一旦允许 LLM 自行计算增长率差值、跨口径比较资本开支（CapEx）与自由现金流（FCF），或者修改模型结论，整个系统就会丧失可复现性与可审计性。

为解决上述问题，CHAINSTOX 在架构上确立了五条不可逾越的工程铁律：

- **铁律一：反向预期优先于正向预测（Expectations Over Point Forecasts）**。估值引擎的核心使命不是替市场算命，而是固定可观测的资本成本与稳态利润率结构，用数值求根算法反解出当前市价所隐含的 5 年期收入复合增速（Implied Revenue CAGR），再与历史真实增速及分析师共识构成的衰减参考带比对。
- **铁律二：六轴正交与拒绝总分（Horizon-Separated Six Axes, Never Summed）**。系统输出拆分为战术（1–3M：资金流、拥挤度）、周期（6–12M：宏观顺逆风、预期修正、基本面质量）与结构（3–5Y：估值预期差）六个独立维度，在数据结构上禁止任何形式的加权总分。
- **铁律三：强制对账与闭锁失败（Dual-Route Reconciliation & Fail-Closed Gates）**。凡涉及核心财务计算（如自由现金流 FCFF），必须同时从损益表（NOPAT 路径）与现金流量表（CFO 路径）独立推导并交叉对账；任何关键数据缺失、会计口径冲突或单调性校验失败，立即阻断估值输出（`FAILED` / `WITHHELD`），绝不用零值填充（Never Silently Zero-Fill）。
- **铁律四：实证自检与自动剪枝（Empirical Self-Pruning）**。每一个进入生产判断卡的技术、宏观或情景信号，都必须通过样本外 Spearman 秩相关系数（IC）与非重叠时间窗 $t$ 检验；被证明无信息量或方向反转的信号由代码自动降级或剔除。
- **铁律五：计算与表达绝对隔离（Deterministic Math, Sandboxed Language）**。100% 的数学运算、阈值判定与状态机流转由纯 Python 确定性完成；LLM 被严格限制在只读解释层，其输出的每一个数字和每一句财报引述都必须通过确定性校验器的逐字核验，失败即丢弃并回退至模板结论。

---

## 2. 系统总体架构与数据拓扑（System Architecture）

CHAINSTOX 采用**六层确定性计算流水线 + 混合 Web/Python 双层运行时**架构。底层采集多源异构金融与监管数据，经宏观跨市场引擎、公司经济学本体层、双路径内在估值层、正交化归因层逐级提炼，最终在 [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) 汇聚为单公司六轴判断卡，并通过 [research_system.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/research_system.py) 与 Next.js 子进程桥接器 [python-runtime.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/lib/python-runtime.ts) 对外提供毫秒级缓存读取与离线 PDF 报告渲染。

```mermaid
flowchart TD
    subgraph L0["Layer 0: 多源原始数据采集层"]
        D1["SEC EDGAR XBRL API (10-K / 10-Q / 20-F)"]
        D2["Yahoo Finance 行情与一致预期"]
        D3["FRED / 亚特兰大联储 / Zillow 宏观序列"]
        D4["CFTC 持仓 / 日本央行 / KRX 跨市场数据"]
        D5["人工校验运营序列 (operational_series.json)"]
    end

    subgraph L1["Layer 1: 宏观、流动性与跨市场计量引擎"]
        M1["核心市场评分与波动率调整板块轮动 (Valuation_model.py)"]
        M2["全球央行政策罗盘与流动性模型 (Centralbank-Compass)"]
        M3["美国 27 指标通胀传导管道 (inflation_pressure.py)"]
        M4["KOSPI 小波-Granger-GARCH 监测器 (KOSPI_Backend_v2.py)"]
        M5["新加坡金管局影子 S$NEER 推导 (NEER)"]
        M6["风险状态机 v2 与板块拥挤度 (risk_regime.py / sector_flow.py)"]
        M7["标普500 盈利集中度与 FedWatch 定价 (market_earnings.py / market_story.py)"]
    end

    subgraph L2["Layer 2: 统一宏观环境与正交化股价归因"]
        E1["11 因子历史分位标准化与日元套息开关 (environment.py)"]
        E2["16 原型宏观暴露实证检验器 (exposure_map.py)"]
        E3["两阶段正交化 OLS 股价归因引擎 (price_attribution.py)"]
    end

    subgraph L3["Layer 3: 公司经济学本体与证据契约层"]
        C1["16 商业原型分类与增量利润率诊断 (company_economics.py)"]
        C2["Phase 7 证据充分性状态机 (evidence_contracts.py)"]
        C3["Phase 8 可比性校验与 Shapley 收入分解 (operational_research.py)"]
        C4["SEC XBRL 运营信号与季报健康度 (operating_metrics.py / quarterly_read.py)"]
    end

    subgraph L4["Layer 4: 内在估值与反向预期求解引擎"]
        V1["证券类型路由与数据清洗门控 (intrinsic_valuation.py)"]
        V2["NOPAT 与 CFO 双路径 FCFF 对账及双基准回退"]
        V3["自算周频 OLS Beta 与有界 WACC 构造 (market_inputs.py)"]
        V4["5 年线性衰减与 10 年高增长渐进混合 DCF (growth_inputs.py)"]
        V5["80 步二分法反向 DCF 与银行隐含 ROE / ADR 汇率桥接"]
    end

    subgraph L5["Layer 5: 六轴判断卡合成与实证自检闭环"]
        S1["信号 IC 剪枝器与情景回测门控 (signal_validation / scenario_validation)"]
        S2["单公司六轴判断卡与 3pp 迟滞防抖 (company_verdict.py)"]
        S3["追加写历史账本与前瞻胜率追踪 (signal_history.py / track_record.py)"]
    end

    subgraph L6["Layer 6: 确定性 AI 校验层与混合运行时"]
        R1["6 重确定性反幻觉校验网关 (llm_gateway.py / ai_checks.py)"]
        R2["后台每日刷新守护进程 (daily_refresh.py)"]
        R3["Next.js 三级缓存子进程运行时与 PDF 导出 (python-runtime.ts)"]
    end

    D1 & D2 --> C1 & C4 & V1
    D5 --> C3
    D2 & D3 & D4 --> M1 & M2 & M3 & M4 & M5 & M6 & M7
    M1 & M2 & M3 & M6 & M7 --> E1
    E1 --> E2 --> E3
    C1 --> E2
    C1 & C2 & C3 & C4 --> S2
    V1 --> V2 --> V3 --> V4 --> V5 --> S2
    E3 & S1 --> S2
    S2 --> S3 & R1
    R1 & R2 --> R3
```

---

## 3. 单公司估值引擎：从原始财报到反向 DCF 的完整算法（Intrinsic Valuation & Reverse DCF）

单家公司的内在估值与市场隐含预期解算由 [intrinsic_valuation.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/intrinsic_valuation.py) 协同 [market_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_inputs.py)、[growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py)、[security_units.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/security_units.py) 与 [valuation_what_if.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/valuation_what_if.py) 执行。以下按代码实际执行的先后顺序，完整展开每一步算法与数学公式。

### 3.1 证券类型门控与估值框架路由（Security Classification & Routing）

并非所有上市公司都适用工业企业自由现金流折现模型（例如银行的债务是经营原材料而非单纯融资，亏损初创企业的负现金流外推会产生荒谬负值）。函数 `classify_security()` 首先根据资产类别、行业文本、利润率与现金流特征执行确定性路由：

1. **非经营性壳与基金拦截**：若 `quoteType` 为 ETF/基金，归为 `ETF_OR_FUND`；若名称或简介含空白支票/壳公司特征且无实质营收，归为 `SPAC_OR_SHELL`。
2. **房地产投资信托拦截**：行业或板块含 `REIT`，归为 `REIT`（需采用 NAV / AFFO 模型，拒绝工业 DCF）。
3. **金融机构识别与支付网络豁免（Payment Network Carve-Out）**：银行、保险、资本市场及信贷服务默认归入 `FINANCIAL_INSTITUTION`，路由至**银行隐含 ROE 模型**（见 3.8 节）。但代码针对 Visa、Mastercard 等被行业分类归入 `"Credit Services"` 的轻资产清算网络设计了专门的文本豁免规则：若业务描述包含 `"transaction processing"`、`"payments technology company"` 或 `"payment network"`，且不含 `"deposits"`、`"loan portfolio"`、`"net interest income"`、`"bank holding"`，则将其重新释放回工业 DCF 通道。
4. **未盈利与负现金流拦截**：若营业利润率 `< 0` 或历史自由现金流 `< 0`，归为 `PRE_PROFIT_COMPANY`（拒绝稳态 DCF，提示需使用现金跑道与单位经济模型）。
5. **三大可估值经营原型路由**：通过前置门控的正向现金流公司被划分为三类参数体系：
   - `CYCLICAL_COMPANY`（强周期公司）：代码为 `MU` 或行业命中 `("memory", "steel", "copper", "aluminum", "oil & gas", "commodity", "mining", "semiconductor equipment")`。
   - `GROWTH_SOFTWARE_COMPANY`（高增长软件公司）：板块/行业含 `"software"`，毛利率 $\ge 45\%$（或缺失），观测营收增速 $\ge 15\%$，$\text{FCF} > 0$，且当前营业利润率 $< 30\%$（尚未进入成熟利润释放期）。
   - `MATURE_OPERATING_COMPANY`（成熟经营公司）：所有其余正向盈利与正向现金流的经营性企业。

### 3.2 报表清洗、SEC XBRL 补全与自派生市场输入（Input Hygiene & SEC Fallbacks）

第三方行情接口（如 Yahoo Finance）在财年刚结束但 10-K 尚未完整解析时，经常生成只有部分字段的“残缺财年列”，且经常漏报股权激励（SBC）或利息支出。系统在进入数学计算前执行四道清洗算法：

1. **残缺财年列同步剔除（`drop_unfiled_periods`）**：扫描年度损益表与现金流量表，凡 `Total Revenue` 或 `Operating Cash Flow` 为空的日期列，在损益表、资产负债表、现金流量表三张表中同步整列剥离，确保最新基准年 $t=0$ 必定为已完整披露的财年。
2. **SEC XBRL 精确概念回填与全量故障转移双通道（`_sec_fallback` & [sec_company.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_company.py)）**：
   - 在主通道（Yahoo + SEC 补丁）中，当行情源缺失 `sbc` 或 `interest_expense`（如 `CAT`、`WMT`、`CRM`）时，系统绝不默认填 `0`，而是直接检索 SEC EDGAR `companyfacts` 中对应财年期末日期且报告期跨度在 `[350, 380]` 天内的 10-K 原生 US-GAAP 标签；同时在行名别名提取（`_row`）中严禁将旧年份数据向前压缩顶替缺失的最新年份（Anti-Compaction）。
   - 当主通道遭遇接口故障或显式指定 `CHAINSTOX_COMPANY_PROVIDER=sec` 时，`FailoverStructuredCompanyProvider`（[company_research.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_research.py)）无缝切换至纯 SEC EDGAR 原生引擎 [sec_company.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_company.py)：自动识别 `us-gaap`（10-K）与 `ifrs-full`（20-F）会计准则，选取覆盖最新财年期末的最高优先级单一概念序列（严禁跨标签拼接造成历史跳跃），校核流量科目跨度 `330..380` 天（剔除混在 10-K 中的单季事实），清洗过期的股本标签（如拦截将 2012 年遗留股本标签配对 2026 年营收的错位），解析 `StatementBusinessSegmentsAxis` 提取分部收入与利润，并对原始 10-K/20-F HTML 计算 SHA-256 指纹永久固化缓存（[sec_filings.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_filings.py)）。
3. **纯经营租赁债务识别（`lease_only_debt`）**：部分无息负债软件公司（如 `PLTR`）资产负债表上的 `Total Debt` 完全由经营租赁负债（ASC 842 `OperatingLeaseLiability`）构成，因此损益表不存在利息费用。若直接因缺少利息费用而报错，会误杀健康公司；若盲目填零，则会掩盖真债务漏报。算法通过核验 SEC XBRL：当且仅当 $|\text{OperatingLeaseLiability} - \text{TotalDebt}| \le 0.01 \cdot \text{TotalDebt}$ 且 14 个有息债务标签（如 `LongTermDebt`、`CommercialPaper`、`ConvertibleDebt` 等）全部为零或不存在时，显式判定为 `lease_only_debt`，将税后利息加回项设为 $0.0$（因为租赁成本已作为经营费用在 EBIT 中扣除）。
4. **SEC 离散季度滚动 TTM 收入增速（[growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py)）**：单季度同比增速极易受季节性与单笔大单扰动。系统从 SEC 10-Q/10-K 提取跨度在 `[80, 120]` 天的离散单季营收；对于年报不单独披露第四季度单季表的公司，利用跨度 `[330, 380]` 天的财年总营收减去同财年前三季之和推导出隐含第四季营收：
   $$Q_4 = \text{Rev}_{\text{FY}} - (Q_1 + Q_2 + Q_3)$$
   当集齐最近 8 个连续季度（且最新季末距今不超过 200 天）时，计算平滑滚动 TTM 同比增速：
   $$g_{\text{TTM}} = \frac{\sum_{i=1}^{4} Q_i}{\sum_{i=5}^{8} Q_i} - 1$$
   对于不提交 10-Q 的外国发行人（20-F 报表，如 `TSM`），自动回退至最新完整财年同比增速。
5. **自算两年周频 OLS Beta（[market_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_inputs.py)）**：系统不盲信第三方接口的黑箱 Beta，而是拉取个股与基准指数 `SPY` 过去两年的日线收盘价，按 ISO 周历（`YYYY-Www`）重采样为周频收益率序列 $r_{s,w}$ 与 $r_{m,w}$（要求至少对齐 52 周），独立计算最小二乘斜率并施加合理经济边界截断（若样本不足则回退至 $1.0$）：
   $$\beta_{\text{raw}} = \frac{\text{Cov}(r_{s,w}, r_{m,w})}{\text{Var}(r_{m,w})}, \quad \beta = \text{clamp}(\beta_{\text{raw}}, 0.25, 3.0)$$

### 3.3 双路径历史 FCFF 对账与双基准分歧协议（Dual-Route FCFF Reconciliation）

企业自由现金流（FCFF）是整个 DCF 的基石。许多模型只用单一公式 `OCF - CapEx` 近似 FCFF，既忽略了税后利息的债权人归属，也无法发现第三方财报解析中的科目错位。CHAINSTOX 强制从**损益表路径（NOPAT Route）**与**现金流量表路径（CFO Route）**同时独立构建基准年 $\text{FCFF}_0$：

首先计算有效税率 $\tau$（当税前利润 $\text{EBT} > 0$ 时截断于 $[0, 35\%]$，否则回退至美国法定企业税率 $21\%$），并将现金流量表中的营运资本变动符号翻转为资产负债表口径 $\Delta\text{WC} = -\text{CF}_{\text{WorkingCapital}}$：

$$\tau = \begin{cases} \text{clamp}\left(\dfrac{\text{TaxProvision}}{\text{PretaxIncome}},\, 0,\, 0.35\right), & \text{PretaxIncome} > 0 \\ 0.21, & \text{PretaxIncome} \le 0 \end{cases}$$

- **路径一（营业利润 NOPAT 路径）**：
  $$\text{FCFF}_{\text{NOPAT, pre-SBC}} = \text{EBIT}(1 - \tau) + \text{D\&A} - \text{CapEx} - \Delta\text{WC} + (\text{DeferredTax} + \text{OtherNonCash})$$
  *注：代码显式排除了 `Operating Gains Losses`（通常为资产处置或投资重估损益，已位于 EBIT 之下，若加回会导致虚增）。*

- **路径二（经营现金流 CFO 路径）**：
  $$\text{FCFF}_{\text{CFO, acct}} = \text{OCF} - \text{CapEx} + |\text{InterestExpense}|(1 - \tau)$$

系统支持两种严格的**股权激励（SBC）会计策略**，并通过内部校验锁死“费用扣除”与“股本稀释”的互斥关系，严防双重惩罚或双重豁免：

| SBC 策略模式 | NOPAT 路径基准 $\text{FCFF}_{\text{NOPAT}}$ | CFO 路径基准 $\text{FCFF}_{\text{CFO}}$ | 预测期年化股本稀释率 $d$ |
| :--- | :--- | :--- | :--- |
| `accounting-fcff`（默认会计口径） | $\text{FCFF}_{\text{NOPAT, pre-SBC}} + \text{SBC}$ | $\text{FCFF}_{\text{CFO, acct}}$ | 高增长软件 `0.5%/年`，其余 `0.1%/年` |
| `owner-earnings`（股东真实盈余口径） | $\text{FCFF}_{\text{NOPAT, pre-SBC}}$（视同现金费用扣除） | $\text{FCFF}_{\text{CFO, acct}} - \text{SBC}$ | **强制设为 `0.0%/年`**（防止与分子扣费重复计算） |

随后执行**双路径容差门控（Reconciliation Gate）**。定义最大允许偏差容限 $\Delta_{\text{tol}}$ 为两条路径绝对值较大者的 $5\%$ 与当期总营收 $1\%$ 中的较大值：

$$|\text{FCFF}_{\text{NOPAT}} - \text{FCFF}_{\text{CFO}}| \le \max\Big(0.05 \cdot \max(|\text{FCFF}_{\text{NOPAT}}|, |\text{FCFF}_{\text{CFO}}|),\; 0.01 \cdot |\text{Rev}_0|\Big)$$

- 若满足容差且现金流为正，优先采用科目颗粒度更稳定的现金流量表路径 $\text{FCFF}_0 = \text{FCFF}_{\text{CFO}}$ 作为基准。
- **双基准分歧协议（Two-Base Fallback, `_two_base_report`）**：若两路径所需字段全部齐全且均为正数，但差额超出容差（常见于大型并购递延税项、复杂营运资本重分类或客户预收款激增），系统不会武断丢弃，也不会强行取均值，而是**以 NOPAT 路径和 CFO 路径分别为起点，完整独立运行两套 DCF 与反向 DCF**。在最终合成层 [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) 中，只有当两套基准得出的估值定性结论完全一致时才发布方向性判断；一旦分歧，直接诚实输出 `"Depends on which cash-flow measure"`（结论取决于现金流口径）。
- 若任一路径关键科目缺失或基准 $\text{FCFF}_0 \le 0$，立即闭锁失败（`FAILED_FCFF_RECONCILIATION`）。

### 3.4 资本成本（WACC）构造与市场隐含 ERP 对照

加权平均资本成本（WACC）结合实时无风险利率、自算 Beta、内嵌债务成本与市值资本结构计算：

1. **无风险利率 $R_f$**：取美国 10 年期国债收益率指数 `^TNX` 最新收盘价除以 100（若缺失则回退至 $4.3\%$）。
2. **股权风险溢价 $\text{ERP}$ 与股权成本 $K_e$**：主模型采用固定政策基准 $\text{ERP}_{\text{policy}} = 4.5\%$，计算 $K_e = R_f + \beta \cdot 0.045$。同时，系统实时抓取 `SPY` 远期市盈率计算市场隐含溢价 $\text{ERP}_{\text{mkt}} = \frac{1}{\text{PE}_{\text{SPY, fwd}}} - R_f$ 作为宏观估值水位参照，并额外输出一组 $\text{ERP} - 1\text{pp}$ 的敏感性估值供交叉比对。
3. **税后债务成本 $K_d$**：用历史利息支出除以总债务估算税前债务利率，并截断在合理信用区间 $[2.5\%, 12.0\%]$（无债务或缺失时回退至 $5.5\%$）：
   $$K_{d,\text{pre}} = \text{clamp}\left(\frac{|\text{InterestExpense}|}{\text{TotalDebt}},\, 0.025,\, 0.12\right), \quad K_d = K_{d,\text{pre}}(1 - \tau)$$
4. **资本权重与有界 WACC**：令市值 $E = \text{MarketCap}$，总债务 $D = \text{TotalDebt}$，权重 $w_d = \frac{D}{D + E}$，$w_e = 1 - w_d$。基准情景 WACC 截断于 $[6.5\%, 15.0\%]$（悲观/乐观情景放宽至 $[5.5\%, 18.0\%]$）：
   $$\text{WACC}_{\text{base}} = \text{clamp}(w_e K_e + w_d K_d,\; 0.065,\; 0.150)$$

### 3.5 原型参数锚定、5 年线性衰减 DCF 与公司个体波动率情景带

基准情景（Base Case）的五年期起点收入增速 $g_1$、第 5 年目标 FCFF 利润率 $m_5$、退出倍数交叉检验锚 $M_{\text{exit}}$ 以及年化稀释率 $d$ 由 3.1 节识别出的公司原型决定（永续增长率基准统一设为 $g_\infty = 2.5\%$，略低于长期名义 GDP 增速）：

| 公司原型 | 首年增速锚 $g_1$ | 第 5 年目标 FCFF 利润率 $m_5$ | 终值交叉检验倍数 $M_{\text{exit}}$ | 默认稀释率 $d$ |
| :--- | :--- | :--- | :--- | :--- |
| `GROWTH_SOFTWARE_COMPANY` | $\text{clamp}(g_{\text{obs}}, 10\%, 35\%)$ | $\text{clamp}(\max(m_0, m_{\text{prov}}) + 5\text{pp}, 12\%, 32\%)$ | $22\times$ | $0.5\%$ |
| `CYCLICAL_COMPANY` | $\text{clamp}(g_{\text{hist, 3y}}, -2\%, 8\%)$ | $\text{clamp}\left(\frac{\text{median}(m_{\text{op}})(1-\tau) + m_0}{2},\, 3\%,\, 30\%\right)$ | $10\times$ | $0.1\%$ |
| `MATURE_OPERATING_COMPANY` | $\text{clamp}(g_{\text{obs}}, 2\%, 18\%)$ | $\text{clamp}(m_0 + \mathbb{I}(g_1 > 8\%)\cdot 2\text{pp},\, 5\%,\, 40\%)$ | $16\times$ | $0.1\%$ |

*注：强周期公司（`CYCLICAL_COMPANY`）严禁使用单年暴涨的景气高点增速 $g_{\text{obs}}$，强制锚定过去 3 年历史复合增速并向历史营业利润率中位数均值回归，防止在周期顶部给出灾难性的高估。*

在 **5 年显式预测期**（$y = 1, 2, 3, 4, 5$）内，收入增速从 $g_1$ 线性衰减至第 5 年的 $g_\infty + 1\text{pp}$，FCFF 利润率从当前真实基准利润率 $m_0 = \text{FCFF}_0 / \text{Rev}_0$ 线性过渡至 $m_5$：

$$g_y = g_1 + \frac{y - 1}{4}\big((g_\infty + 0.01) - g_1\big), \quad m_y = m_0 + \frac{y}{5}(m_5 - m_0)$$

$$\text{Rev}_y = \text{Rev}_{y-1}(1 + g_y), \quad \text{FCFF}_y = \text{Rev}_y \cdot m_y$$

显式预测期现金流现值、Gordon 永续增长终值现值以及企业价值（EV）到每股内在价值 $\text{FV}_5$ 的权益桥接公式如下：

$$\text{PV}_{\text{explicit}} = \sum_{y=1}^{5} \frac{\text{FCFF}_y}{(1 + \text{WACC})^y}, \quad \text{TV}_{\text{Gordon}} = \frac{\text{FCFF}_5 (1 + g_\infty)}{\text{WACC} - g_\infty}, \quad \text{PV}_{\text{TV}} = \frac{\text{TV}_{\text{Gordon}}}{(1 + \text{WACC})^5}$$

$$\text{EV} = \text{PV}_{\text{explicit}} + \text{PV}_{\text{TV}}, \quad \text{EquityValue} = \text{EV} + \text{Cash} - \text{TotalDebt} - \text{SeniorClaims}$$

$$\text{Shares}_5 = \text{Shares}_0 (1 + d)^5, \quad \text{FV}_5 = \frac{\text{EquityValue}}{\text{Shares}_5}$$

其中 $\text{SeniorClaims}$ 包含少数股东权益（Minority Interest）与优先股（Preferred Stock）。系统同时计算退出倍数法终值 $\text{TV}_{\text{mult}} = \text{FCFF}_5 \times M_{\text{exit}}$ 及其对应每股价值，用于度量 Gordon 永续公式与市场常见退出倍数之间的偏离度。

**基于公司个体历史波动率的悲观/乐观情景带（`company_scenario_spreads`）**：传统模型对所有公司一刀切地加减固定百分比（如 $\pm 4\text{pp}$），忽略了公用事业巨头与半导体设计公司截然不同的经营波动率。当公司具备 $\ge 4$ 个完整历史财年（即 $\ge 3$ 个同比增速样本与 $\ge 3$ 个历史 FCFF 利润率样本）时，系统直接计算该公司自身历史同比收入增速的样本标准差 $\sigma_g$ 与历史 FCFF 利润率的样本标准差 $\sigma_m$，截断后作为个体专属的 Bear / Bull 情景扰动半径：

$$\Delta g_{\text{spread}} = \text{clamp}(\sigma_g,\, 0.02,\, 0.10), \quad \Delta m_{\text{spread}} = \text{clamp}(\sigma_m,\, 0.02,\, 0.08)$$

- **悲观情景（Bear Case）**：$g_{1,\text{bear}} = g_1 - \Delta g_{\text{spread}}$，$m_{5,\text{bear}} = m_5 - \Delta m_{\text{spread}}$，$\text{WACC}_{\text{bear}} = \text{WACC} + 1.0\text{pp}$，$g_{\infty,\text{bear}} = g_\infty - 0.5\text{pp}$。
- **乐观情景（Bull Case）**：$g_{1,\text{bull}} = g_1 + \Delta g_{\text{spread}}$，$m_{5,\text{bull}} = m_5 + \Delta m_{\text{spread}}$，$\text{WACC}_{\text{bull}} = \text{WACC} - 1.0\text{pp}$，$g_{\infty,\text{bull}} = g_\infty + 0.5\text{pp}$。

### 3.6 10 年期高增长延展与无断崖渐进混合算法（10-Year Phased High-Growth Blending）

对于处于爆发期的非周期领军企业（例如 TTM 收入增速高达 $60\%+$ 的 `NVDA`，却因高营业利润率被归入成熟经营公司，5 年模型首年增速上限被锁在 $g_{\text{cap}} = 18\%$），仅靠 5 年期线性衰减会过早掐断超额增长跑道，导致系统性低估。但如果在某个阈值（如 $g_{\text{TTM}} > 18\%$）直接硬切换至 10 年模型，又会导致增速从 $17.9\%$ 跳到 $18.1\%$ 时公允价值发生剧烈的阶跃断崖（Cliff Jump）。

为此，系统设计了**10 年期延展模型 + 10 个百分点线性相位混合算法**（注意：**强周期公司 `CYCLICAL_COMPANY` 永远禁止启用 10 年延展**，防止将大宗或存储芯片的周期暴涨外推十年）：

当非周期公司的观测 TTM 增速 $g_{\text{TTM}} > g_{\text{cap}}$（成熟公司 $g_{\text{cap}} = 18\%$，高增长软件 $g_{\text{cap}} = 35\%$）时，系统额外构建一套 **10 年期 DCF**（$y = 1, \dots, 10$）：首年增速取 $g_{1,10} = \min(g_{\text{TTM}}, 50\%)$，在 10 年内线性衰减至 $g_\infty$：

$$g_{y,10} = g_{1,10} + \frac{y - 1}{9}(g_\infty - g_{1,10}), \quad m_{y,10} = m_0 + \frac{y}{10}(m_5 - m_0), \quad \text{Shares}_{10} = \text{Shares}_0(1 + d)^{10}$$

随后根据 $g_{\text{TTM}}$ 超出上限 $g_{\text{cap}}$ 的幅度，在 $10\text{pp}$ 的过渡带宽内计算连续混合权重 $w \in [0, 1]$（即成熟公司在 $18\% \to 28\%$ 之间平滑过渡，高增长软件在 $35\% \to 45\%$ 之间平滑过渡），加权合成最终头条公允价值 $\text{FV}_{\text{headline}}$：

$$w = \text{clamp}\left(\frac{g_{\text{TTM}} - g_{\text{cap}}}{0.10},\; 0,\; 1\right), \quad \text{FV}_{\text{headline}} = (1 - w)\,\text{FV}_5 + w\,\text{FV}_{10}$$

### 3.7 80 步二分法反向 DCF 求解器与极限溢价倍数（Reverse DCF Solver）

正向 DCF 给出的是“在保守锚定假设下值多少钱”，而 CHAINSTOX 真正用于核心估值定性的武器是**反向 DCF（`_reverse_dcf` 与 `_blended_reverse`）**：固定当前的基准 $\text{WACC}$、第 5 年目标利润率 $m_5$、永续增长率 $g_\infty$ 与稀释率 $d$，将每股估值视为首年收入增速 $g_1$ 的单调连续函数 $V(g_1)$（当启用混合权重 $w > 0$ 时，$V(g_1) = (1 - w)\text{FV}_5(g_1) + w\text{FV}_{10}(g_1)$），反解使内在价值恰好等于当前二级市场股价 $P_{\text{mkt}}$ 的隐含首年增速 $g_1^*$：

$$f(g_1^*) = V(g_1^*) - P_{\text{mkt}} = 0, \quad g_1^* \in [-0.20,\; +0.50]$$

求解器在闭区间 $[a, b] = [-20\%, +50\%]$ 上执行确定性数值求根：

1. **区间包围性检验（Bracketing Check）**：先计算区间端点函数值 $f(-0.20)$ 与 $f(+0.50)$。
   - 若 $f(-0.20) \cdot f(+0.50) > 0$，说明即便首年收入暴跌 $20\%$ 估值仍高于现价（极端深度折价），或者即便首年暴增 $50\%$ 估值仍低于现价（极端预期泡沫）。此时不抛异常，而是干净返回解析状态 `NO_ECONOMIC_SOLUTION`。
   - 尤其当 $P_{\text{mkt}} > V(+0.50)$ 时，合成层会进一步计算**极限溢价倍数（`price_to_max_case`）**：
     $$M_{\text{stretch}} = \frac{P_{\text{mkt}}}{V(+0.50)}$$
     直接向用户量化展示：“当前股价是即便首年增长 $50\%$ 所能支撑的最高基本面价值的 $M_{\text{stretch}}$ 倍”（例如 `PLTR` 实测达 $4.9\times$）。
2. **80 步二分逼近（Bisection Iteration）**：若根被成功包围，执行最多 80 次二分迭代。每次取中点 $c = (a + b)/2$，只要 $|V(c) - P_{\text{mkt}}| \le \$0.005/\text{股}$ 即提前收敛；80 次迭代可将区间宽度压缩至 $0.70 / 2^{80} \approx 5.8 \times 10^{-25}$，在机器浮点精度上绝对收敛。若收敛解距区间边界不足 $10^{-6}$，标记为 `BOUNDARY_SOLUTION`。
3. **隐含 5 年期复合增速转换**：求出 $g_1^*$ 后，代入线性衰减轨迹算出对应的前 5 年隐含收入复合年均增长率 $\text{CAGR}_{\text{implied}, 5\text{Y}}$（混合模式下按 $(1 - w)\text{CAGR}_5 + w\text{CAGR}_{10, 1..5}$ 加权），作为与现实世界增长率直接对话的统一标尺。

### 3.8 特殊资产估值桥接：银行隐含 ROE、跨币种 ADR 与交互式 What-If

针对不适用标准美元普通股工业 DCF 的场景，系统内置了三套专用数学桥接器：

1. **金融机构：单阶段合理市净率反推隐含 ROE（`bank_implied_roe`）**
   对于银行与资产负债表型金融机构（如 `JPM`、`BAC`），以账面净资产 $B$（剔除商誉影响或按普通股权益每股账面价值计算）与股权成本 $K_e = R_f + 0.045\beta$ 为锚，利用永续戈登权益关系式反解当前市净率 $P/B$ 所要求的隐含可持续净资产收益率 $\text{ROE}_{\text{implied}}$（设永续增长率 $g = 2.5\%$）：
   $$\frac{P}{B} = \frac{\text{ROE} - g}{K_e - g} \implies \text{ROE}_{\text{implied}} = g + \frac{P}{B}(K_e - g)$$
   同时用最新财年归母净利润除以期初期末平均普通股权益计算真实赚取的 $\text{ROE}_{\text{latest}} = \frac{\text{NI}_0}{(E_0 + E_{-1})/2}$，以 $\pm 2.0\text{pp}$（`ROE_BAND = 0.02`）作为合理定价带宽：若 $\text{ROE}_{\text{implied}} > \text{ROE}_{\text{latest}} + 2\text{pp}$，判定市场计入了激进的盈利扩张溢价；若低于 $\text{ROE}_{\text{latest}} - 2\text{pp}$，判定市场正在对信贷周期恶化进行折价。

2. **跨币种与存托凭证公司级汇率桥接（`_company_level_bridge` 与 [security_units.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/security_units.py)）**
   以台积电（`TSM`）为例，其美股交易价格为美元计价的美国存托凭证（USD ADS，每份 ADS 代表 5 股台股普通股），而其财务报表以新台币（TWD）和约 259 亿股普通股为单位披露。若直接将 TWD 现金流除以普通股股数再与 USD 股价对比，会产生百倍量级的单位灾难。
   - 首先，`valuation_unit_gate()` 比对 `financialCurrency` 与 `quoteCurrency`，一旦不等立即拦截常规每股路径。
   - 随后，`_company_level_bridge()` 拉取实时即期汇率 $\text{FX}_{\text{fin}\to\text{quote}}$，将美股总市值换算回财报本位币总市值 $\text{MCap}_{\text{fin}} = \text{MCap}_{\text{quote}} / \text{FX}$，再除以财报披露的普通股总数，得到本位币口径下的等效单股价格 $P_{\text{model}} = \text{MCap}_{\text{fin}} / \text{Shares}_{\text{stmt}}$。
   - 估值引擎在纯本位币（如 TWD）空间内完成全套 DCF 与反向 DCF，最后乘以缩放因子 $\lambda = P_{\text{quote}} / P_{\text{model}}$（自动同时吸收了汇率与 ADS 换股比例）映射回美股投资者直观可见的美元每 ADS 内在价值。此外，[security_units.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/security_units.py) 还维护了一套更严格的显式换股比例契约（`per_ads_value`），要求显式核验存托比率生效日期与同日汇率时间戳。

3. **交互式参数沙盒重算（[valuation_what_if.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/valuation_what_if.py)）**
   前端允许用户拖动滑块自定义四大核心假设：$g_1 \in [-20\%, 50\%]$、$m_5 \in [2\%, 50\%]$、$\text{WACC} \in [5.5\%, 18\%]$、$g_\infty \in [0\%, 4.5\%]$ 及预测期（5 年或 10 年）。沙盒复用同一套底层 `_dcf` 与 `_reverse_dcf` 内核，不仅实时返回自定义假设下的每股价值 $\text{FV}_{\text{custom}}$，还会重新反解“在用户设定的 WACC 与利润率下，当前股价需要多高的增长率才能回本”。

### 3.9 内部不变式门控（Fail-Closed Validation Gate, `_validate`）

每一次估值计算完毕后，在向外暴露任何数字之前，必须通过 `_validate()` 的八项数学不变式硬核验：
1. 显式期现值加总与逐年折现之和误差 $< 10^{-2}$；
2. Gordon 终值恒等式复算一致；
3. $\text{EquityValue} = \text{EV} + \text{Cash} - \text{Debt} - \text{SeniorClaims}$ 恒等式精确成立；
4. 基准与期末股数严格大于零；
5. 三情景严格满足单调序关系 $\text{FV}_{\text{Bear}} \le \text{FV}_{\text{Base}} \le \text{FV}_{\text{Bull}}$；
6. 所有情景满足收敛条件 $\text{WACC} > g_\infty$；
7. $5 \times 4$ 敏感性矩阵（WACC 跨度 $\pm 2\text{pp}$，永续增长率跨度 $1.5\% \sim 3.0\%$）在行与列两个方向上严格单调（WACC 越高估值越低，$g_\infty$ 越高估值越高）；
8. SBC 扣费与股本稀释未发生双重计算。

任一关键不变式违背，系统立即将状态置为 `FAILED` 并清空所有对外估值字段，确保绝不向前端泄漏数学自相矛盾的数字。

---

## 4. 公司经济学本体论、证据契约与 SEC 运营信号（Company Economics & Epistemic Contracts）

估值模型只能看见货币化的历史财务结果，却看不见商业模式的物理约束。CHAINSTOX 在 DCF 旁侧构建了一套**只读审查式（`mutates_dcf_inputs = False`）**的公司经济学与证据充分性引擎。

### 4.1 16 类商业原型分类器与增量单位经济学（[company_economics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics.py)）

系统在 [company_economics_registry.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics_registry.py) 中定义了 **16 种商业经济学原型**（包括 `ENTERPRISE_AI_SOFTWARE`、`TRADITIONAL_SAAS`、`FABLESS_SEMICONDUCTOR`、`SEMICONDUCTOR_FOUNDRY`、`SEMICONDUCTOR_EQUIPMENT`、`HYPERSCALER_CLOUD_PLATFORM`、`CONSUMER_PLATFORM`、`RETAIL_PHYSICAL_NETWORK`、`BANK`、`INDUSTRIAL`、`PHARMA_BIOTECH`、`COMMODITY_PRODUCER`、`PAYMENT_NETWORK`、`MARKETPLACE_PLATFORM`、`UTILITY_INFRASTRUCTURE` 与兜底 `GENERIC_OPERATING_COMPANY`）。分类器综合行业代码、业务文本特征词权重、毛利率、营业利润率与资本密集度（$\text{CapEx}/\text{Revenue}$）自动打分归类；特殊跨界巨头通过纯声明式字典 `company_economics_overrides.py` 指定（代码库静态测试严禁编写针对单一股票代码的特判函数）。

针对每种原型，引擎计算专属的经营杠杆与扩张质量指标。例如仅在营收正增长（$\Delta\text{Rev} > 0$）时计算**增量营业利润率**与**增量自由现金流利润率**（防止营收萎缩时负负得正产生虚假高增量利润率）：

$$m_{\text{EBIT, inc}} = \frac{\text{EBIT}_0 - \text{EBIT}_{-1}}{\text{Rev}_0 - \text{Rev}_{-1}}, \quad m_{\text{FCF, inc}} = \frac{\text{FCF}_0 - \text{FCF}_{-1}}{\text{Rev}_0 - \text{Rev}_{-1}} \quad (\text{仅当 } \text{Rev}_0 > \text{Rev}_{-1})$$

同时针对硬件/半导体原型监测库存背离度 $(g_{\text{Inventory}} - g_{\text{Revenue}})$，针对云巨头监测资本开支转化差 $(g_{\text{Revenue}} - g_{\text{CapEx}})$，用公司真实经营轨迹去审计 DCF 模型的目标利润率假设是否脱离现实。

### 4.2 Phase 7 认识论证据契约与瓶颈充分性矩阵（[evidence_contracts.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/evidence_contracts.py)）

传统研报常犯的逻辑谬误是“用间接代理指标武断宣称因果瓶颈”——例如看到某芯片公司资本开支大增，就断言“当前增长受限于产能而非需求”。[evidence_contracts.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/evidence_contracts.py) 将每一条论据封装为严格区分来源状态（`VERIFIED_STRUCTURED`、`VERIFIED_FILING_KPI`、`MACHINE_EXTRACTED`）、直接性（`DIRECT_FACT`、`PROXY`、`INFERENCE`）与因果等级（默认锁死为 `ASSOCIATION_ONLY`）的 `EvidenceEnvelope`。

在判定公司主要增长瓶颈（需求受限 `DEMAND` vs 产能受限 `CAPACITY` vs 资本受限 `CAPITAL`）时，状态机强制执行以下认识论边界：
- 财务报表代理指标（`Directness.PROXY`，如存货周转、CapEx 强度）最多只能将某类约束提升至 `POTENTIALLY_BINDING`（潜在约束），**在数学规则上永远无权确立 `OBSERVED_BINDING`（已证实绑定约束）**。
- 只有经过人工核验或结构化披露的直接经营事实（`Directness.DIRECT_FACT`）才能确立绑定瓶颈；若缺乏经批准的充分性规则，系统宁可诚实输出 `ConstraintType.UNKNOWN`，也绝不编造因果故事。

### 4.3 Phase 8 运营序列可比性门控与对称 Shapley 收入分解（[operational_research.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operational_research.py)）

当分析客户数 $N$ 与单客平均收入 $\text{ARPC}$ 对总营收 $R = N \times \text{ARPC}$ 的驱动贡献时，系统首先对 [operational_series.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/operational_series.json) 中的披露序列执行 **10 项严格可比性核验**（同一发行人、同一合并口径、同一指标定义版本、同一单位与币种、报告期天数偏差 $\le 8$ 天、相邻财季连续无跳期）。一旦公司更改了“活跃客户”统计口径，系统立即阻断跨期增速计算。

对于通过可比性核验的序列，若采用朴素分解 $\Delta R \approx \Delta N \cdot \text{ARPC}_0 + \Delta\text{ARPC} \cdot N_0$，会留下交叉余项 $\Delta N \cdot \Delta\text{ARPC}$，导致量价贡献之和不等于实际总营收增量。CHAINSTOX 采用合作博弈论中的**二元对称 Shapley 值分解（中点均值法）**，将交叉项精确平分，确保量价驱动项之和零残差恒等于总收入变动：

$$\Delta R_{\text{Volume}} = (N_1 - N_0)\,\frac{\text{ARPC}_0 + \text{ARPC}_1}{2}, \quad \Delta R_{\text{Price/Mix}} = (\text{ARPC}_1 - \text{ARPC}_0)\,\frac{N_0 + N_1}{2}$$

$$\Delta R_{\text{Volume}} + \Delta R_{\text{Price/Mix}} \equiv N_1 \text{ARPC}_1 - N_0 \text{ARPC}_0 = R_1 - R_0$$

### 4.4 SEC XBRL 原生运营前瞻信号与季报阅读器（[operating_metrics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operating_metrics.py) & [quarterly_read.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/quarterly_read.py)）

1. **标签切换感知的 XBRL 运营信号提取（`operating_metrics.py`）**：直接从 SEC `companyfacts` 提取八大底层科目：剩余履约义务/积压订单（RPO / Backlog）、递延收入/客户预收款、存货、应收账款、银行存款、银行贷款、资本开支与研发费用。针对美股公司常在不同年份切换 US-GAAP 细分标签的问题，算法按**最新提交日期（Newest Filing Date）优先**动态选取活跃概念标签，并与完全对齐的同期销售增速比较（设定显著性剪刀差阈值 `GAP = 10pp`）：
   - 若积压订单（RPO）或客户预收款同比增速领先当期营收增速 $> +10\text{pp}$，触发正向先行信号 `Demand building`（在手需求蓄水池扩张）；若落后 $< -10\text{pp}$，触发 `Backlog thinning`（消耗存量老单）。
   - 若存货或应收账款同比增速超出当期营收增速 $> +10\text{pp}$，触发警示信号 `Operating strain`（渠道积压或回款放缓），并同步计算季度周转天数 $\text{Days} = \frac{\text{Balance}}{\text{QuarterSales}} \times 91.25$。
   - 对银行股专门比对贷款增速与存款增速的匹配度，监测流动性存贷比压力。

2. **动态基数自适应季报阅读器（`quarterly_read.py`）**：
   - **资产负债表健康度**：对非金融企业，当滚动 TTM $\text{FCF} > 0$ 且处于净现金状态或 $\text{NetDebt}/\text{EBITDA} < 2.0\times$ 时评定为 `STRONG`；当 $\text{FCF} < 0$ 或 $\text{NetDebt}/\text{EBITDA} > 4.0\times$ 时评定为 `WEAK`。
   - **比例自适应增长拐点判定**：如果固定把“收入增速下滑 $3\text{pp}$”判为基本面恶化，一家增速从 $55\%$ 自然放缓到 $51\%$ 的高景气巨头就会被误报为基本面转弱。算法要求收入增速变动幅度必须同时突破绝对底线（$3\text{pp}$）与前值基数的 $20\%$，或同比营业利润率变动超过 $1\text{pp}$，才认定发生实质性基本面拐点：
     $$|\Delta g_{\text{sales}}| > \max\big(0.03,\; 0.20 \cdot |g_{\text{sales, prior}}|\big) \quad \text{或} \quad |\Delta m_{\text{op, YoY}}| > 0.01$$
   - **异常非经常性盈利过滤（`OUTSIZED_SURPRISE = 0.50`）**：当单季 EPS 超预期幅度 $\ge 50\%$ 时，系统不会盲目吹捧“业绩狂飙”，而是自动标记可能混入了税项冲回、诉讼和解或公允价值变动等一次性非经常性损益。

---

## 5. 两阶段正交化股价归因与宏观暴露实证门控（Two-Stage Orthogonalized Price Attribution）

当一只股票在过去 1 个月或 3 个月上涨 $20\%$ 时，究竟有多少来自宏观利率/美元顺风，有多少来自大盘与板块贝塔，又有多少是真正的公司特质事件（Idiosyncratic Alpha）？

如果直接把个股收益率对宏观因子、标普 500（`SPY`）以及市值加权行业 ETF（如科技 `XLK` 或半导体 `SMH`）做多元线性回归，会遭遇两个致命的计量经济学陷阱：
1. **多重共线性吞噬宏观效应**：宏观利率冲击本身就是通过驱动 `SPY` 和行业指数来传导的；直接回归会让 `SPY` 抢走本属于宏观因子的解释力。
2. **巨头自我回归（Mega-Cap Self-Explanation）**：`NVDA` 在市值加权 `SMH`/`XLK` 中占比超 $20\%$，用 `SMH` 解释 `NVDA` 相当于“用自己解释自己”，人为抹杀真实的公司特质波动。

CHAINSTOX 通过 [exposure_map.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/exposure_map.py) 与 [price_attribution.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/price_attribution.py) 联手解决了这两个问题。

### 5.1 宏观暴露实证门控（[exposure_map.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/exposure_map.py)）

首先，系统建立 16 种商业原型到宏观因子的先验理论映射（如高增长软件暴露于实际利率与信用利差，大宗商品生产商暴露于原油、黄金与美元）。但**任何先验映射未经实证确认前不得全权采信**：验证脚本拉取过去 5 年（261 个完整周五收盘周 `W-FRI`）的**等权重行业 ETF**（如等权半导体 `XSD`、等权软件 `XSW`、等权科技 `RSPT`）相对于等权标普 500（`RSP`）的超额周收益率，对每个候选宏观因子进行单变量与多变量回归：

- **`CONFIRMED`（实证确认）**：回归系数符号与经济学先验完全一致、全样本 $|t| \ge 2.0$，且在滚动 52 周窗口内符号一致率 $\ge 60\%$。
- **`DOWNGRADED`（实证证伪并剔除）**：全样本 $|t| \ge 2.0$ 但符号与先验完全相反——直接从归因方程中剥离，绝不强行拟合错误先验。例如在真实生产验证集 [exposure_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/exposure_validation.json) 中，“大宗商品生产商受强美元压制”（实测 $t = +3.00$ 呈显著同向变动）以及“房地产板块信用利差先验”（实测 $t = -5.13$ 方向相反）均被实证检验器自动判为 `DOWNGRADED` 并从下游投票与归因中除名；软件、半导体与云巨头对长端利率的线性 Beta 因滚动稳定性不足亦被降权为 `WEAK`。

### 5.2 两阶段正交化 OLS 分解算法（[price_attribution.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/price_attribution.py)）

归因引擎严格采用**完整周五周频对数收益率（`W-FRI`）**（自动剔除尚未走完的本周残缺周线，防止产生“未来周五日期标签”，盘中最新几天的变动由独立的 `_recent_daily_move` 日频桥接器补充），并执行**严格的样本外前置窗口拟合**：若要归因最近 13 周（3M）的股价表现，模型参数仅在**该 13 周之前的 104 周历史窗口**（要求至少 80 个有效周，`MIN_FIT_WEEKS = 80`）上估计，杜绝窗口内过拟合。同时剔除同步结果变量 `VIX`，并将所有市值加权行业基准替换为**等权重行业 ETF**（如 `XLK -> RSPT`、`SMH -> XSD`、`XLY -> RSPD`）。

设个股活跃的实证宏观因子向量为 $F_t \in \mathbb{R}^k$，市场基准周对数收益率为 $M_t$（`SPY`），等权板块相对市场的超额对数收益率为 $D_t = S_{\text{EW}, t} - M_t$：

- **第一阶段：基准正交化清洗（Macro Orthogonalization）**
  在 104 周前置拟合窗内，分别将大盘收益率 $M_t$ 和板块超额收益率 $D_t$ 对宏观因子向量 $F_t$ 做 OLS 回归，提取**已剥离全部宏观影响的纯大盘残差 $M_{\text{clean}, t}$ 与纯板块残差 $S_{\text{clean}, t}$**：
  $$M_t = \alpha_M + F_t^\top \gamma_M + M_{\text{clean}, t}, \quad D_t = \alpha_S + F_t^\top \gamma_S + S_{\text{clean}, t}$$

- **第二阶段：个股四维正交分解（Four-Way Stock Decomposition）**
  将个股周对数收益率 $r_{i,t}$ 对原始宏观因子 $F_t$、纯大盘残差 $M_{\text{clean}, t}$ 及纯板块残差 $S_{\text{clean}, t}$ 进行二阶段 OLS 回归，得到无偏暴露系数与历史特质周残差标准差 $\hat{\sigma}_\varepsilon$：
  $$r_{i,t} = \alpha_i + F_t^\top \hat{\beta}_{i,F} + \hat{\beta}_{i,M} M_{\text{clean}, t} + \hat{\beta}_{i,S} S_{\text{clean}, t} + \varepsilon_{i,t}$$

- **精确加总缩放与特质波动 Z-Score 显著性检验**：
  在目标归因窗口 $W \in \{4\text{周}(1\text{M}),\, 13\text{周}(3\text{M})\}$ 内，利用拟合期估计参数对窗口内各周对数贡献精确求和：$C_{\text{macro}} + C_{\text{market}} + C_{\text{sector}} + C_{\text{company}} = R_{\text{log}}$（其中公司特质项 $C_{\text{company}}$ 包含截距与残差之和，确保四部分在数学上零误差闭合）。为转换成直观的简单百分比收益率且保证四项之和精确等于总简单收益率 $R_{\text{simple}} = e^{R_{\text{log}}} - 1$，引入连续复利映射因子 $\kappa$：
  $$\kappa = \frac{e^{R_{\text{log}}} - 1}{R_{\text{log}}}, \quad \text{DisplayShare}_k = \kappa \cdot C_k \quad \implies \sum_{k} \text{DisplayShare}_k \equiv R_{\text{simple}}$$
  最后，假设周特质残差独立同分布，窗口期累积公司特质对数收益的标准误差为 $\hat{\sigma}_\varepsilon \sqrt{W}$，据此构造标准化特质事件检验统计量 $z$：
  $$z = \frac{C_{\text{company}}}{\hat{\sigma}_\varepsilon \sqrt{W}}$$
  - $|z| < 1.0$：标记为**正常特质噪音（Normal Noise）**，阻止用户为随机波动强找基本面理由；
  - $1.0 \le |z| < 2.0$：标记为**值得关注（Watch）**；
  - $|z| \ge 2.0$：确认为统计显著的**公司特质事件（Company-Specific Event）**，并自动联动过去 90 天的分析师 EPS 预期修正数据进行交叉印证。若前置回归拟合优度 $R^2 < 0.30$，显式标注模型解释力有限。

---

## 6. 宏观、流动性、板块轮动与跨市场计量引擎（Macro & Cross-Border Engines）

系统的自上而下环境感知由七个专业定量模块构成，覆盖美联储与全球五大央行货币政策、27 指标美国通胀管道、标普 500 全成分股盈利集中度、板块拥挤度、韩国半导体外溢以及新加坡影子汇率篮子。

### 6.1 核心市场评分与波动率调整四级板块轮动（[Valuation_model.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Valuation_model.py)）

1. **有界线性映射与宏观复合评分**：基础变化量映射算子定义为 $\mathcal{S}(x, s) = \text{clamp}\left(50 + \frac{\pm x}{s}\cdot 50,\, 0,\, 100\right)$。价格基市场流动性分（`liquidity_score`）、风险偏好分（`risk_score`）与总宏观分（`macro_score`）计算如下：
   $$S_{\text{Liq}} = 0.30 S_{\text{10Y}} + 0.15 S_{\text{FrontEnd}} + 0.25 S_{\text{USD}} + 0.10 S_{\text{Curve}} + 0.20 S_{\text{Credit}}$$
   $$S_{\text{Risk}} = 0.55 S_{\text{VIX}} + 0.45 S_{\text{Credit}}, \quad S_{\text{Macro}} = 0.60 S_{\text{Liq}} + 0.40 S_{\text{Risk}}$$
   在宏观序列同比计算（`latest_yoy`）中，代码强制通过 `YYYY-MM` 日历年月键精确匹配 12 个月前的观测值，而非脆弱地向后倒数 12 行（修复了 FRED 缺失单月 CPI 数据时把 13 个月跨度误算为同比的经典时间序列陷阱）。

2. **跟踪误差调整的四级板块排名（Volatility-Adjusted Sector Tiers）**：
   34 只跨行业/主题 ETF 若混在一起按原始相对涨幅排名，高波动率主题（如半导体、铀矿）在牛市中永远霸榜，低波动率公用事业永远垫底。系统首先将其严格隔离为四个同质竞争层级（`GICS_SECTOR` 11 大一级行业、`INDUSTRY` 细分行业、`THEME` 宏观主题、`ASSET` 跨资产），并在层内采用**年化跟踪误差（Tracking Error）标准化的信息比率式相对强度**进行排名（设窗口期天数为 $w$，超额日收益率为 $d_t = r_{\text{ETF}, t} - r_{\text{SPY}, t}$）：
   $$\text{IR}_{\text{rel}, w} = \frac{\text{RS}_w}{\sigma(d_t)\sqrt{w}}$$

### 6.2 板块内部参与广度与拥挤度门控（[sector_flow.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/sector_flow.py)）

为区分“健康的全面领涨”与“脆弱的顶部抱团”，引擎深入每个板块 ETF 的前十大重仓股，计算 50 日与 200 日均线站上比例（`breadth_50`、`breadth_200`）、20 日成交额在自身过去一年历史中的分位数（`dollar_volume_pct`），以及上涨日成交量与下跌日成交量之比（`up_down_vol_ratio`）。当且仅当以下三个极端条件同时触发时，判定为 **`CROWDED`（高度拥挤）**（满足其二判定为 `EXTENDED`）：

$$\text{Breadth}_{50\text{D}} \ge 0.80 \quad \land \quad \text{DollarVolPct}_{20\text{D}} \ge 0.80 \quad \land \quad \text{RelStrengthPct}_{3\text{M}} \ge 0.67$$

### 6.3 跨资产风险状态机 v2（[risk_regime.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/risk_regime.py)）

引擎同步监测 12 组跨资产 20 日表现（标普市值 `SPY`、标普等权 `RSP`、高动量篮子、半导体 `SMH/SOXX`、防御板块 `XLV/XLP/XLU`、非美市场 `ACWX`、瑞士 `EWL`、高收益信用利差 `HYG-LQD`、`^VIX`、长端美债 `TLT/IEF`、黄金 `GLD`、美元 `UUP`），要求至少 $55\%$ 资产组数据完整才允许发布，并按严重程度执行五级互斥优先级瀑布判定：
1. **`Liquidity / Inflation Stress`（流动性/通胀双杀）**：股债双杀（`SPY` 与 `TLT` 同步显著下跌）伴随美元走强或实际利率跳升；
2. **`Broad Risk-Off`（全面避险）**：大盘与等权指数普跌、信用利差走阔（`HYG < LQD`）、VIX 飙升且防御资产跑赢；
3. **`Narrow Leadership Unwind`（窄基领涨瓦解）**：高动量/半导体篮子大幅跑输等权指数 `RSP`，但整体信用市场未崩溃；
4. **`Healthy Rotation`（健康轮动扩张）**：等权指数 `RSP` 与广谱周期板块同步上涨且跑赢窄基巨头；
5. **`No Dominant Stress`（无主导压力常态）**：v2 新增状态——早期版本将所有未触发危机阈值的交易日默认归入 `Healthy Rotation`，导致过去三年 $88\%$ 的日子被贴上“健康轮动”标签而丧失区分度；v2 将缺乏显著轮动与压力信号的平静期剥离为独立中性常态。

### 6.4 全球央行政策罗盘与概率模型（`Centralbank-Compass/`）

位于嵌套子系统 [scoring.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/scoring.py)、[policy_signal.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/policy_signal.py)、[probability_model.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/probability_model.py) 与 [liquidity.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/liquidity.py) 中，覆盖美（US）、中（CN）、欧（EZ）、日（JP）、新（SG）五大货币当局：

1. **五维反应函数与鹰派现实门控（Realism Gate）**：按央行类型赋予通胀（`inflation`）、劳动力疲软（`-labor`）、增长疲软（`-growth`）、金融压力（`-financial`）与汇率压力（`currency`）五个维度权重，合成政策偏离分。为防止高通胀残留期误判衰退中的央行为加息，代码施加了严格的现实门控：只有当总政策分 $> 28$、通胀确实处于高位或加速，**且**劳动力、增长与金融市场均未出现显著疲软时，才允许输出 `TIGHTENING`（紧缩）。
2. **扩展窗口 L2 正则化多项逻辑回归（Multinomial Logistic Regression）**：针对美联储未来 3 个月与 6 个月的政策走向 $y \in \{\text{EASING}, \text{HOLD}, \text{TIGHTENING}\}$，系统在无前视偏差的扩展时间窗（Expanding Window）上标准化宏观特征 Z-Score 向量 $x_t$，手写梯度下降（学习率 $\eta = 0.08$，L2 正则项 $\lambda = 0.02$，迭代 $700$ 轮）最小化带正则交叉熵损失：
   $$\mathcal{L}(W, b) = -\frac{1}{N}\sum_{t=1}^{N} \ln \frac{e^{w_{y_t}^\top x_t + b_{y_t}}}{\sum_{c} e^{w_c^\top x_t + b_c}} + \frac{\lambda}{2}\|W\|_F^2$$
   当有效历史样本不足 48 期或有效特征少于 5 个时，自动降级为基于 Z-Score 的启发式打分；日本央行（[japan_pressure.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/japan_pressure.py)）则采用针对正常化压力定制的三分类阈值 Softmax 模型。
3. **实际利率拆解与美元潮汐自适应趋势确认（`real_yield.py` & `dollar_tide.py`）**：利用 10 年期 TIPS 实际收益率（`DFII10`）与盈亏平衡通胀率（`T10YIE`）将名义美债利率变动拆解为“通胀预期冲击”、“衰退避险”、“实际利率宽松”或“期限溢价/财政压力”。为避免固定阈值在不同波动率周期失灵，趋势判定要求 3 个月与 1 个月方向同步确认，且 3 个月变动幅度必须突破基于过去 120 个月单月绝对波动中位数构造的**自适应显著性门槛**：
   $$\Delta_{\text{material, rates}} = \max\Big(0.05\text{pp},\; 0.75 \cdot \text{median}_{120\text{M}}(|\Delta_{1\text{M}}|)\Big)$$

### 6.5 美国 27 指标通胀管道、标普 500 盈利集中度与 CME FedWatch 定价

1. **五管道通胀先行分离（[inflation_pressure.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/inflation_pressure.py)）**：整合 FRED、Zillow 租金指数（ZORI）与亚特兰大联储薪资追踪器的 27 项高频指标，按五大传导管道（薪资 `Wages`、居住 `Shelter`、核心服务 `Services`、能源 `Energy`、核心商品 `Goods`）与四大锚定指数（CPI、Core CPI、PCE、Core PCE）分组，严格区分 **1–3 个月近期年化动量**与 **3–6 个月上游先行管道压力**，输出 `Easing`、`Sticky`、`Reaccelerating` 或 `Mixed / Two-sided`。
2. **CIK 去重的标普 500 盈利广度与对数收益拆解（[market_earnings.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_earnings.py) & [market_story.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_story.py)）**：遍历标普 500 全部成分股 SEC XBRL 季报（按 `CIK` 唯一键去重，防止 Alphabet `GOOGL/GOOG` 等双股权结构股票把同一份百亿美元利润重复加总两次），计算拉动全市场 $50\%$ 与 $80\%$ 盈利增量所需的最小公司家数（`k50`、`k80`），并将指数总对数回报精确拆解为盈利增长贡献与估值倍数扩张贡献：
   $$\text{ProfitShare} = \frac{\ln(1 + g_{\text{profit}})}{\ln(1 + r_{\text{index}})}$$
   当 $\text{ProfitShare} \ge 60\%$ 判定为 `PROFIT_LED`（业绩驱动）；当 $\le 40\%$ 或盈利与指数方向背离时判定为 `STORY_LED`（纯估值叙事驱动）。同时利用 30 天联邦基金期货（`ZQ`）按会议所在月份天数权重推导隐含月末有效利率，计算下次 FOMC 降息/按兵不动/加息的精确市场隐含概率。

### 6.6 韩国 KOSPI 小波去噪、Bonferroni-Granger 因果与 GARCH 监测器（[KOSPI_Backend_v2.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/KOSPI/KOSPI_Backend_v2.py)）

作为全球半导体与亚太制造业周期的金丝雀，KOSPI 子引擎对汇集汇率、美股费城半导体、内存代理指标与宏观利差的候选信号执行四步计量流水线：
1. **Daubechies-4 三层离散小波去噪（Wavelet Denoising）**：对对数差分序列进行 `db4` 小波 3 层分解（`pywt.wavedec`），清零高频细节系数 $D_1, D_2, D_3$，仅保留低频近似主干 $A_3$ 重构趋势序列，并计算信噪比 $\text{SNR} = \text{Var}(\text{Signal}) / \text{Var}(\text{Noise})$。
2. **多重比较校正的 Granger 因果检验**：在滞后阶数 $l \in \{1,\dots,7\}$ 上检验候选因子对 KOSPI 的单向预测力，取最小 $p$ 值并施加严格的 **Bonferroni 多重检验惩罚**，防止 7 次滞后搜索带来的假阳性：
   $$p_{\text{adj}} = \min\Big(7 \cdot \min_{l \in \{1..7\}} p_l,\; 1.0\Big)$$
3. **综合先行指数合成**：结合 Granger 得分、相关系数得分与 OLS 解释度 $R^2$ 得分，乘以统计显著性折扣因子 $(1 - p_{\text{adj}})$：
   $$\text{CompositeScore} = \big(\text{Pts}_{\text{Granger}} + \text{Pts}_{\text{Corr}} + \text{Pts}_{R^2}\big)(1 - p_{\text{adj}})$$
4. **GARCH(1,1) 条件异方差波动率聚类监测**：对指数日收益率拟合 $\sigma_t^2 = \omega + \alpha_1 \epsilon_{t-1}^2 + \beta_1 \sigma_{t-1}^2$，计算波动率持续性 $(\alpha_1 + \beta_1)$；当最新条件波动率 $\sigma_t > 1.3 \bar{\sigma}$ 时触发高波动率聚集警报。

### 6.7 新加坡金管局影子 S\$NEER 篮子权重反演（`NEER/`）

新加坡金管局（MAS）以名义有效汇率（S\$NEER）斜率、宽度与中枢管理货币政策，但从不公开一篮子货币的具体权重。[basket_inference.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/NEER/basket_inference.py) 与 [policy_band.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/NEER/policy_band.py) 实现了经典的 **Frankel-Wei 约束最小二乘篮子权重反演**：

以瑞士法郎（`CHF`）为独立外部计价标准（Numeraire），对 12 种贸易伙伴货币构造周对数收益率，在**向后平移 1 天（零前视偏差）的 104 周滚动窗口**上，使用序列最小二乘规划（SLSQP）求解带凸包约束的回归方程：

$$\min_{c,\, w} \sum_{t} \left( \Delta \ln(\text{CHF/SGD})_t - c - \sum_{k=1}^{12} w_k \Delta \ln(\text{CHF/CCY}_k)_t \right)^2 \quad \text{s.t.} \quad w_k \ge 0,\; \sum_{k=1}^{12} w_k = 1$$

将反演出的时变权重链式几何复利拼接为影子 S\$NEER 指数，并叠加根据历次 MAS 货币政策声明（MPS）斜率构建的分段对数线性政策带（中枢上下 $\pm 2.0\%$）。值得注意的是，研发团队随后编写 [neer_safe_haven.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/neer_safe_haven.py) 对该指数进行了 252 周实证检验，发现其与 VIX 呈负相关（$r = -0.20$）、与标普 500 呈顺周期正相关（$r = +0.17$），证伪了“新元可作为全球股市避险指标”的假设，因而主动将其从全球环境主层（`environment.py`）中移出，仅保留为区域货币监测工具——这正是系统“实证自检”哲学的直接体现。

### 6.8 统一环境层与日元套息交易“燃料+扳机”双层开关（[environment.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/environment.py)）

[environment.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/environment.py) 将 11 个核心宏观因子统一转换为自身历史分位数（$\ge 0.67$ 判为上行，$\le 0.33$ 判为下行，要求至少 60 个历史观测值），将央行政策流动性（Policy Liquidity）与市场价格流动性（Market Liquidity）并列展示而不强行平均，并针对 2024 年 8 月式的跨市场闪崩构建了**日元套息平仓风险（Yen Carry Unwind）双层监测器**：
- **尾部风险开关（Coincident Switch）**：非线性二元判定——一旦 `USD/JPY` 3 个月跌幅超过 $-3\%$ **或** `VIX > 24`，立即亮起 `UNWIND_RISK`（绝不用温和的线性分位数平滑尾部断裂风险）。
- **“燃料 + 扳机”前置预警（Fuel + Trigger Early Warning）**：分别追踪平仓燃料（美日 10 年期国债利差 $\ge 2.0\text{pp}$、CFTC 杠杆基金日元净空头拥挤度）与催化扳机（日元短期急升、未来 21 天内存在日本央行议息会议 MPM），在踩踏发生前识别脆弱结构。

---

## 7. 六轴判断卡合成协议与实证自我证伪闭环（6-Axis Synthesis & Empirical Self-Pruning）

所有宏观、价格、基本面与估值结果最终汇入 [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) 生成单公司判断卡。

### 7.1 三周期六轴正交架构与四大家族来源追踪

判断卡严格按决策时间跨度划分为六个互不合并的坐标轴，并显式标注每个轴底层消耗的**独立信息家族**（`price` 价格、`fundamentals` 财报基本面、`macro_data` 宏观数据、`valuation` 估值模型），防止用户把三个由同一根大阳线驱动的指标误认为三重独立验证：

| 时间维度 | 坐标轴标识 | 信息家族来源 | 核心度量算法与判定职责 |
| :--- | :--- | :--- | :--- |
| **战术层（1–3M）** | `flow`（相对资金动量） | `price` | 仅保留经 IC 检验有效的 1 个月相对强弱 `rel_1m`（自动剪除无效中长期动量） |
| **战术层（1–3M）** | `crowding`（板块拥挤度） | `price` | 所属板块前十重仓广度、20D 成交额历史分位与上下行量比综合门控 |
| **周期层（6–12M）** | `macro`（宏观顺逆风） | `macro_data` | 原型实证确认因子（`CONFIRMED`）当前所处环境顺风/逆风净平衡及尾部风险开关 |
| **周期层（6–12M）** | `expectations`（预期修正） | `fundamentals` | 动态财年（距财年末 $\ge 182.5$ 天取 `0y`，否则自动切 `+1y`）过去 90 天 EPS 一致预期修正净方向 |
| **周期层（6–12M）** | `fundamentals`（经营与财务质量） | `fundamentals` | 季报营收/利润率拐点、资产负债表杠杆健康度与 SEC XBRL 积压订单/存货剪刀差 |
| **结构层（3–5Y）** | `valuation`（隐含预期差） | `valuation` | 反向 DCF 隐含 5Y CAGR 对比“5 年线性衰减后”的历史与一致预期参考带 |

### 7.2 衰减增长参考带（Faded Growth Reference Band）与 `±3pp` 迟滞防抖（Hysteresis）

1. **同口径衰减参考带构造**：分析师给出的共识增速通常是未来 2 年的短期增速，而反向 DCF 解出的是包含第 3–5 年向稳态（$2.5\%$）自然衰减的 5 年期复合增速。如果直接拿未衰减的 2 年高增速去和 5 年隐含 CAGR 比，会让昂贵的股票看起来“很合理”。因此，代码将 2 年期分析师共识增速 $r_{\text{cons}}$ 与 3 年历史复合增速 $r_{\text{hist}}$ 统一按相同的 5 年线性衰减规则折算为等效 5 年期复合参考值 $r_{\text{faded}}$：
   $$r_{\text{faded}}(r) = \left[ \prod_{t=0}^{4} \left(1 + r + \frac{t}{4}(0.025 - r)\right) \right]^{1/5} - 1$$
   取两者的区间包络并外扩 $\pm 5\text{pp}$ 构成合理预期带 $[\min(r_{\text{faded}}) - 0.05,\; \max(r_{\text{faded}}) + 0.05]$：若股价隐含增速高于上界，判定为 `Pricing in faster growth`（透支高增长）；若低于下界，判定为 `Discounted`（悲观折价）；落入带内则为 `Roughly in line`。

2. **规则版本感知的迟滞防抖门控（`steady_reading`, `HOLD_PP = 3.0`）**：为防止股价在阈值边界附近每天微涨微跌 $0.5\%$ 就导致估值结论在“合理”与“偏贵”之间反复横跳（Flip-Flopping），系统读取前一日历史快照：在同一套规则版本（`VERDICT_RULES_VERSION`）下，只有当隐含增速跨越阈值边界超过 **$3.0\text{pp}$** 的确认缓冲区时，才允许切换定性标签；同时精确标记每一次结论变化究竟源于公司真实数据变动（`change_origin = "COMPANY"`）还是系统算法升级（`change_origin = "RULES"`）。

### 7.3 三大实证自我证伪闸门（Empirical Self-Auditing Harnesses）

CHAINSTOX 最具突破性的设计在于：它编写了专门的统计回测法庭来审判自己的信号，并将未通过审判的模块直接在生产代码中静音：

1. **横截面与时间序列信号检验器（`signal_validation.py` / [signal_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/signal_validation.json)）**：
   - 在横截面股票池上计算各技术指标对未来非重叠窗口超额收益的 Spearman 秩相关系数（Rank IC）：结果发现 `rel_1m` 具有统计显著的正向预测力（$\text{IC} = +0.086,\, t = 2.32$），而传统的 3 个月相对强弱 `rel_3m`、6 个月相对强弱 `rel_6m` 以及均线广度 `breadth_50`、`breadth_200` 的 $|t| < 1.0$，胜率仅在 $0.47 \sim 0.53$ 之间随机游走。生产代码 [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) 直接读取该验证表，**自动将 `NO_INFORMATION` 信号从 `flow` 轴剔除**。
   - 在时间序列宏观分检验中，验证器发现原本设计的 `vix_score`（高 VIX 映射为低分看空）与未来收益呈显著负相关（$r = -0.35,\, t = -2.17$），而原始 VIX 绝对水位反而与远期回报呈正相关（恐慌见底效应，$r = +0.44,\, t = +2.78$）。系统立即将 `vix_score` 标记为 `REVERSED`，从方向性信号降级为纯背景展示（`context`）。

2. **2005–2026 宏观类比与行业动量样本外证伪（`scenario_validation.py` / [scenario_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/scenario_validation.json)）**：
   对 8 套常见的宏观历史相似期匹配（Macro Analogs）与板块动量外推策略进行长达 21 年的无前视滚动检验。结果显示 **8 套策略中 0 套在统计上显著击败朴素基准**（例如宏观历史相似期预测大盘上涨胜率为 $71.1\%$，看似很高，但同期美股无脑永远看涨的自然基准胜率高达 $73.6\%$）。据此，[market_story.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_story.py) 直接关闭了方向性板块涨跌预测，拒绝向用户输出伪科学胜率。

3. **零回填前瞻账本追踪器（[track_record.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/track_record.py)）**：
   系统绝不用修改后的新规则去回测旧历史来粉饰战绩，而是仅记录真实上线后每日生成的 `LIVE` 判断。为消除“同一只股票连续 60 天维持同一评级”带来的样本自相关膨胀，算法将连续相同标签折叠为一个独立的**判断周期（Spell）**，仅以首次发出该标签当日收盘价为起点，考核其在 21、63、126、252 个交易日后相对于 `SPY` 的真实超额收益；在积累满至少 10 家公司、20 个到期独立周期之前，状态严格锁定为 `COLLECTING`（样本积累中）。

---

## 8. 系统工程运作、混合运行时与确定性 AI 防护墙（System Operations & Runtime Architecture）

本节详细阐述 CHAINSTOX 在生产环境中的进程调度、缓存一致性协议、不可变时间序列存储以及针对大语言模型的六重确定性拦截机制。

### 8.1 后台每日刷新守护进程与原子快照协议（[daily_refresh.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/daily_refresh.py)）

系统的数据新鲜度由可独立常驻或定时触发的编排器 `daily_refresh.py` 驱动，标准流水线按严格拓扑顺序执行 6 个阶段：

```mermaid
sequenceDiagram
    participant Cron as "daily_refresh.py 守护进程"
    participant Core as "宏观与核心市场引擎"
    participant Card as "company_verdict.py 估值与归因"
    participant Gate as "llm_gateway.py + ai_checks.py"
    participant Disk as ".cache/ 与 SignalStore 账本"
    participant Web as "Next.js python-runtime.ts"

    Cron->>Disk: 1. 备份 core-market.json 为 core-market.prev.json
    Cron->>Core: 2. 刷新跨资产行情、宏观管道、风险状态与标普盈利表
    Core->>Disk: 原子写入 (.tmp -> rename) 核心快照并更新 mtimeMs
    Cron->>Card: 3. 遍历观察池逐一计算 DCF / 反向 DCF / 正交归因 / 六轴判断卡
    Card->>Disk: 追加写入 data/history/ LIVE 不可变 JSONL 账本
    Cron->>Gate: 4. 读取 SEC 原生 MD&A 文本，调用受限 LLM 生成辅助解读
    Gate->>Gate: 执行 6 重确定性反幻觉与反心算核验 (失败则重试一次或回退纯 Python 结论)
    Gate->>Disk: 缓存通过核验的 AI 注释与工作台预计算视图
    Cron->>Disk: 5. 运行 track_record.py 结算到期历史 Spell 真实胜率
    Web->>Disk: 6. 检测 core-market.json mtimeMs 变化，自动失效 L1 内存缓存并毫秒级响应
```

所有磁盘缓存均遵循**写临时文件后 POSIX 原子重命名（Write-to-`.tmp` & Atomic Rename）**协议，并每 4 秒将执行进度百分比与当前步骤写入 `.cache/daily/status.json`，确保前端在后台长达数分钟的重算过程中永远不会读到写了一半的损坏 JSON。

### 8.2 追加写不可变历史账本（Append-Only `SignalStore`）

为彻底杜绝量化系统中最常见的“事后重跑覆盖历史判断”，`signal_history.py` 采用按分区隔离的追加写 JSONL 日志存储（`data/history/`）。每一条写入记录携带显式来源戳：`source = "LIVE"`（当日实时产出）或 `source = "BACKFILL"`（离线历史回填）。同一日期与同一键下的 `LIVE` 记录一旦落盘即具不可变性，重跑脚本不会覆盖当日最初生成的真实信号，从而为 `track_record.py` 和“今日变化对比（What Changed Since Yesterday）”提供可审计的时点证据链。

### 8.3 Next.js 与 Python 子进程沙盒桥接及三级 SWR 缓存（[python-runtime.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/lib/python-runtime.ts)）

系统包含两套后端接口表面：一套是早期的独立 FastAPI 命令行包装层（[api/main.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/api/main.py)），另一套是当前生产前端实际依赖的高性能 **Next.js App Router 内置运行时桥接层**（[frontend/app/api/research/route.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/app/api/research/route.ts) 与 [python-runtime.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/lib/python-runtime.ts)）：

1. **白名单零 Shell 注入子进程沙盒**：Node.js 仅允许调用显式注册在白名单中的 Python 入口脚本（主要为统一门面 [research_system.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/research_system.py)），通过 `execFile("python3", ["-B", scriptPath, ...args])` 直接传递参数数组（不经过 `/bin/sh` 解析，彻底免疫命令行注入），同时对股票代码执行严格正则白名单过滤。
2. **基于文件时间戳的跨进程三级缓存与 `<10ms` 零 Python 直读路径**：
   - **L1（Node 进程内存 RAM 缓存）**：每次读取前仅执行一次极轻量的 `fs.stat(".cache/research/core-market.json")` 检查 `mtimeMs`。只要后台 `daily_refresh.py` 完成了新一轮原子替换，`mtimeMs` 改变即刻在毫秒级触发全量 L1 内存缓存自动失效。
   - **L2（`.cache/` 本地磁盘预计算快照）**：首页仪表盘（`loadToday`）、已缓存个股判断卡（`readCachedVerdict`）与全市场股票搜索（`searchTickers`）由 TypeScript 直接解析磁盘 JSON 快照返回，**完全绕过 Python 解释器启动开销，响应延迟低于 `10ms`**；仅在查询未缓存冷门股票或运行实时自定义 What-If 时按需拉起 Python 子进程（配合 `stale-while-revalidate` 后台静默刷新）。
   - **L3（随包内置静态兜底快照）**：当全新环境无网络且无缓存时，回退至版本库内置基准快照以保证 UI 结构完整。
3. **跨组件原子快照对齐（Atomic Snapshot Reconciliation）**：前端刷新时通过比对全局 `snapshotKey`（数据生成时间戳与核心哈希），保证宏观环境条、六轴判断卡与估值明细表永远来自同一次快照切片，消除局部异步刷新造成的“上半屏是今天股价、下半屏是昨天估值”的撕裂感。
4. **双语态自动翻译层（Plain vs Pro Register）与无头浏览器 PDF 导出**：系统所有模块同时输出面向普通投资者的直白白话（Plain Mode，自动剔除 `WACC`、`XBRL`、`OLS` 等术语）与面向机构研究员的专业量化细节（Pro Mode）；报告路由 `/api/report/[ticker]` 通过无头 Playwright Chromium 实例将完整判断卡与图表排版渲染为标准 A4 印刷级 PDF。

### 8.4 双路径受限 AI 架构与六重确定性反幻觉校验墙（[llm_gateway.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/llm_gateway.py) & [ai_checks.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/ai_checks.py)）

在 CHAINSTOX 中，AI 被严格关在两个受控笼子里，**永远无权计算财务指标，也永远无权改动任何一个判断轴的定性结论**：

- **路径 A：人机协同定性证据提取（[qualitative_evidence.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/qualitative_evidence.py)）**
  调用原生 Gemini API 从监管文件中抽取候选运营瓶颈描述，但所有机器抽取结果在数据结构上被硬编码封顶为 `SourceStatus.MACHINE_EXTRACTED` 与 `POSSIBLY_*` 状态，**在研究员通过命令行工具人工逐条审核点击 `accept` 之前，禁止升级为正式绑定证据**。

- **路径 B：六重校验门控的财报阅读与卡片解读（[filing_reviewer.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/filing_reviewer.py)、[company_writeup.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_writeup.py) 与 [ai_checks.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/ai_checks.py)）**
  网关按 [config/llm_models.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/config/llm_models.json) 路由（主模型 OpenRouter `Nemotron 3 Ultra`，自动故障转移至 Groq `Qwen 3.8 27B`，并施加严格的每日调用配额熔断）。LLM 生成的每一段 JSON 文本在落盘前，必须全数通过 [ai_checks.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/ai_checks.py) 中的**六道确定性数学与文本过滤器**：
  1. **严格 JSON 模式与长度门控**：拒绝一切缺省字段、越界枚举或冗长空话。
  2. **SEC 原文逐字子串核验（Verbatim Substring Verification）**：要求模型提取的每条财报风险/驱动笔记必须附带长度 $\ge 20$ 个字符的原句引用 `quote`，代码对原文做空白符归一化后执行**精确子串匹配**——哪怕模型篡改了一个单词或标点，该条笔记立即作废。
  3. **全量数字溯源接地检验（`unchecked_numbers`）**：用正则提取模型输出中的所有数值（排除术语表 `glossary` 中的教学示例数字），逐一与输入卡片允许使用的确定性数字集合比对（允许整数量级的四舍五入），任何来历不明的数字直接拦截。
  4. **反心算派生数字拦截（`calculated_numbers` — Anti-Mental-Arithmetic Gate）**：即便模型没有凭空编造数字，它也经常在同一句话里把两个合法的输入数字私自做加减乘除（例如看到增速 $28\%$ 和基准 $18\%$，自己心算写出“高出 $9\%$”的算术错误）。算法扫描同一句话中共同出现的任意两个输入数字 $(a, b)$，穷举计算 $|a - b|$、$a + b$、$a / b$ 及百分比倍率；一旦发现模型输出中出现了输入集中原本不存在的派生运算结果，立即判定为“越权心算”并打回！
  5. **会计跨口径对比禁令（`compares_capex_with_fcf`）**：由于自由现金流 $\text{FCF} = \text{OCF} - \text{CapEx}$ 已经扣除了资本开支，许多财经评论与大模型常写出“公司资本开支高达自由现金流的 X 倍，现金流难以覆盖资本开支”这种低级会计外行话（正确做法应将 CapEx 与经营现金流 OCF 对比）。过滤器专门扫描同一句中 `CapEx` 与 `FCF` 的不当并置比较并直接拦截。
  6. **未格式化原始小数拦截（`raw_fractions`）**：拦截直接把内部浮点比率（如 `0.2184`）原样吐给用户的偷懒输出。

  若首次生成未通过上述任一检查，网关会将具体的违规原因拼入提示词自动重试 **1 次**；若第二次仍未通过，立即静默丢弃 LLM 输出，无缝回退至纯 Python 确定性逻辑编写的 `company_conclusion()`，保证系统可用性与准确性均为 $100\%$。

---

## 9. 系统局限性、边界条件与已知失效模式（Limitations & Open Failure Modes）

如同任何严肃的工程协议，明确划定系统**不能做什么、在哪里会算偏、在哪里缺乏统计显著性**，与展示其核心算法同等重要。基于对全库源码与真实生产运行日志（`.cache/daily/refresh.log`、`.cache/llm/calls.jsonl` 及验证数据集）的审查，CHAINSTOX 当前存在以下六大类真实局限性：

### 9.1 估值与金融建模层面的结构性局限

1. **历史账面内嵌债务利率对边际融资成本的滞后偏差**：WACC 中的税前债务成本采用 $|\text{InterestExpense}| / \text{TotalDebt}$ 估算。对于在零利率时代锁定了大量长期低息固息债的企业，当基准无风险利率升至 $4.3\%+$ 时，该公式反映的是历史沉没融资成本而非当前再融资的边际市场到期收益率（YTM），在加息周期中会轻微低估高负债企业的边际资本成本。
2. **固定政策 ERP（$4.5\%$）与实时市场定价的撕裂**：为保持跨期绝对估值标尺稳定，主模型固定采用 $\text{ERP} = 4.5\%$。然而当标普 500 远期市盈率处于历史高位时，系统旁侧测算的实时市场隐含 $\text{ERP}_{\text{mkt}}$ 甚至跌至负值（约 $-0.8\%$）。这意味着在流动性充裕的牛市阶段，固定 $4.5\%$ 溢价下的正向 DCF 公允价值会普遍显著低于市场交易价格。
3. **固定 5Y/10Y 线性衰减轨迹无法刻画非线性竞争壁垒（Moat Duration）**：无论一家企业拥有十年专利排他期还是面临激烈同质化竞争，模型均假设增长率从第 1 年到第 5 年（或第 10 年）呈匀速直线滑落，无法表达 S 型渗透曲线、大型资本开支投产后的阶跃式放量或专利悬崖（Patent Cliff）式的断崖下跌。
4. **静态稀释率假设忽略大规模回购与期权池悬崖**：在默认 `accounting-fcff` 模式下，股本年化稀释率被静态设定为软件公司 $+0.5\%$、其余公司 $+0.1\%$。对于每年斥资数百亿美元注销股份、总股本持续净缩减的现金牛（如 `AAPL`、银行龙头），该假设偏保守；而对于每年实际股本膨胀达 $3\% \sim 5\%$ 的早期高激励软件公司，该假设又偏宽松。
5. **维护性资本开支（Maintenance CapEx）与扩张性资本开支未剥离**：预测期自由现金流直接通过目标 FCFF 利润率 $m_y$ 乘以收入生成。当企业（如当前云巨头 `MSFT`、`AMZN`、`META`）正处于历史罕见的 AI 基础设施集中建设期时，当期基准利润率 $m_0$ 被前置扩张性 CapEx 严重压低，且模型无法显式模拟“未来重资产建设高峰过去后 CapEx 回归维护水位所释放的自由现金流弹性”。
6. **单变量条件反向 DCF 的联合假设耦合**：二分求解器在反推隐含收入增速 $g_1^*$ 时，必须固定目标利润率 $m_5$ 与基准 WACC。若市场给予高估值实际上是在赌“利润率翻倍”而非“收入暴增”，单变量反向 DCF 会把全部预期溢价归咎于收入增速，导致隐含增长率读数偏高。
7. **特定资产类别拦截待建与低利润率零售商的 FCFF 对账容差盲区**：`REIT`（需 AFFO/NAV）、保险与综合多元金融、未盈利生物医药（需管线 rNPV 与现金跑道）目前仅实现了识别与拒算拦截（Gate & Refuse）；银行隐含 ROE 模型仅依赖单年平均净资产收益率与固定 $g=2.5\%$，未纳入一级核心资本充足率（CET1）与拨备周期。此外，双路径 FCFF 对账容差公式 $\max(5\% \cdot |\text{FCFF}|,\, 1\% \cdot |\text{Rev}|)$ 在面对高周转、超低净利率的零售巨头（如 FCFF 利润率仅 $1.5\%$ 的商超）时，$1\%$ 的总营收相当于 **$67\%$ 的自由现金流**，导致两条现金流路径即便相差逾六成仍能放行通过。相对估值模块（`relative_scales.py`）在回算过去 5 年历史市销率（P/S）分位数时使用当前最新总股本乘以历史股价，对曾发生大规模回购或增发的公司存在历史分位漂移。
8. **宏观利率分数采用“收益率百分比涨跌幅”而非“基点变动”的尺度扭曲**：在 [Valuation_model.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Valuation_model.py) 的 `compute_macro()` 中，美债收益率 3 个月变动沿用了股价涨跌幅函数 $\frac{y_t}{y_{t-63}} - 1$ 而非绝对基点差 $y_t - y_{t-63}$。这导致美债收益率从 $1.0\%$ 升至 $1.5\%$（同为 $+50\text{bps}$，相对涨幅 $+50\%$）会瞬间打爆评分刻度（`scale=0.12`），而从 $4.5\%$ 升至 $5.0\%$（同为 $+50\text{bps}$，相对涨幅仅 $+11.1\%$）产生的影响却大幅缩水；同时 `iloc[-20]` 切片存在差一交易日（实际跨度为 19 个交易间隔）的微小偏移。

### 9.2 公司经济学、会计颗粒度与监管文本解析局限

1. **主要增长瓶颈判定的结构性 `UNKNOWN` 天花板**：由于研发团队坚守严格的 Phase 7 认识论纪律，拒绝未经证实的因果推断，[company_economics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics.py) 中的自动方向判定规则（`direct_direction` 与 `proxy_direction`）目前显式置为 `None`。因此，除非人工录入经核验的绑定约束证据，几乎所有公司的首要物理瓶颈（`primary_bottleneck`）在自动化运行下均停留于保守的 `ConstraintType.UNKNOWN`。
2. **SEC XBRL 非 GAAP KPI 盲区、零债务断标与非正常财年边缘情况**：
   - 美国通用会计准则（US-GAAP）结构化标签不包含 SaaS 净收入留存率（NRR）、ARPU、晶圆厂产能利用率或同店增长率；人工维护的 [operational_series.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/operational_series.json) 目前仅覆盖 `PLTR`、`TSM`、`NVDA` 三家样板公司（单点已验证库 `operational_evidence.json` 覆盖 11 家），任意陌生股票均缺少运营分解序列。
   - **无债企业的 XBRL 历史残留断标悖论**：当一家公司早已还清全部有息债务并在近年 10-K 中停止标记 `LongTermDebt*` XBRL 标签（如 `PLTR` 最后一次标记停留在 FY2021）时，纯 SEC 故障转移路径（`sec_company._select_debt`）会因检索到未对齐的旧标签而判定债务覆盖度为 `PARTIAL`，反而阻断估值——尽管财报正文已写明零有息负债。此外，跨度要求 `330..380` 天会丢弃变更财年结账日产生的过渡短财年或超 380 天的特殊 53 周零售财年。
3. **20-F 外国发行人 `us-gaap`/`USD` 硬编码限制与 SEC 备用路径下的 ADR 死锁**：
   - [growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py)、[operating_metrics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operating_metrics.py) 及 `_sec_fallback` 仅读取 `facts["facts"]["us-gaap"]` 下的 `USD` 单位数据，导致提交 `20-F` IFRS 报表的外国龙头（如 `TSM`）无法获得 SEC 滚动 TTM 增速与 XBRL 运营信号；一旦切换至纯 SEC 故障转移通道，`market_inputs.py` 因报价币种（`USD`）与财报币种（`TWD`）不符而拒算市值，导致 `_company_level_bridge` 缺失输入并闭锁报错 `SECURITY_UNIT_AMBIGUITY`。
   - 生产日志同时显示，[filing_reviewer.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/filing_reviewer.py) 在检索季度与外企管理层讨论时，使 `TSM`（无 10-Q 季报）及部分采用 `10-Q Item 2` 排版的公司（如 `AMD`、`JPM`）返回 `NO_SOURCE`；且系统尚未接入 `8-K Exhibit 99` 业绩电话会实录。

### 9.3 统计检验功效与计量经济学样本局限

1. **短窗口回填导致的统计自由度不足**：核心日频历史回填（Backfill）跨度约为 $2 \sim 3$ 年（约 753 个交易日），折算为严格非重叠的独立验证样本仅约 $n = 35$ 个月度窗口或 $n = 11$ 个季度窗口；在 `risk_regime.py` 的五种市场状态中，真正的 `Broad Risk-Off` 独立危机周期仅出现过 **1 次**。这使得宏观状态切换与 13/14 个宏观评分项（被标记为 `WEAK`）缺乏跨越完整牛熊信贷周期的大样本统计检验功效。
2. **央行政策概率模型样本外不敌朴素“按兵不动”基准且离线自动退化**：由于央行在绝大多数月份维持利率不变（基率极度偏斜），`Centralbank-Compass` 美国政策方向模型在历史回测中的 3 个月与 6 个月准确率（仅 $14\%$ 与 $24\%$）显著落后于无脑预测“维持不变”的朴素基准（$79\%$ 与 $69\%$），因此 `market_story.py` 已绕过该模型改用 `ZQ` 联邦基金期货直算 FOMC 概率。此外，`probability_model.py` 的 `fetch_policy_series()` 在无 `FRED_API_KEY` 环境变量时会提前返回空序列而忽略本地 `.cache/compass_fred/FEDFUNDS.csv` 缓存，导致离线模式下 $100\%$ 静默退化为启发式 Z-Score 打分；同时 `treasury_flows.py` 中的 5 个跨境资金流适配器（TIC、拍卖认购倍数等）目前仍为 `TODO` 桩代码，仅输出纯价格信号。
3. **日元套息开关的高触发率与 VIX 共线性污染**：由于触发条件包含 `VIX > 24`，实测回溯（`data/yen_carry_events.json`）显示该开关在过去三年高达 **$25.1\%$ 的交易日**处于点亮状态，但在标普 500 三次 $-5\%$ 级别急跌的首日触发率为 `0/3`（前 10 天预警触发率仅 `1/3`），更多表现为恐慌爆发后的同步波动率指示器而非纯粹的套息平仓先行指标。
4. **KOSPI 模块的成分权重内生性与全样本小波前视泄漏**：KOSPI 子引擎使用三星电子与 SK 海力士均值构造半导体代理指标，而这两家巨头本身占据韩国综指约 $30\%+$ 的市值权重，回归存在机械性的指数构成内生性；同时 `pywt.wavedec` 在整个历史序列窗口上一次性执行双边滤波与重构，窗口边界处未来收益率冲击会向过去轻微渗透（Boundary Look-Ahead），虚增 Granger 因果检验的显著性。此外，`sector_flow.py` 的拥挤度合成函数 `crowding_state()` 内部仍引用了已被 `signal_validation.py` 证伪无单因子预测力的 `breadth_50` 与 `rel_3m`。
5. **真实前瞻战绩（`track_record.py`）处于冷启动期**：由于系统坚持零回填造假的严格纪律，`LIVE` 账本自建立起需等待真实自然时间流逝满 21 至 252 个交易日并凑齐 $\ge 20$ 个独立判断周期后，方能输出具有统计意义的实盘胜率。

### 9.4 外部数据源脆弱性、停更 FRED 序列与网页抓取脆弱度

1. **非认证行情接口限流与缺乏跨进程持久化缓存**：市场价格、估值 `.info` 与标普 500 全成分季报（`market_earnings.py` 需拉取约 500 只股票的季度损益表，且 `yfinance` 仅保留最近 5–7 个季度）高度依赖非官方 Yahoo 接口，`_PROVIDER_CACHE` 仅驻留单进程内存 1 小时，冷启动并发刷新时易遭遇 HTTP `429` 限流。
2. **多条底层 FRED 跨国宏观序列实质性断更**：实测 `.cache/compass_fred/` 与配置发现，FRED 上的 OECD 日本核心 CPI（`JPNCPIALLMINMEI`）已于 **2021 年 6 月**停更（系统检测到通胀数据陈旧后被迫在 `environment.py` 中压制日本央行加息概率输出）；欧元区 M2（`MYAGM2EZM196N`）停更于 **2017 年 3 月**；中国 M2（`MYAGM2CNM189N`）停更于 **2019 年 8 月**；LBMA 黄金定盘价（`GOLDAMGBD228NLBM`）因版权从 FRED 下架，导致 `dollar_tide.py` 缺失黄金趋势项；韩国海关芯片出口快报（`korea_chip_exports.py`）与 `pykrx` 外资流向亦分别受制于 `DATA_GO_KR_SERVICE_KEY` 与 KRX 登录凭证缺失；27 项美国通胀指标中亦有 4 项（如 Apartment List 租金、ISM 物价分项）尚未接通实时源。
3. **硬编码政策日历与脆弱的正则 HTML 爬虫**：新加坡影子汇率政策带（`NEER/mps_calendar.py`）依赖人工硬编码历次 MAS 会议日期与估计斜率，且尚未接入主研究门面缓存；日本央行议息日程、美联储 FOMC 日历、ISM 制造业 PMI、维基百科标普 500 成分股表以及 CFTC 持仓报告（硬编码第 14、15 列索引）均依赖无 Schema 保护的网页 HTML 正则解析或固定列号切分，一旦外部网站改版即面临静默解析失效风险。

### 9.5 受限 AI 网关的延迟、配额与校验边界局限

1. **串行推理导致每日刷新耗时膨胀 $23$ 倍**：生产实测日志（`.cache/daily/refresh.log`）显示，不开启 AI 文本层时全套确定性刷新仅耗时 **`80 秒`**；开启免费层大模型串行生成财报摘录与卡片解读后，总耗时飙升至 **`1,846 秒`（约 `30.8 分钟`）**，且默认每日调用上限（`daily_limit: 12`）在股票池扩容超过 12 只时会触发配额截断。
2. **严苛校验下的高拒稿率与正则误伤（False Positives）**：由于六重确定性校验极度严格，生产日志中常见单家公司被拦截剔除 $1 \sim 4$ 条模型笔记，甚至出现两轮重试全部失败而回退模板的情况（如 `CAT`）。同时，`raw_fractions` 规则对“三位以上小数”的无差别拦截会产生少量误杀——例如模型将 SEC 原文中的 `$321,982 thousand` 准确换算为 `$321.982 million`（如 `NET` 日志所示），却因带三位小数被误判为未格式化比率而打回。此外，[config/llm_models.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/config/llm_models.json) 中预留启用的 `card_qa` 问答角色对应的后端执行模块尚未落地。
3. **“原文存在性证明”不等于“经济解释正确性证明”**：逐字子串匹配能够 $100\%$ 证明模型引用的那句话确实存在于 10-K 原文中，但无法在语义上保证模型没有断章取义（例如把公司描述竞争对手困境或历史已解决问题的句子，误读为当前核心风险）。

### 9.6 运行时架构与水平扩展局限

1. **缓存未命中时的冷启动进程开销**：当用户首次搜索不在本地观察池缓存中的陌生股票时，Next.js 必须同步拉起全新的 Python 解释器子进程，实时串行请求 Yahoo Finance 与 SEC EDGAR 接口并完成全套回归与估值，单次冷查询延迟可达数秒至数十秒（子进程超时上限设为 `180s ~ 900s`）；每次导出 PDF 亦需拉起独立的无头 Chromium 实例，内存与 CPU 开销较高。
2. **单机本地文件系统状态耦合**：L1 缓存驻留在单个 Node.js 进程内存中，L2 缓存（`.cache/`）与历史账本（`data/history/*.jsonl`）均直接读写宿主机本地 POSIX 磁盘文件。这种架构在单机或专用虚拟机上极其轻快可靠，但**无法直接部署于无状态 Serverless 容器集群或多副本水平扩展环境**（多实例间内存失效通知不通、本地磁盘不共享且并发追加写 JSONL 无分布式锁），未来向多租户云端演进时需将状态层迁移至 PostgreSQL + Redis 对象存储架构，并统一目前分叉的 `api/main.py` 与 Next.js 内置 `/api/research` 两套接口层。

---

## 10. 结语（Conclusion）

我们在此提出了一套不依赖主观目标价幻觉、不依赖黑箱综合打分、亦不向大语言模型让渡任何算术与判断主权的市场情报与公司估值协议。

CHAINSTOX 的核心贡献不在于发明某一个神秘的预测公式，而在于建立了一套**可证伪的金融工程秩序**：通过双路径 FCFF 对账、自算市场输入与闭锁不变式消除底层数据腐败；通过高增长渐进混合与 80 步二分法反向 DCF 将“预测未来股价”转化为可客观度量的“审计当前股价隐含预期”；通过两阶段正交化 OLS 剥离指数与板块共线性，精准定位公司特质事件；通过内置统计回测法庭自动剪除没有样本外预测力的技术与宏观噪音；最后，用六道确定性数学与文本校验墙将大语言模型驯服为纯粹、零幻觉的透明表达层。在这种“**代码算准每一分钱、统计检验淘汰无效叙事、AI 仅在铁笼内翻译事实**”的架构下，每一条投资研究结论都成为可追溯、可复现、可证伪的工程产物。
