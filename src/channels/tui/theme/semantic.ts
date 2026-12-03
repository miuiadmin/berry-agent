/**
 * 主题语义键面（07 §4.1 引擎节件 3 R2——批 10g）。
 *
 * 着色纪律语义化：色**值**不再散落组件常量，改经语义键间接引用（板级切换
 * 非键级）；accent 仍是焦点指示专属键、正文不混用律不变（R2 改裁原句
 * 「accent 无用户配置面」废止）。
 *
 * 键面清单（11 核心键批 10g 定值 + 高亮键族五键批 10h 定值——07 §4.1 R2
 * 「清单随落码批定值回填注记」兑现位；自定义主题文件形随 /themes 命令批
 * 落码——custom 件承载）：
 * - `accent` 焦点指示（输入件提示符 / 任务行转轮〔V-3 笔1 状态行退役——转轮
 *   现唯任务行 task-status-line 件消费〕/ overlay 占焦族 / 弹层空态）。
 *   **2026-12-02 TUI 对标 Codex 批 R08 翻档（07 篇 L207 注）**：源值由 ANSI
 *   6 / 4 色板位改 ExactColor 精确色形——truecolor 主值 dark `#63A8F8` /
 *   light `#1C64C8`，256 档「达标且感知最近」xterm 固定色（resolve 件专腿），
 *   **16 档回退终端缺省前景（Reset——不硬映射 ANSI 色位）**：源形 ansi16
 *   缺省位即该语义，解析产物 `accent` 在 16 档为 undefined；消费位样式律 =
 *   焦点/选中形（activeRowStyleOf 族）自带 bold → 字节面「Reset + bold」
 *   （对标来源 codex accent_style_for 同构）；纯着色形（头行 / 转轮 / 提示符）
 *   = Reset 无 bold（codex accent_color 同构——色域档降级非退场）。
 * - `text` 正文（undefined = 终端缺省前景——着色克制：正文恒随终端用户配置）
 * - `secondary` 次文（弱存在感段——工具卡中止态复用本键，专键不设：定稿形
 *   三态无 pending 期、中止卡与次文同档弱存在感〔R2「复用次文键或专键随
 *   10g 定」的 10g 裁〕）
 * - `thinkingText` 思考块文字（10i 消费）
 * - `success` / `error` 工具卡终态 ✓ / ✗（10i 消费）。**2026-12-03 TUI 对标 Codex 批
 *   3c 规范先行 R82 翻档（07 篇 L207 批注「四键改终端 ANSI 色板位」）**：两板源值改
 *   终端色板位 ANSI 2 / 1 **全档直通**（三档同值——GitHub 真彩定值 #3fb950 / #f85149
 *   / #1a7f37 / #cf222e 退役；16 档「青色错位」随销——修前 dark 板 16 档 success 最近邻
 *   落 ANSI 6 cyan 与旧 accent 同位）；自定义主题文件显式 rgb 值仍生效。status 消费位
 *   恒 bold 的样式单源 = status-style 件工厂（Success / Failure 取本两键 + bold）。
 * - `diffAdded` / `diffRemoved` 词级 diff 增 / 删（10i 消费）——R82 同批改 ANSI 2 / 1
 *   全档直通（diff 增删前景无 bold——消费位样式律）
 * - `warning` 警告前景（**R82／R88 新键**——notify warn 档 / 重试态③原因段 / 警告块
 *   借键）：源值 ExactColor 精确色形——dark 板 `#C4A767` (196,167,103) / light 板
 *   `#8B6214` (139,98,20)（对标来源 codex warning_notice_style_for 两档首选值）；
 *   resolve 件专腿经 `ensureContrast` 按探测背景对比校正（truecolor 达标直出 / 不足
 *   端点搜索；256 档滤后感知最近）；**16 档 undefined**（ansi16 缺省位——终端缺省
 *   前景，消费位回退 error 键或零着色）；探测缺席 = 首选色按档直出。
 * - `quoteText` 引用块行级基础色（R-3 批——markdown blockquote 整行 green
 *   档基础色，行内样式叠加非整行覆盖；codex blockquote green 同构；R82 四键翻档
 *   不涉本键——源值维持 GitHub green 系 exact 形）
 * - `diffAddedBg` / `diffRemovedBg` diff 行级全宽 bg 色带（R-3 批——codex
 *   diff 静态定值键，非 OSC 11 探测混合族）：源值恒 `ExactBgColor` 形——
 *   truecolor rgb 直出 / 256 档 color256 覆写（22 / 52，非最近邻）/ 16 档
 *   undefined 回退纯前景（低档位宁可无带不错色）
 * - `link` 链接（markdown 行内链接——10h 消费；R-3 批迁 cyan 系 + underline
 *   属性位辨链接）
 * - `tableRule` 表格线（GFM 表格框线——10h 消费）
 * - `codeInline` 行内代码（原 ANSI 2 绿中性定值的语义键承接位；R08 批去
 *   定界反引号后为行内 code 唯一着色源）
 * - `codeKeyword` / `codeString` / `codeComment` / `codeNumber` / `codeFunction`
 *   高亮键族五键（10h 定值——自研词法器五类 token 各一键；覆盖语言外诚实
 *   退单色不发明半高亮）
 * - `headingText` markdown 标题前景（**R08 连带件**——07 篇 L207 注「标题与
 *   列表标记语义键」）：`#` 前缀与标题正文同染；六级属性梯度不动（属性位
 *   承载层级、本键只供前景）。定值 = 对标来源 codex 缺省语法主题
 *   markup.heading scope（catppuccin-mocha 红 / latte 红——快照
 *   inline_code_and_file_paths_follow_syntax_theme 锁值）；R-3「标题无 fg」
 *   形自此翻档。
 * - `listMarker` markdown 无序列表标记 `- ` 前景（**R08 连带件**）：定值 =
 *   codex 缺省主题 markup.list scope（mocha 青 / latte 青）；修前零样式。
 * - `listMarkerOrdered` markdown 有序列表标记 `N. ` 前景（**R08 连带件**）：
 *   源值 = **LightBlue 终端色板位（ANSI 12）全档直通**——对标来源 codex
 *   ordered_list_marker 的 `Color::LightBlue`（SGR 94 恒指终端色板位，
 *   codex 测试名 ordered_list_markers_use_terminal_palette 即此律）；R-3
 *   「light_blue 档」句的真色板位兑现（修前复用 link 键 cyan 系近似）。
 * - `userMessageBg` composer 染色块 / menu surface 底色带（界面美化役批⑦ + R2
 *   扩键注——**首个背景键**）：源值语义与前景键分立——两内置板恒 `undefined`
 *   （无静态定值位），值由 resolve 件在解析期按 OSC 11 探测背景动态混合产出
 *   （dark 板白 12% alpha / light 板黑 4%——混合方向随板档）；探测失败/缺席、
 *   16 档降采、自定义板缺本键 = 无背景回退（不扩 ExactColor 对位表）。旧主题
 *   文件无新键非破坏性——缺键即无背景，新键随更新自然生效。**2026-12-03 R83
 *   射界注（07 篇 L207 批注「userMessageBg 与 historyPromptBg 分立」）**：本键消费位
 *   自此收窄为 composer 染色块（editor-view）与 menu surface（select-confirm）——
 *   历史 user 块背景带改走 `historyPromptBg`。
 * - `historyPromptBg` 历史 user 块背景带（**R83 新键**——对标来源 codex
 *   history_prompt_style，tui/src/style.rs:103-127）：两内置板恒 `undefined`，值由
 *   resolve 件按**真探测背景**（第四参 contrastBg——不受背景混合键族「探测传值门」
 *   统辖）明暗动态混合：暗底混白 16% / 亮底混黑 2%（明暗随探测背景、不随板旗标）；
 *   **带恒在**——探测缺席走色深回退带（truecolor bg `#444444` / 256 档 238），16 档
 *   无带（「带恒在（16 档与 Unknown 除外）」）；自定义板显式带本键 → 板值优先、
 *   仅带 userMessageBg 缺本键 → 回退 userMessageBg 同位值（07 篇 L207 R83 批注）。
 *   消费位 = transcript 件 user 块（正文游程 + 三明治空行 fillBg）。
 * - `userMessageText` 历史 user 块背景带上的前景（**R83 新键**——回退带前景）：
 *   内置板恒 `undefined`；仅 `historyPromptBg` 走探测缺席回退带时同步产出
 *   （truecolor `#EEEEEE` / 256 档 255——「回退腿须同时产前景否则终端缺省前景落
 *   #444 底上不可读」）；混合带在场 = undefined（终端缺省前景）；16 档恒 undefined。
 *   自定义板显式带本键 → 板值优先。
 * - `toolCardBg` 工具卡卡面背景带（TUI 对标 Codex 五件批 C 件 R2——**第二
 *   背景键**）：机制与降级全律援引 userMessageBg 既有款——两内置板恒
 *   `undefined`（无静态定值位），值由 resolve 件按 OSC 11 探测背景动态混合
 *   产出（dark 板白 8% / light 板黑 3%——比 userMessageBg 弱一档：卡面是
 *   密集块面，同档带与 user 块并置时层级不可辨）；探测缺席、16 档降采、
 *   自定义板缺本键 = 无卡面带（供血同门——探测传值门单源，无独立门）。传值门
 *   射程 = 本背景混合键族（userMessageBg / toolCardBg / weakRule）；selectionBg
 *   与 shimmer 高光读真探测底不受统辖（Wave 1b 冷读闸甲-2）。
 * - `weakRule` 弱存在感线（V-3 注⑨——**首个混合键**）：回合记账分隔线 /
 *   markdown 表格线 / 面板分段线三线族共用的通用弱线色，值由 resolve 件
 *   在解析期按「主题 fg @ 20% alpha 混 OSC 11 探测 bg」动态现算（与
 *   userMessageBg 同走 toDepthValue 降深链）；混合基缺席（内置板 text 恒
 *   undefined / fg 色板位 RGB 不可知）、探测缺席、16 档、亮底对比不足 =
 *   键缺席（消费位回退 tableRule 或 fg+dim 既有形）；与 tableRule 分工不
 *   合并——后者兼回退位与 16 深人工覆写位。旧主题文件缺本键非破坏——
 *   text+userMessageBg 两键齐的自定义板才实质生效（探测传值门统辖动态
 *   键族 bg 供血）。
 * - `selectionBg` 选中行填充（TUI 对标 Codex 批 R29/spec-12——07 篇 L196 翻档注；
 *   **第三动态键**）：弹层 / 选单选中行整行底色。两内置板恒 `undefined`（无
 *   静态定值位），值由 resolve 件按**真探测背景**（resolveTheme 第四参
 *   `contrastBg`——Wave 1b 冷读闸甲-2：只读背景值不产背景带，**不受背景混合
 *   键族的「探测传值门」统辖**——自定义板缺 userMessageBg 时仍随探测产出）与
 *   色域档动态产出：truecolor 取对标来源填充色（暗底 Blue 200 `#63A8F8` / 亮底
 *   Blue 100 `#A4CDFB`，与底色对比不足 1.25 换另一档）、256 档经 xterm 真表最近邻单源
 *   降采；探测缺席 / 16 档 = 键缺席（消费位回退 inverse + bold——「背景未知或
 *   色档不可解析时回退 inverse」）。自定义板可显式带本键覆盖（板值优先、不依赖
 *   探测）、缺键回退动态腿。旧主题文件无新键非破坏性——缺键即走动态腿。
 *   shimmer 混色对（忙态扫光与 R21 微光点——非语义计算键，不入本表）同理取
 *   真探测底作高光端、OSC 10 探测前景作基色第二源（甲-1）。
 */
import type { AnsiColor, Color256, RgbChannels } from '../../engine/index.js';

/**
 * 主题档设置值（settings.json `theme` 键值）：内置三值 dark / light / auto
 * （auto = OSC 11 背景探测裁定）+ **自定义主题名**（/themes 批——07 §4.1
 * 挂账解挂批值域扩名：`数据目录/themes/<名>.json` 文件名即主题名；自定义名
 * 直指文件零探测〔文件选择面〕、键级缺键回退基板的探测恒在〔与文件选择
 * 正交〕）。`(string & {})` 形保三内置值的字面量补全。
 */
export type ThemeSetting = 'dark' | 'light' | 'auto' | (string & {});

/** 语义键全集（值面单源——遍历消费只认本表） */
export const SEMANTIC_KEYS = [
  'accent',
  'text',
  'secondary',
  'thinkingText',
  'success',
  'error',
  'diffAdded',
  'diffRemoved',
  'quoteText',
  'diffAddedBg',
  'diffRemovedBg',
  'link',
  'tableRule',
  'codeInline',
  'codeKeyword',
  'codeString',
  'codeComment',
  'codeNumber',
  'codeFunction',
  // R08 连带三键（2026-12-02 TUI 对标 Codex 批——markdown 正文配色语义键）
  'headingText',
  'listMarker',
  'listMarkerOrdered',
  'userMessageBg',
  'toolCardBg',
  'weakRule',
  'selectionBg',
  // R82 / R83 三键（2026-12-03 TUI 对标 Codex 批 3c 规范先行——07 篇 L207 批注
  // 「语义键面同步增 warning（与 R83 historyPromptBg／userMessageText 同批计入）」）
  'warning',
  'historyPromptBg',
  'userMessageText',
] as const;

/** 语义键（SEMANTIC_KEYS 的元素类型） */
export type SemanticKey = (typeof SEMANTIC_KEYS)[number];

/**
 * 精确对位形（批 10k 遗漏修——16 档塌缩修正）：`rgb` 主值照常降采
 * （truecolor 直出 / 256 最近邻），16 档走 `ansi16` 覆写位——最近邻降采在
 * 低饱和蓝灰域系统性塌缩（GitHub 系语法色 dark 板 4/5 键合流 ANSI 7），
 * 五键互离是可辨性硬需求，人工对板位定值（palette 件注记值表）。
 *
 * **`ansi16` 可缺省（R08 批——07 篇 L207 注「accent 色型须容 16 档缺省位」）**：
 * 缺省 = 16 档回退终端缺省前景（Reset，不硬映射 ANSI 色位——对标来源
 * codex contrast::foreground 的 Ansi16|Unknown → Reset 分支）。类型变更影响
 * 面：①内置板 `accent`（两板 16 档皆缺席）与 `warning`（R82——16 档 undefined）
 * 用缺省位；②自定义主题文件 `{rgb}` 单键对象形照载（custom 件收），任一键缺
 * ansi16 在 16 档即键缺席——ResolvedTheme 上非可选键位（error / codeKeyword 等）
 * 的类型承诺对此类文件不成立、运行时消费得 undefined fg（= 终端缺省前景，诚实
 * 降级不炸）；③toDepthValue 返回型本就含 undefined，遍历腿零改。
 */
export interface ExactColor {
  readonly rgb: RgbChannels;
  readonly ansi16?: AnsiColor;
}

/**
 * 背景精确对位形（R-3 批——diff bg 双键专用载体）：`rgb` truecolor 直出、
 * `color256` 256 档**直通覆写位**（非最近邻——diff 色带落点人工定值）、16 档
 * **合法 undefined**（回退纯前景律——diff 增删前景色 16 档本就在册，低档位
 * 宁可无带不错色）。与 ExactColor 分立的判据：后者 ansi16 必填（前景塌缩
 * 修正形——16 档必有对位），本形 16 档缺席是设计语义而非回退。
 */
export interface ExactBgColor {
  readonly rgb: RgbChannels;
  readonly color256: Color256;
}

/**
 * 语义色板（键 → 源色值）。源值五形：
 * - `RgbChannels` 自带色值——随终端色域档降采（truecolor 直出 / 256→16 降采）；
 * - `AnsiColor` 终端色板位（0-15）——**全档直通不降采**（尊重终端用户自定义
 *   色板——R08 起在册载体 = listMarkerOrdered LightBlue 位；R82 起扩至 success /
 *   error / diffAdded / diffRemoved 四键〔终端 ANSI 2 / 1〕；accent 已迁
 *   ExactColor 精确色形）；
 * - `Color256` xterm 256 索引（16-255）——truecolor/256 档直通（38;5;n 两档
 *   同受支持）、16 档展开回真彩走最近邻单源降采（/themes 批——自定义主题
 *   文件「色值收 truecolor RGB 与 256 索引两形」条款；运行时与 AnsiColor 同
 *   为 number，按值域 0-15 / 16-255 分档——engine color 件 isAnsi16 律）；
 * - `ExactColor` 精确对位——rgb 主值两档照常、16 档覆写位（塌缩修正形；
 *   ansi16 可缺省——R08：缺省 = 16 档回退终端缺省前景）；
 * - `ExactBgColor` 背景精确对位（R-3 批——diff bg 双键专用）——truecolor rgb
 *   直出 / 256 color256 直通 / 16 档 undefined 回退；
 * - `undefined` 终端缺省（`text` 专用——正文恒随终端前景配置）。
 */
export type SemanticPalette = Readonly<
  Record<SemanticKey, RgbChannels | AnsiColor | Color256 | ExactColor | ExactBgColor | undefined>
>;

/**
 * 部分覆盖色板（自定义主题文件的键级覆盖载体——/themes 批）：文件只须覆盖
 * 关心的键，**缺键回退基板同位键**（回退合成在消费位展开：`{...基板, ...覆盖}`
 * ——undefined 值不进覆盖表，防展开时压掉基板键）。
 */
export type PartialSemanticPalette = Partial<SemanticPalette>;
