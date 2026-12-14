import type { Bank, Question } from './types';

export const SEED_BANK_ID = 'builtin';
export const SEED_BANK_NAME = 'Python / SQL / 数据分析 · 内置 30 题';
export const SEED_BANK_SOURCE = '内置题库';

type SeedTuple = [tag: string, stem: string, options: string[], answer: number, explanation: string];

const SEED: SeedTuple[] = [
  ['Python基础', '在 Python 中，下列哪种数据结构是不可变（immutable）且可作为字典键的？', ['list（列表）', 'dict（字典）', 'tuple（元组，元素均为不可变对象）', 'set（集合）'], 2, 'tuple 本身不可变，当其内部元素也均为不可变对象时可哈希，能作为 dict 的键；list/dict/set 均不可哈希。'],
  ['Python基础', '执行代码 a = [1, 2, 3]; b = a; b.append(4) 后，print(a) 的结果是？', ['[1, 2, 3]', '[1, 2, 3, 4]', '[4]', '报错 TypeError'], 1, 'b = a 只是引用赋值，a 与 b 指向同一个列表对象；若需独立拷贝应使用 a.copy() 或 list(a)。'],
  ['Python基础', 'Python 字典取值时，为避免键不存在抛出 KeyError，最推荐调用哪个方法？', ['d.pop_safe(k)', 'd.get(k, default)', 'd.find(k)', 'd.fetch(k)'], 1, 'dict.get(key, default) 在键不存在时返回 default（默认为 None），不会抛出 KeyError。'],
  ['Python基础', '列表推导式 [x*2 for x in range(5) if x % 2 == 1] 的输出是？', ['[0, 2, 4, 6, 8]', '[2, 6]', '[1, 3]', '[2, 4, 6]'], 1, 'range(5) 中满足 x % 2 == 1 的值为 1 和 3，乘以 2 后得到 [2, 6]。'],
  ['Python基础', '关于 Python 中的 with open(...) as f: 写法，最核心的作用是？', ['加快磁盘读写 10 倍', '自动处理编码转换', '确保代码块结束后自动关闭文件句柄，即使发生异常', '允许同时写入多个文件'], 2, 'with 上下文管理器会在退出作用域时自动调用 __exit__ 关闭文件，防止资源泄露。'],
  ['Python基础', '在 Python 函数参数中，*args 和 **kwargs 分别接收什么类型的数据？', ['列表和集合', '元组（位置参数）和字典（关键字参数）', '字符串和整数', '生成器与迭代器'], 1, '*args 收集多余的位置参数为 tuple，**kwargs 收集多余的关键字参数为 dict。'],
  ['Pandas数据处理', '用 Pandas 读取带中文的 CSV 文件遇到乱码或 UnicodeDecodeError，优先尝试设置哪个参数？', ["sep=';'", "encoding='utf-8-sig' 或 'gbk'", 'header=None', 'index_col=0'], 1, 'Windows Excel 导出的中文 CSV 常为 GBK 或 UTF-8-BOM（utf-8-sig），指定对应 encoding 即可解决。'],
  ['Pandas数据处理', "在 DataFrame 中，df.loc[0:2, ['A', 'B']] 的切片行为是？", ['包含标签 0 和 1，不包含 2', '同时包含标签 0、1、2（闭区间）', '只选第 0 行和第 2 行', '按位置索引且左闭右开'], 1, 'Pandas 中 .loc 按标签索引，切片是双闭区间（包含两端）；.iloc 按整数位置索引，左闭右开。'],
  ['Pandas数据处理', '以下哪行代码可以统计 DataFrame 每列的缺失值数量？', ['df.count_na()', 'df.isna().sum()', 'df.isnull().mean()', 'df.dropna().count()'], 1, 'df.isna() 返回布尔矩阵，再调用 .sum() 默认按列求和，得到每列缺失值个数。'],
  ['Pandas数据处理', "将两个 DataFrame 按公共列 'user_id' 做左连接（保留左表全部行），应使用？", ["pd.merge(df1, df2, on='user_id', how='left')", 'pd.concat([df1, df2], axis=0)', 'df1.append(df2)', "pd.merge(df1, df2, how='inner')"], 0, "pd.merge(..., how='left') 实现 SQL 风格的 LEFT JOIN，保留左表所有记录。"],
  ['Pandas数据处理', "按 'dept' 分组并同时计算 'salary' 的均值与最大值，最规范的 Pandas 写法是？", ["df.groupby('dept')['salary'].agg(['mean', 'max'])", "df.sort_values('dept').mean()", "df.pivot('dept', 'salary')", "df.groupby('salary')['dept'].sum()"], 0, 'groupby(...)[col].agg([...]) 可以一次性对指定列计算多个聚合指标。'],
  ['Pandas数据处理', '导出 DataFrame 到 Excel 且不写入行索引列（0, 1, 2...），应设置什么参数？', ['header=False', 'index=False', 'drop_index=True', 'no_row=True'], 1, "df.to_excel('out.xlsx', index=False) 可避免把默认数字索引写入第一列。"],
  ['Pandas数据处理', '删除 DataFrame 中完全重复的行并保留第一次出现的记录，应使用？', ['df.unique()', "df.drop_duplicates(keep='first')", 'df.distinct()', 'df.dedup()'], 1, "drop_duplicates(keep='first') 是 Pandas 去重标准方法，可通过 subset 指定判断重复的列。"],
  ['SQL查询', 'SQL 查询语句的执行逻辑顺序（而非书写顺序）中，哪一步最先执行？', ['SELECT', 'WHERE', 'FROM / JOIN', 'ORDER BY'], 2, 'SQL 逻辑执行顺序为：FROM/JOIN -> WHERE -> GROUP BY -> HAVING -> SELECT -> ORDER BY -> LIMIT。'],
  ['SQL查询', '在 SQL 中，WHERE 与 HAVING 的核心区别是什么？', ['没有区别，可任意互换', 'WHERE 在分组前过滤行，HAVING 在 GROUP BY 分组后过滤聚合结果', 'HAVING 速度一定比 WHERE 快', 'WHERE 只能过滤数字'], 1, 'WHERE 不能直接使用聚合函数（如 SUM/COUNT），聚合后的条件筛选必须放在 HAVING 中。'],
  ['SQL查询', 'LEFT JOIN 时，如果右表有多条记录匹配左表同一条记录，结果行数会怎样？', ['自动去重只留 1 条', '左表该记录会被展开成多行（一对多放大）', 'SQL 报错', '右表多出的行被丢弃'], 1, '一对多连接会产生笛卡尔局部展开，导致左表数值指标求和时出现重复计算，需先对右表去重或聚合再连接。'],
  ['SQL查询', '下列哪个窗口函数会在遇到并列第一名时，跳过第二名直接给出第三名（如 1, 1, 3）？', ['ROW_NUMBER()', 'DENSE_RANK()', 'RANK()', 'NTILE()'], 2, 'ROW_NUMBER 连续不重复(1,2,3)；RANK 并列跳号(1,1,3)；DENSE_RANK 并列不跳号(1,1,2)。'],
  ['SQL查询', 'COUNT(*) 与 COUNT(col_name) 的主要区别在于？', ['COUNT(*) 会忽略全空行，COUNT(col) 统计所有行', 'COUNT(*) 统计总行数（含 NULL），COUNT(col) 只统计该列非 NULL 的行数', '两者完全一致', 'COUNT(col) 只能用于主键'], 1, 'COUNT(列名) 会自动跳过该列值为 NULL 的记录，而 COUNT(*) 计算表中的总行数。'],
  ['SQL查询', '想把 NULL 值替换为 0 参与计算，最通用的标准 SQL 函数是？', ['REPLACE_NULL(col, 0)', 'COALESCE(col, 0)', 'ZERO_IF(col)', 'NOTNULL(col, 0)'], 1, 'COALESCE(a, b, ...) 是 ANSI 标准 SQL 函数，返回第一个非 NULL 的值。'],
  ['统计与分析', '当一组收入数据存在少数极高异常值（右偏分布）时，哪个指标更能代表“典型水平”？', ['算术平均数（Mean）', '中位数（Median）', '极差（Range）', '方差（Variance）'], 1, '算术平均数极易被极端高值拉高，偏态分布下中位数（以及四分位距 IQR）更具稳健性。'],
  ['统计与分析', '两组独立样本都不满足正态分布且样本量较小时，适合用哪种非参数检验对比差异？', ['独立样本 t 检验', 'Mann-Whitney U 检验', '单因素方差分析', '卡方拟合优度检验'], 1, 'Mann-Whitney U 检验不要求正态假设，用于比较两组独立样本的分布/中位数差异。'],
  ['统计与分析', '两个变量呈现明显单调非线性关系且有离群点，应优先计算哪种相关系数？', ['Pearson 相关系数 r', 'Spearman 等级相关系数', '决定系数 R^2', '变异系数 CV'], 1, 'Spearman 相关基于秩次计算，对单调非线性关系和异常值更稳健。'],
  ['统计与分析', '在业务数据看板中，若既想对比 4 个分组的中位数与四分位距，又想看清每个样本点分布，推荐哪种图？', ['饼图', '箱线图 + 抖动散点图', '堆叠面积图', '雷达图'], 1, '箱线图展示四分位数与中位数，叠加抖动散点（Strip/Swarm）能避免隐藏样本量和双峰分布。'],
  ['统计与分析', 'A/B 测试中，假设检验得出 p = 0.03（显著性水平 α = 0.05），正确的解释是？', ['新方案 100% 优于旧方案', '在原假设为真的前提下，出现当前或更极端差异的概率为 3%', '新方案提升了 3% 的转化率', '不需要看样本量和业务提升幅度即可全量上线'], 1, 'p 值是在零假设成立时观测到极端结果的概率，不代表效应大小或业务收益，上线还需看置信区间与实际提升。'],
  ['办公自动化', '用 Python 批量合并同一文件夹下 50 个 .xlsx 文件时，推荐用哪个标准库模块枚举文件？', ["pathlib.Path.glob('*.xlsx')", 'sys.argv', 'json.loads', 're.compile'], 0, "pathlib.Path(folder).glob('*.xlsx') 简洁跨平台，可直接遍历目标目录下的 Excel 文件。"],
  ['办公自动化', '用 Matplotlib 绘图时，中文显示为方块且负号乱码，通常需要设置哪两个 rcParams？', ['font.sans-serif 与 axes.unicode_minus = False', 'dpi 与 figsize', 'cmap 与 alpha', 'spines.top 与 grid'], 0, '设置 font.sans-serif 为中文字体（如 Microsoft YaHei/SimHei），并将 axes.unicode_minus 设为 False 即可解决。'],
  ['办公自动化', '为什么导出高清印刷或排版用图表时，通常优先选 SVG / PDF 而非低分辨率 JPG？', ['JPG 文件体积太大', 'SVG/PDF 是矢量格式，任意放大不失真且无有损压缩噪点', 'JPG 不支持彩色', 'PDF 可以直接播放动画'], 1, '矢量图以数学路径保存线条和文字，放大任意倍数依然锐利；位图需要高 DPI（300-600）才能保证清晰。'],
  ['办公自动化', '在长篇 Word 文档中，想让封面无页码、目录用罗马数字、正文用阿拉伯数字，关键要插入什么？', ['普通回车换行', '分节符（下一页）并取消“链接到前一节”', '文本框遮挡', '分栏符'], 1, '通过分节符隔离页眉页脚，再关闭“链接到前一节”，即可为不同章节独立设置页码格式。'],
  ['办公自动化', '标准“三线表”的规范结构是指哪三条横线？', ['每行之间都有实线和双竖线', '顶线（粗）、表头栏目线（细）、底线（粗），不使用竖线', '只保留左右两条边框', '虚线网格配深色底纹'], 1, '标准三线表简洁清晰，仅保留顶线、表头下栏目线和底线，不画竖线和斜线。'],
  ['办公自动化', '用 Python 处理几十万行 CSV 数据且内存受限时，pd.read_csv 最实用的分块读取参数是？', ['chunksize=50000', 'skiprows=100', 'nrows=10', 'low_memory=False'], 0, '设置 chunksize 后 read_csv 返回可迭代的 TextFileReader，每次只加载指定行数进内存进行处理。'],
];

export function makeSeedQuestions(): Question[] {
  return SEED.map(([tag, stem, options, answer, explanation], i) => ({
    id: String(i + 1),
    type: 'single' as const,
    stem,
    options: options.slice(),
    answer,
    explanation,
    tag,
  }));
}

export function makeSeedBank(now: number = Date.now()): Bank {
  return {
    id: SEED_BANK_ID,
    name: SEED_BANK_NAME,
    builtin: true,
    source: SEED_BANK_SOURCE,
    createdAt: now,
    updatedAt: now,
    questions: makeSeedQuestions(),
  };
}
