# Filing tagger（财报句子标注器）

一个在 Google Colab 上训练、在 Mac mini 上用 CPU 跑的微型模型，用来**挑选**财报里值得看的句子。它不产生任何读数，不进判断卡，不进检验记录；下游的逐字引用核对和数字核对原样保留。

## 要解决的问题

- `filing_reviewer.py` 把管理层讨论直接截到前 60,000 字符，后面的内容复核模型看不到。
- 20-F（例如 TSM）常常找不到 item 7，复核直接 `NO_SOURCE`。
- Gemini 提取 KPI 要读整份文件，慢、容易漏。

三个都是"从几百页里找到对的那几十句"的问题。

## 两个模型

| 模型 | 底座 | 做什么 | 产出 |
|---|---|---|---|
| 句子分类器 | `microsoft/deberta-v3-xsmall` | 给每句打 0 到多个标签：一次性项目、会计变更、客户集中、前景指引、供给受限 / 需求受限 / 产能扩张 / 价格压力、KPI 陈述、套话 | `{sentence, labels, scores}` |
| 段落检索器 | `BAAI/bge-small-en-v1.5` | 用固定问题（`queries.json`）给句子排序 | 每个问题的 top-N 句子 |

两者都导出成 ONNX int8，引擎里只需要 `onnxruntime` + `tokenizers`，不装 torch。

## 文件

- `build_notebook.py`：notebook 的源码（纯 Python，便于 review 和 diff）。改完运行 `python ml/filing_tagger/build_notebook.py` 重新生成 notebook。
- `train_filing_tagger.ipynb`：生成的 Colab notebook，上传到 Colab 运行。
- `export_seed.py`：从本地缓存导出训练种子（已缓存的 MD&A 原文 + 已通过核对的引用），只读本地文件，不联网。

## 跑一遍

1. 在仓库根目录 `python ml/filing_tagger/export_seed.py`，把 `ml/filing_tagger/out/` 下的两个 jsonl 上传到 Google Drive 的 `chainstox_filing_tagger/uploads/`。（可选，但强烈建议：EDGAR-CORPUS 只到 2020 年，不知道 AI capex 和关税这些词。）
2. 把 `train_filing_tagger.ipynb` 上传到 Colab，运行时选 T4 GPU。
3. 在 Colab 的 Secrets 里加 `GROQ_API_KEY`（或 `OPENROUTER_API_KEY` / `GEMINI_API_KEY`），名字和仓库 `.env` 一致。
4. 先 `SMOKE_TEST = True` 跑通全流程（约 10 分钟），再改成 `False` 全量跑。每一步都缓存到 Drive，断了可以接着跑；打标那一步到了供应商的日限额会自己停，第二天重跑同一个 cell 继续。
5. 第 7 节会写出 `labels/spot_check.csv`（300 句）。抽查后把改正写进 `corrected_labels` 列，另存为 `spot_check_corrected.csv`，从第 7 节重跑。
6. 最后从 Drive 下载 `export/filing_tagger_v<版本>.zip`，解压到仓库的 `models/filing_tagger/`。

## 训练数据

| 来源 | 用途 |
|---|---|
| `eloukas/edgar-corpus`（HF）1993–2020 全部 10-K，按 item 分好 | 主语料，取 item 7 切句 |
| `export_seed.py` 导出的 MD&A | 2026 年的用词；只进训练集 |
| `data/operational_evidence*.json` 里的 verbatim quote | `kpi_statement` 的金标签 |
| `.cache/reviews/`、`.cache/writeups/` 里的 quote | 正样本，交给打标模型定标签 |
| 弱标签 | 用 `config/llm_models.json` 里同一批免费模型（默认 Groq 上的 GPT-OSS 120B）批量打标，缓存、可续跑 |

去重用"小写 + 数字遮掉"的键：财报套话年年重复，不去重会严重高估准确率。切分**按公司（CIK）**，不按句子随机分；测试集全是模型没见过的公司。

## 导出前的检查（notebook 里自动做）

1. 只用 `tokenizers` 的编码结果和 HF tokenizer 完全一致（引擎里不会有 transformers）。
2. ONNX fp32 的 logits 和 PyTorch 一致。
3. int8 的 macro-F1 比 fp32 掉不超过 0.02，否则改发 fp32 文件。
4. 单线程下两次运行结果逐位相同（引擎里 `intra_op_num_threads=1`）。
5. 检索器微调后在验证集上 recall@20 没有提高，就保留零样本的原模型。

`model_card.json` 记录底座、标签、阈值、测试指标、训练参数和每个文件的 SHA-256。引擎加载时会核对哈希。

## 下一步（另开 PR）

`engine/filing_tagger.py`：加载两个 ONNX，给一份 filing 的句子打标签，缓存到 `.cache/filing_tags/{accession}.json`（filing 不可变，永久缓存）；`filing_reviewer.latest_mdna` 改为用标签选段，而不是截前 60,000 字符。没有 `models/filing_tagger/` 时，管线和现在完全一样。
