/**
 * 声明式键位注册表（07 §4.1 R5 批 10i——两层基座）。
 *
 * 两层：引擎原始键面（InputEvent——路由层消费的物理事实）与应用**动作面**
 * （本册——动作 id 英文蛇形 + 缺省键位同册单源）。keyText(动作id) 从册上
 * 动态取当前键名（用户覆盖后文案随动——thinking 标签的键名提示等显示面
 * 单源消费）。
 *
 * 本批接线面：全局键（ctrl+c / ctrl+d——不可覆盖）+ thinking.toggle /
 * tools.toggle-expand 两动作 + **编辑器族 dispatch 迁册**（批 10j——editor.ts
 * 内部键表退役，册为唯一真源；yank / yank-pop 两动作随 R3 kill-ring 同批入册）。
 * keyText 与冲突检测的判据域随册走。缺省册自身的历史双绑（ctrl+d = 全局退出 /
 * 编辑器删字）按「键 → 动作集」整集对拍缺省册放行（见 conflict 检测注）——
 * 分层消解形随 R26 翻档（2026-12-02 TUI 对标 Codex 批）：层① quit 序只在
 * 空稿且无浮层时退出，非空稿 ctrl+d 透传编辑器 delete-forward 腿（真可达）
 * ——对标 codex tui/src/chatwidget/interaction.rs:756-766（空稿才参与退出）+
 * tui/src/keymap.rs:2006-2010（delete_forward 含 ctrl+d）。
 *
 * 用户覆盖（settings.json `keybindings` 键——10k 装配接线）经
 * resolveKeybindings 四形校验 fail-loud 点名拒载：未知动作 / 不可覆盖动作 /
 * 畸形键串 / 冲突（覆盖后某键的动作集 ≠ 缺省册该键既有集且非单动作）。
 * 拒载 = 弃该键 + 清单呈报（不炸会话——其余覆盖照常生效）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R25（07 §4.1 L253 翻档注——输入框缺省键族）：
 * - Tab 分职：弹层在场 Tab 应用补全（弹层件键面）；不在场 Tab 是提交键
 *   （`editor.queue` 新席——入队判据 = 任务运行中或已有排队，否则普通提交；
 *   闲态且无排队的 `!` 直达稿 Tab 无效——分诊真源在 backend onQueueKey 闭包，
 *   编辑器只司键分发）；
 * - Enter 分职（R38——2026-12-02 TUI 对标 Codex 批，07 §4.1 L211 键面定形批注）：
 *   命令补全弹层有选中项时 Enter = 补全并执行（派发走 editor.submit 同路——
 *   R06 / R27 / R36 三道门自动继承、被拒草稿保留）；全量输入穿透提交（特例律）；
 *   参数 / 提及弹层 Enter 仍只应用；
 * - 提交键 = 裸 Enter；换行键集取 codex 缺省册全列 ctrl+j / ctrl+m /
 *   shift+enter / alt+enter（keymap.rs:1970-1976）另含裸 Enter 与提交键共用
 *   （路由序提交先判——editor.ts 键序；改绑提交键后 Enter 回归换行）；
 *   `editor.queue-followup` 缺省键 alt+enter 撤下——动作保留、无缺省键、
 *   可由覆盖位自绑（随 R09 键位可配机制落地后用户自配为排队）；
 * - 冲突校验（keymap.rs:2663-2667 放行表同律）：submit 与 new-line 共键的
 *   唯一放行重叠 = 裸 Enter（缺省册既有集——整集对拍律天然放行），其余共键
 *   配置拒载点名；
 * - undo / redo 缺省键（keymap.rs:1884-1901）：undo = alt+z + F7（macOS 另加
 *   cmd+z），redo = 其 shift 形（`editor.redo` 新席）；berry 既有 ctrl+- /
 *   ctrl+_ 两别名保留在 undo 集（legacy 轨两键同发 0x1f——同集方能两轨同义）；
 *   codex 的 Windows 档 ctrl+z 不采（berry ctrl+z = global.suspend 不可覆盖位）。
 * - 键串文法扩第四修饰 `meta+`（固序 ctrl+alt+meta+shift+——macOS cmd 键入册
 *   的表达位；kitty 轨 super/cmd 位折叠进 meta——engine input-keys decodeMods）
 *   与 F 键具名（f1–f12；legacy 轨 TILDE_KEYS 同源）。
 */

/** 动作域（冲突检测与 /help 分组〔10k〕的判据位） */
export type ActionScope = 'global' | 'thinking' | 'tools' | 'editor' | 'history' | 'mode';

/** 动作定义（册条目——id / 域 / 中文标签 / 缺省键位 / 可覆盖性） */
export interface ActionDef {
  readonly id: string;
  readonly scope: ActionScope;
  readonly label: string;
  readonly keys: readonly string[];
  readonly overridable: boolean;
}

/**
 * undo 缺省键集（R25 ⑤——对标 codex tui/src/keymap.rs:1884-1901）：alt+z（全
 * 平台主键）+ F7；macOS 另加 cmd+z（册面 meta+z——kitty 轨 super/cmd 位折叠进
 * meta，居首 = keyText 显示单源）；berry 既有 ctrl+- / ctrl+_ 两别名保留（legacy
 * 轨两键同发 0x1f 解码为 ctrl+_——同入 undo 集方能两轨同义；规范「ctrl+- 与
 * ctrl+_ 保留为 undo 别名」句）。codex 的 Windows 档 ctrl+z 不采——berry ctrl+z
 * 是 global.suspend 不可覆盖位（挖掘 41 轮件 III），层① 先消费使 undo 不可达。
 * 平台参数显式注入（native-clipboard 缺省参先例）——测试控平台矩阵、缺省读
 * process.platform。
 */
export function undoDefaultKeys(platform: NodeJS.Platform = process.platform): readonly string[] {
  return [...(platform === 'darwin' ? ['meta+z'] : []), 'alt+z', 'f7', 'ctrl+-', 'ctrl+_'];
}

/**
 * redo 缺省键集（R25 ⑤——redo = undo 各键的 shift 形，keymap.rs:1893-1900）：
 * alt+shift+z / shift+F7，macOS 另加 cmd+shift+z（meta+shift+z）。ctrl 别名不
 * 产 shift 形（ctrl+- / ctrl+_ 在 legacy 轨与 ctrl+_ 同码——shift 形无从分辨）。
 */
export function redoDefaultKeys(platform: NodeJS.Platform = process.platform): readonly string[] {
  return [...(platform === 'darwin' ? ['meta+shift+z'] : []), 'alt+shift+z', 'shift+f7'];
}

/**
 * 缺省动作册（单源——缺省键位与动作同册）。键串文法：修饰键序 ctrl+alt+
 * meta+shift+ + 键名（单字符或具名键，全小写）；具名键集 = NAMED_KEYS。
 * 编辑器族键位 = editor.ts dispatch 真源（批 10j 迁册——内部键表退役）。
 */
export const ACTION_CATALOG: readonly ActionDef[] = [
  // 全局键（路由层①——不可覆盖：中断与退出是会话生命线）
  // ESC 接线让路（界面美化役批 2——escape 扩入中断键集）：keys 数组形零结构
  // 改；escape 在路由层自带让路判据（overlay/popup 栈非空归浮层收屏——
  // ctrl+d 双绑同构先例：键在全局层、动作面携分诊）。escape 居首 =
  // keyText() 首键显示单源返回 escape（提示文案「按 ESC 取消对话」）。
  // ctrl+c 三态（R26——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252 翻档注）：
  // 分诊序在 backend 路由层①（警告视图→问题卡→模态→回搜态→清稿→中断/退出），
  // 册面只登键——标签如实带三态说明。
  {
    id: 'global.interrupt',
    scope: 'global',
    label: '中断当前 run（Ctrl+C：非空稿先清稿，闲态空稿退出）',
    keys: ['escape', 'ctrl+c'],
    overridable: false,
  },
  // ctrl+d 两态（R26——07 §4.1 L253 翻档注）：空稿且无浮层 = 退出；非空稿 =
  // 删后一字（editor.delete-forward 键路——层① 非空稿不消费透传编辑器）
  { id: 'global.quit', scope: 'global', label: '退出（空框时）', keys: ['ctrl+d'], overridable: false },
  // 真挂起（挖掘 41 轮件 III 增册至 39——ctrl+z SIGTSTP 交终端给 shell：
  // 换防底座 + priorRaw 复原 + 自发 SIGTSTP，SIGCONT 单次消费驱动
  // resumeMain；win32 早退键不生效——SIGTSTP 非 Windows 语义。不可覆盖
  // 安全位族（与 interrupt/quit 同族——挂起是会话生命线交互））
  { id: 'global.suspend', scope: 'global', label: '挂起回 shell（ctrl+z）', keys: ['ctrl+z'], overridable: false },
  // 模型循环（挂账解挂批 2026-09-15——ctrl+p 轮换会话模型；层③.5 应用动作路）
  {
    id: 'global.model-cycle',
    scope: 'global',
    label: '切换模型（下一轮对话起生效）',
    keys: ['ctrl+p'],
    overridable: true,
  },
  // 档位模式循环（2026-10-05 ZCode TUI 对标批增册至 31——shift+tab 轮换沙箱档位
  // 模式：计划/Auto/YOLO 循环前进；与 ctrl+p model-cycle 同构循环族——模式词/
  // 模型词两循环分立；数据源与 footer 行1 模式词同源单源（MODE_SHORT 换词表），
  // 循环即时换词、不写盘（写盘正门仍是 /approval preset 等命令族——07 §4.1 R5
  // 增册注）；可覆盖位——非「打断永可达」安全位族。2026-12-02 TUI 对标 Codex
  // 批 R03：循环至 danger 先经确认闸（闸内聚在宿主装配动作体 selectSandbox
  // ——本册只记键位；对标 codex 循环不含 Full Access，berry 循环含 danger 故设闸）
  {
    id: 'global.mode-cycle',
    scope: 'global',
    label: '循环切换沙箱模式（下一轮起生效）',
    keys: ['shift+tab'],
    overridable: true,
  },
  // 闲态教学键（V-3 注⑦④——`?` 开 /help 帮助副屏）：**投影位**——`?` 是可打印
  // 字符走 text 事件（引擎地面态恒产 text——key 路恒不命中），分诊真源在 backend
  // 路由层 text 路（空稿闲态门控）；本条目仅供 /help 册与 keyText 可发现性投影，
  // 绑定永不命中（overridable: false + 空键集防误配）。B4（2026-10-05 ZCode
  // TUI 对标批）扩双面键集：'?', 'ctrl+x h'——后者是 leader 前缀键系复合投影
  //（同下两席投影位；'?' 居首 = keyText 首键显示单源不随双面漂移）
  {
    id: 'global.help',
    scope: 'global',
    label: '打开快捷键帮助',
    keys: ['?', 'ctrl+x h'],
    overridable: false,
  },
  // leader 前缀键分支投影三席（B4——2026-10-05 ZCode TUI 对标批增册至 33；
  // 挖掘 36 轮批 [2] 扩第三席 copy——增册至 37）：键串文法不扩——'ctrl+x b'
  // 复合串是册面**投影位**（/help 可发现性），绑定永不命中（单段文法解析器
  // 天然不产此形，用户覆盖表恒拒复合串——malformed-binding 形；分诊真源 =
  // backend 层③.4 leader 态机，见 keys/leader.ts）。overridable: false——
  // 分支面无用户改键面
  {
    id: 'global.jobs',
    scope: 'global',
    label: '打开后台任务清单',
    keys: ['ctrl+x b'],
    overridable: false,
  },
  {
    id: 'global.copy-response',
    scope: 'global',
    label: '复制最近一条回复',
    keys: ['ctrl+x c'],
    overridable: false,
  },
  {
    id: 'global.model-picker',
    scope: 'global',
    label: '打开模型选择页',
    keys: ['ctrl+x m'],
    overridable: false,
  },
  // 思考块开关（批 10i——会话级折叠/展开）
  { id: 'thinking.toggle', scope: 'thinking', label: '思考块折叠/展开', keys: ['ctrl+t'], overridable: true },
  // 工具卡开关（批 10i——会话级展开/收起）
  { id: 'tools.toggle-expand', scope: 'tools', label: '工具卡展开/收起', keys: ['ctrl+o'], overridable: true },
  // 编辑器族（批 10j 迁册——dispatch 真源）
  // 提交键 = 裸 Enter（R25 ②——codex keymap.rs:1958 submit = Enter）；与换行
  // 键集共键裸 Enter 是唯一放行重叠（路由序提交先判——editor.ts 键序）。
  // R38（2026-12-02 TUI 对标 Codex 批，07 §4.1 L211 键面定形批注）：命令补全
  // 弹层有选中项时 Enter = 补全并执行（codex slash_input.rs:382-428 选中项即
  // 派发——`/mo` + Enter 直接执行 /model）；全量输入时穿透提交（特例律）；参数
  // / 提及弹层 Enter 仍只应用——标签如实带注（/help 键位册呈现）
  {
    id: 'editor.submit',
    scope: 'editor',
    label: '提交输入（命令补全弹层在场时补全并执行）',
    keys: ['enter'],
    overridable: true,
  },
  // Tab 提交键（R25 ① Tab 分职——2026-12-02 TUI 对标 Codex 批：codex keymap.rs:1959
  // queue = Tab）：弹层不在场时 Tab 是提交键——入队判据 = 任务运行中或已有排队
  // → 候跑提交（等同 queue-followup 动作），否则立即普通提交；闲态且无排队的
  // `!` 直达稿 Tab 无效（codex chat_composer.rs:3714-3722）。分诊真源 = backend
  // onQueueKey 闭包（编辑器只司键分发）；弹层在场 Tab 归弹层应用补全（层③ 先）
  { id: 'editor.queue', scope: 'editor', label: '提交（任务运行中则排队候跑）', keys: ['tab'], overridable: true },
  // 候跑提交（挂账解挂批 2026-09-15——busy 期显式排队候 run 终态种子新 run，不
  // 顶注不打断在飞 run）。R25 ③（2026-12-02）：缺省键 alt+enter 撤下让位换行
  // 键集——动作保留、**无缺省键**（keys 空集——keyText 诚实空串、/help 注记
  // 「未绑定」），可由键位覆盖位自绑（随 R09 键位可配机制落地后用户自配为
  // 排队；自绑到换行键集既占键须先迁走换行键——冲突校验整集对拍律）
  {
    id: 'editor.queue-followup',
    scope: 'editor',
    label: '候跑提交（当前回复结束后自动开始）',
    keys: [],
    overridable: true,
  },
  // 弹回排队末条（挖掘 47 轮件 A——codex edit_queued_message 对标：alt+↑ 收回
  // 编辑末条在队文本件，操控件/图片件保守跳过；jobs 光标激活态让位面板上移
  // ——键位裁决注 07 §4.1。增册至 40）
  {
    id: 'editor.queue-edit-last',
    scope: 'editor',
    label: '弹回排队末条（收回编辑）',
    keys: ['alt+up'],
    overridable: true,
  },
  // 剪贴板图片直贴（TUI 剪贴板图片直贴批——35 池件 2 + 39 轮 normalize_pasted_path
  // 变体面）：ctrl+v 读剪贴板图入稿占位（读链/受理链双 DI 缝——缺席键不劫持）；
  // 文本粘贴走 bracketed paste 通道零争键（cmd+v / ctrl+shift+v 不经本册位）。
  // 增册至 41（07 §4.1 R5 词条同笔）
  {
    id: 'editor.paste-image',
    scope: 'editor',
    label: '粘贴剪贴板图片',
    keys: ['ctrl+v'],
    overridable: true,
  },
  // 换行键集（R25 ③——codex keymap.rs:1970-1976 insert_newline 全列）：ctrl+j /
  // ctrl+m / shift+enter / alt+enter 另含裸 Enter 与提交键共用（共键放行重叠
  // ——editor.ts 键序提交先判，Enter 实提交；改绑提交键后 Enter 回归换行）。
  // alt+enter 自此不再作排队缺省（候跑缺省键让位 Tab）。ctrl+m 仅 kitty 轨可
  // 达（legacy 轨 ctrl+m 与 Enter 同发 CR——解码面归一 enter，键位册两轨同登）
  {
    id: 'editor.new-line',
    scope: 'editor',
    label: '换行',
    keys: ['shift+enter', 'ctrl+j', 'ctrl+m', 'alt+enter', 'enter'],
    overridable: true,
  },
  // 外部编辑器（挖掘 31 轮 [9]——codex external_editor 对标：ctrl+g 挂起主屏
  // 交出子进程，草稿播种临时 .md、退出读回整替；规范 07 §5 词条）
  { id: 'editor.external-edit', scope: 'editor', label: '用外部编辑器编辑草稿', keys: ['ctrl+g'], overridable: true },
  // undo / redo（R25 ⑤——codex keymap.rs:1884-1901 缺省键族；键集按平台档铸
  // ——undoDefaultKeys / redoDefaultKeys 两纯函数单源，测试显式注入平台控矩阵）
  { id: 'editor.undo', scope: 'editor', label: '撤销', keys: undoDefaultKeys(), overridable: true },
  { id: 'editor.redo', scope: 'editor', label: '重做', keys: redoDefaultKeys(), overridable: true },
  { id: 'editor.move-left', scope: 'editor', label: '光标左移', keys: ['left', 'ctrl+b'], overridable: true },
  { id: 'editor.move-right', scope: 'editor', label: '光标右移', keys: ['right', 'ctrl+f'], overridable: true },
  {
    id: 'editor.move-word-left',
    scope: 'editor',
    label: '左移一词',
    keys: ['alt+left', 'ctrl+left', 'alt+b'],
    overridable: true,
  },
  {
    id: 'editor.move-word-right',
    scope: 'editor',
    label: '右移一词',
    keys: ['alt+right', 'ctrl+right', 'alt+f'],
    overridable: true,
  },
  { id: 'editor.line-start', scope: 'editor', label: '行首', keys: ['home', 'ctrl+a'], overridable: true },
  { id: 'editor.line-end', scope: 'editor', label: '行尾', keys: ['end', 'ctrl+e'], overridable: true },
  // jump 族两态字符靶（editor.ts 头注语义同源——ctrl+] / ctrl+alt+] 先入待靶态、
  // 下一可打印字符为靶、jumpToChar 跳至该字符下/上一出现；此前误标「跳至下一/
  // 上一空行」与实装零交集，2026-09-20 TUI 战役定谳勘正——对拍锁在测试面）
  { id: 'editor.jump-forward', scope: 'editor', label: '跳至下一指定字符', keys: ['ctrl+]'], overridable: true },
  { id: 'editor.jump-backward', scope: 'editor', label: '跳至上一指定字符', keys: ['ctrl+alt+]'], overridable: true },
  { id: 'editor.page-up', scope: 'editor', label: '编辑器上翻页', keys: ['pageup'], overridable: true },
  { id: 'editor.page-down', scope: 'editor', label: '编辑器下翻页', keys: ['pagedown'], overridable: true },
  { id: 'editor.delete-backward', scope: 'editor', label: '向前删字符', keys: ['backspace'], overridable: true },
  { id: 'editor.delete-forward', scope: 'editor', label: '向后删字符', keys: ['delete', 'ctrl+d'], overridable: true },
  {
    id: 'editor.delete-word-backward',
    scope: 'editor',
    label: '向前删一词',
    keys: ['ctrl+w', 'alt+backspace'],
    overridable: true,
  },
  {
    id: 'editor.delete-word-forward',
    scope: 'editor',
    label: '向后删一词',
    keys: ['alt+d', 'alt+delete'],
    overridable: true,
  },
  { id: 'editor.delete-to-line-start', scope: 'editor', label: '删至行首', keys: ['ctrl+u'], overridable: true },
  { id: 'editor.delete-to-line-end', scope: 'editor', label: '删至行尾', keys: ['ctrl+k'], overridable: true },
  // kill-ring 消费键（R3 批 10j——kill 族键位即上方词删/行删既有条目，入环是行为升级非新键）
  { id: 'editor.yank', scope: 'editor', label: '粘贴最近 kill 段', keys: ['ctrl+y'], overridable: true },
  { id: 'editor.yank-pop', scope: 'editor', label: '环游标步进替换', keys: ['alt+y'], overridable: true },
  { id: 'editor.history-prev', scope: 'editor', label: '上一条历史', keys: ['up'], overridable: true },
  { id: 'editor.history-next', scope: 'editor', label: '下一条历史', keys: ['down'], overridable: true },
  // 历史回搜两席（挖掘 31 轮 [3]——codex history_search 对标）：ctrl+r 开搜
  // 兼向旧步进双义（codex 同形）、ctrl+s 向新步进；↑/↓ 搜索态内经既有
  // history-prev/next 册位兼作步进（不另立册目）
  {
    id: 'editor.history-search',
    scope: 'editor',
    label: '回搜历史（上一条命中）',
    keys: ['ctrl+r'],
    overridable: true,
  },
  {
    id: 'editor.history-search-next',
    scope: 'editor',
    label: '回搜历史（下一条命中）',
    keys: ['ctrl+s'],
    overridable: true,
  },
  // 回看器域首枚（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork：增册至
  // 38〔global 8 + thinking 1 + tools 1 + editor 27 + history 1〕）。e 进入
  // 用户消息回溯选择态——键位投影位（可打印字符走 text 事件，绑定永不命中
  // key 路；分诊真源 = history-viewer text 路单字符镜像，'?' help 条目同构
  // 投影位注释先例）；↑/↓/enter/esc/q 是选择态内语义键不入册（viewer 态机
  // 自持——与搜索模态键面同律）
  {
    id: 'history.fork-edit',
    scope: 'history',
    label: '选中消息回溯编辑',
    keys: ['e'],
    overridable: true,
  },
  // 模态编辑域七席（39 池 P4·L——2026-10-18 模态编辑批增册至 48〔global 9 +
  // thinking 1 + tools 1 + editor 29 + history 1 + mode 7〕；07 §4.1 R5 mode
  // 域词条同笔）。**七条目全投影位**：可打印字符（i/a/x/p 等）走 text 事件
  // （引擎地面态恒产 text——key 路恒不命中）；复合串（dd/dw/yy 等）单段文法
  // 解析器天然不产（'ctrl+x b' 席同律）——键路绑定恒不命中，分诊真源 =
  // editor.ts 模态拦截层（interceptModal——normal/pending 态吃 text 字素、
  // pending 态吃 escape；dispatch 硬编在 modal-mode.ts 命令面）。overridable
  // 恒 false——模态键面无用户改键面（覆盖不生效即诚实关门）。escape 与
  // global.interrupt 同键（键→动作集整集对拍缺省册两集恒等放行——分层消解
  // 先例 ctrl+d 同律：路由层① 先分诊，闲态 escape 透传编辑器层归模态层）
  {
    id: 'mode.enter-insert',
    scope: 'mode',
    label: '进入插入态（i 光标处 / a 追加 / I 行首 / A 行尾 / o 下开行 / O 上开行）',
    keys: ['i', 'a', 'I', 'A', 'o', 'O'],
    overridable: false,
  },
  {
    id: 'mode.exit-insert',
    scope: 'mode',
    label: '插入态归普通态',
    keys: ['escape'],
    overridable: false,
  },
  {
    id: 'mode.motion',
    scope: 'mode',
    label: '移动（h/l 字符 · w/b 词 · 0/$ 行首尾 · gg/G 首末行）',
    keys: ['h', 'l', 'w', 'b', '0', '$', 'g', 'G'],
    overridable: false,
  },
  {
    id: 'mode.delete',
    scope: 'mode',
    label: '删除（x 字符 · dd 行 · dw/db 词 · d0/d$ 行段）',
    keys: ['x', 'dd', 'dw', 'db', 'd0', 'd$'],
    overridable: false,
  },
  {
    id: 'mode.yank',
    scope: 'mode',
    label: '复制（yy 行 · yw/yb 词 · y0/y$ 行段）',
    keys: ['yy', 'yw', 'yb', 'y0', 'y$'],
    overridable: false,
  },
  { id: 'mode.paste', scope: 'mode', label: '贴寄存器（p 后 / P 前）', keys: ['p', 'P'], overridable: false },
  { id: 'mode.undo', scope: 'mode', label: '撤销（普通态）', keys: ['u'], overridable: false },
];

/**
 * 具名键全集（键串文法的非单字符键位——键名与 InputDecoder 输出形同源小写）。
 * f1–f12 随 R25 ⑤ 入册（F7 = undo 键族——legacy 轨 TILDE_KEYS / SS3 同源键名）。
 */
const NAMED_KEYS: ReadonlySet<string> = new Set([
  'enter',
  'escape',
  'tab',
  'backspace',
  'delete',
  'insert',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  'space',
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f11',
  'f12',
]);

/**
 * 键串文法校验：修饰键（固序可选项 ctrl+alt+meta+shift+——序错即畸形）+ 单字符
 * （非空白可打印）或具名键。meta 第四修饰随 R25 ⑤ 入文法（macOS cmd 键表达位）。
 */
function isValidBinding(binding: string): boolean {
  const match = /^(?:ctrl\+)?(?:alt\+)?(?:meta\+)?(?:shift\+)?(\S.*)$/.exec(binding);
  if (match === null) return false;
  const key = match[1]!;
  if (key.includes('+')) return false; // 键位段内不纳 '+' 号本身之外的修饰残留（畸形形）
  return key.length === 1 ? /[^\s]/.test(key) : NAMED_KEYS.has(key);
}

/** 路由消费的键事实形（engine InputEvent 的窄面——键 + 修饰位族） */
export interface KeyInput {
  readonly key: string;
  readonly ctrl?: boolean;
  readonly alt?: boolean;
  readonly shift?: boolean;
  readonly meta?: boolean;
}

/**
 * 动作投影（R5 批 10k /help 键位册数据源）：册条目 + 解析后当前键集
 * （用户覆盖生效形——拒载已回退缺省，投影只呈生效态）。
 */
export interface ActionView {
  readonly id: string;
  readonly scope: ActionScope;
  readonly label: string;
  readonly keys: readonly string[];
  /** 可覆盖性透传（/help 注记判据真源——ctrl+p 等可覆盖全局键不标「不可覆盖」） */
  readonly overridable: boolean;
}

/**
 * 键事件 → 规范键串（'ctrl+t' / 'alt+ctrl+]' / 'shift+enter' 形——修饰键序
 * 恒 ctrl+alt+meta+shift+）。meta 修饰随 R25 ⑤ 入串（'meta+z'——macOS cmd+z
 * 撤销键；kitty 轨 super/cmd 位折叠进 meta）：此前「meta 返回 null 不入门」律
 * 自此不再适用——cmd 族仅入 undo / redo 两席，未入册的 meta 组合仍无动作
 * 命中（零争终端快捷键面）。
 *
 * 大写字母 = shift 形（R25 ⑤——2026-12-02 TUI 对标 Codex 批）：legacy 轨无
 * shift 修饰位，大小写即 shift 的唯一载体（`\x1bZ` = alt+shift+z 解码为
 * key 'Z' + alt——裸小写化会丢 shift 形，redo 的 shift 形在 legacy 轨落成
 * alt+z 误触 undo）。仅辖单字符且大小写相异之形（ASCII 字母及同类）；具名键
 * （enter / f7 …）与 kitty 轨（shift 位显式、键名恒小写）不受波及。
 */
export function keyEventToBinding(ev: KeyInput): string | null {
  const lower = ev.key.toLowerCase();
  // 大写字母即 shift（legacy 轨载体）；显式 shift 位恒认
  const shift = ev.shift === true || (ev.key.length === 1 && ev.key !== lower);
  let prefix = '';
  if (ev.ctrl === true) prefix += 'ctrl+';
  if (ev.alt === true) prefix += 'alt+';
  if (ev.meta === true) prefix += 'meta+';
  if (shift) prefix += 'shift+';
  return prefix + lower;
}

/** 拒载形（四形——见件头注；detail 为点名文案） */
export interface KeybindingRejection {
  readonly kind: 'unknown-action' | 'not-overridable' | 'malformed-binding' | 'conflict';
  readonly actionId?: string;
  readonly binding?: string;
  readonly detail: string;
}

/** 解析产物：动作 → 当前键集（缺省或覆盖后）+ 拒载清单 */
export interface ResolvedKeybindings {
  readonly keysByAction: ReadonlyMap<string, readonly string[]>;
  readonly rejections: readonly KeybindingRejection[];
}

/** 缺省册索引（id → 定义——O(1) 查阅位） */
const CATALOG_BY_ID: ReadonlyMap<string, ActionDef> = new Map(ACTION_CATALOG.map((def) => [def.id, def]));

/**
 * 用户覆盖解析 + 校验（纯函数——装配面与测试直锁消费）。
 *
 * 冲突判据：把「缺省册 + 已受理覆盖」全量倒排成 键 → 动作集；某键的动作集
 * 超过一个时，与缺省册该键的动作集整集对拍——**恰等**才放行（缺省册既有
 * 的分层消耦双绑〔ctrl+d〕是既定形），否则该键上所有覆盖条目全数拒载
 * （回退缺省键位，点名冲突对）。
 */
export function resolveKeybindings(overrides?: Readonly<Record<string, string>>): ResolvedKeybindings {
  // 第一步：逐条预检（未知动作 / 不可覆盖 / 畸形键串——此三形只涉单条，直接拒）
  const staged = new Map<string, string>(); // 已预检受理的覆盖（动作 → 键串）
  const rejections: KeybindingRejection[] = [];
  if (overrides !== undefined) {
    for (const [actionId, binding] of Object.entries(overrides)) {
      const def = CATALOG_BY_ID.get(actionId);
      if (def === undefined) {
        rejections.push({ kind: 'unknown-action', actionId, detail: `未知动作 ${actionId}——不在动作册` });
        continue;
      }
      if (!def.overridable) {
        rejections.push({ kind: 'not-overridable', actionId, binding, detail: `${def.label}（${actionId}）不可覆盖` });
        continue;
      }
      if (!isValidBinding(binding)) {
        rejections.push({
          kind: 'malformed-binding',
          actionId,
          binding,
          detail: `键串 ${binding} 不合文法（ctrl+alt+shift+ 修饰序 + 单字符/具名键）`,
        });
        continue;
      }
      staged.set(actionId, binding); // 后写覆盖前写（同动作多条以末条为准——对象键序语义）
    }
  }

  // 第二步：冲突检测（键 → 动作集整集对拍缺省册）
  const keysByAction = new Map<string, readonly string[]>(ACTION_CATALOG.map((def) => [def.id, def.keys]));
  if (staged.size > 0) {
    for (const [actionId, binding] of staged) keysByAction.set(actionId, [binding]);
    // 倒排：键 → 动作集（受理后的全量形）
    const actionsByBinding = new Map<string, Set<string>>();
    for (const [actionId, keys] of keysByAction) {
      for (const key of keys) {
        const set = actionsByBinding.get(key) ?? new Set<string>();
        set.add(actionId);
        actionsByBinding.set(key, set);
      }
    }
    // 缺省册倒排（对拍基准——不随覆盖动）
    const defaultActionsByBinding = new Map<string, Set<string>>();
    for (const def of ACTION_CATALOG) {
      for (const key of def.keys) {
        const set = defaultActionsByBinding.get(key) ?? new Set<string>();
        set.add(def.id);
        defaultActionsByBinding.set(key, set);
      }
    }
    // 越集即冲突：该键上的覆盖条目全数拒载（回退缺省）
    const conflicted = new Set<string>(); // 已拒载动作（去重——一动作只报一次）
    for (const [binding, actions] of actionsByBinding) {
      if (actions.size < 2) continue; // 单动作键无冲突
      const preset = defaultActionsByBinding.get(binding);
      if (preset !== undefined && setsEqual(preset, actions)) continue; // 缺省册既有集——分层双绑既定形
      for (const actionId of actions) {
        if (!staged.has(actionId) || staged.get(actionId) !== binding || conflicted.has(actionId)) continue;
        conflicted.add(actionId);
        const peer = [...actions].filter((id) => id !== actionId).join(', ');
        rejections.push({
          kind: 'conflict',
          actionId,
          binding,
          detail: `键 ${binding} 冲突：${actionId} 与 ${peer} 同键（默认键位无此组合）`,
        });
      }
    }
    // 拒载回退：冲突动作回缺省键位
    for (const actionId of conflicted) {
      const def = CATALOG_BY_ID.get(actionId);
      if (def !== undefined) keysByAction.set(actionId, def.keys);
    }
  }
  return { keysByAction, rejections };
}

/** 集合相等（小集合全包含判定——册规模几十条，O(n²) 无虞） */
function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

/**
 * 键位注册表消费面（TuiBackend 装配位持有一个实例——会话级只读）。
 * rejections 非空时装配面负责呈报（拒载键不生效但点名可见——fail-loud）。
 */
export class Keymap {
  private readonly keysByAction: ReadonlyMap<string, readonly string[]>;
  readonly rejections: readonly KeybindingRejection[];

  constructor(overrides?: Readonly<Record<string, string>>) {
    const resolved = resolveKeybindings(overrides);
    this.keysByAction = resolved.keysByAction;
    this.rejections = resolved.rejections;
  }

  /** 事件命中判定（动作当前键集含该事件的规范键串即命中） */
  actionMatches(ev: KeyInput, actionId: string): boolean {
    const binding = keyEventToBinding(ev);
    return binding !== null && (this.keysByAction.get(actionId)?.includes(binding) ?? false);
  }

  /** 动作当前首键名（显示面单源——覆盖后随动；未知动作返空串） */
  keyText(actionId: string): string {
    return this.keysByAction.get(actionId)?.[0] ?? '';
  }

  /**
   * 动作册投影（R5 批 10k——/help 键位册数据源）：id/域/中文标签/解析后
   * 键集（拒载回退后的生效形）/可覆盖性（2026-10-03 三轮深扫批透传——/help
   * 注记随册不随域）。册序恒定（ACTION_CATALOG 声明序）。
   */
  get actions(): readonly ActionView[] {
    return ACTION_CATALOG.map((def) => ({
      id: def.id,
      scope: def.scope,
      label: def.label,
      keys: this.keysByAction.get(def.id) ?? def.keys,
      overridable: def.overridable,
    }));
  }

  /**
   * 键占用者判定（B4——2026-10-05 ZCode TUI 对标批——leader arm 键占用
   * fail-loud 判据）：解析后生效键集里恰含该键串的动作（用户覆盖把某动作
   * 挪上 ctrl+x 即命中——装配位点名 warn + leader 族整体禁用）。册面复合
   * 投影串（'ctrl+x b' 形）与单段键串恒不等——不误咬。无占用返 null
   * （缺省册 ctrl+x 零占用）。
   */
  actionOccupying(binding: string): ActionView | null {
    for (const view of this.actions) {
      if (view.keys.includes(binding)) return view;
    }
    return null;
  }
}
