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
 *
 * 2026-12-03 TUI 对标 Codex 批 3a 键位续批（07 §4.1 L253 翻档批注——Wave 2 键位续批）：
 * - R161 ①②④：主面保留键表 `RESERVED_KEYS` 导出（ctrl+c / ctrl+d / ctrl+v 与
 *   ctrl+alt+v / shift+tab / escape——codex MAIN_RESERVED_BINDINGS，keymap.rs:2961-2983；
 *   供多遍校验第二遍〔主面唯一〕与 leader 校验引用）；`global.mode-cycle` 与
 *   `editor.paste-image` 自可覆盖位改保留位（paste-image 补 ctrl+alt+v 别名）；
 *   拒载闭集四形扩五形增 `printable-reserved`（覆盖键串为无 ctrl/alt/meta 修饰的
 *   单字符〔含 shift+字母〕即拒——keymap.rs:2270-2278；册内缺省投影位豁免）；
 * - R161 ③：`global.help` 改真绑定可配（键集 '?' / 'shift+/' 两形，overridable
 *   ——codex composer.toggle_shortcuts；'ctrl+x h' 复合投影串退席）；
 * - R156：chat 域推理步进两席（alt+, / shift+down 与 alt+. / shift+up）、
 *   `editor.queue-edit-last` 补 shift+left、`global.mode-cycle-back` 缺省不绑；
 * - R157：list / pager 两域键面单源入册（投影位——codex keymap.rs:2159-2204；
 *   R09 作用域机制落地前先以投影位入册，消费面 = keys/list-nav.ts）；
 *   `global.model-cycle` 缺省 ctrl+p 撤下（终裁 30 ①——ctrl+p 让位 list.move_up
 *   与 editor.history-prev，动作保留供 keybindings 自绑；同键异义账 r-023）；
 * - R159：`InputContext` 上下文位集 + `ActionDef.when` 可选可用性门（routeEvent
 *   头现算一次——散置闸单源收编：教学键门 / ctrl+g / ctrl+v 门 / chat 域门）。
 *
 * 2026-12-03 Wave 8 键位契约泳道 1（07 §4.1 L253 R09 / R152 / R154 / R155 / R160
 * 翻档批注——R09 机制件同批）：
 * - R152 ① 值形：覆盖值放宽 `string | string[]`（数组 = 备选、首键主提示；`[]` =
 *   显式解绑——keyText 空串、/help 注「未绑定」；configured 在场即权威，保留扁平
 *   `keybindings.<action-id>` 零两级命名空间迁移）；
 * - R152 ② 四遍冲突校验：可打印保留（R161）→ 主面保留键显式遍 → 分域唯一 / 各面
 *   遮蔽（键 → 动作集整集对拍缺省册——editor 域禁占 escape、裸 enter 唯一放行
 *   R25 ④）→ 回退复查（冲突回退后重跑倒排直至不动点——回退缺省键与已受理覆盖
 *   撞键时一并拒载点名）；拒载粒度维持「弃该条 + warn 点名、非进程退出」；
 * - R152 ③ 即时生效：`Keymap.rebind(overrides)` 原地重算（键集 / 拒载 / 和弦表），
 *   共享本实例的编辑器 / 转录 / 面板提示面随之跟动；
 * - R152 ④ 文法别名与 f13–f24：修饰符任意序归一（ctrl|control / alt|option / shift /
 *   super|cmd|command→meta）、分隔符 `+` 为主形并认 `-` 为输入别名（键名 `-` 仍
 *   合法——undo 别名 ctrl+- 不破）、键名短别名（esc→escape / return→enter /
 *   pgup·page-up→pageup / pgdn·page-down→pagedown / del→delete / spacebar→space）、
 *   具名 f13–f24（MAX_FUNCTION_KEY = 24）；
 * - R09 ①② 和弦文法入注册表 + leader 前缀可配：键串扩两段「前缀 完成」（空格分段
 *   ——codex tui/src/keymap/chords.rs:1-8），解析归本册（`chords` 和弦表）、派发
 *   归路由 chord 小层（keys/leader.ts 同一待续位——不双写）；`global.leader` 入册
 *   （缺省 ctrl+x、可覆盖），册内 leader 和弦随生效前缀重前缀；leader 校验四类 =
 *   禁可打印字符与 AltGr / 既有键位撞车拒（ctrl+z 挂起位经冲突遍）/ 主面保留键拒 /
 *   单段前缀键；arm 键占用 fail-loud 既有律不翻（他动作挪上缺省 leader 键零拒载、
 *   族禁用归装配位呈报）；字母位 b / c / m / h 保留（R09 ④）；
 * - R154：`global.open-transcript` 缺省 ctrl+t（转录回看器入口——两模式按
 *   ownsScreen 分诊归屏幕泳道）、`thinking.toggle` 缺省改 `ctrl+x t`、
 *   `tools.toggle-expand` 缺省改 `ctrl+x o`（leader 字母位增 o / t）、
 *   `global.copy-response` 改真绑定单键 ctrl+o + `ctrl+x c` 分支别名（可覆盖）；
 *   `global.open-warnings` 缺省 f2 入册（R88 3c——处理器归警告面泳道）；
 * - R155 别名补齐款：history-prev / next 含 ctrl+p / ctrl+n（3a 已落）、line-start /
 *   end 含 meta+left / right、delete-backward 含 ctrl+h / shift+backspace（兼修
 *   legacy 0x08 ^H 退格丢失）、delete-word-backward 含 ctrl+backspace /
 *   ctrl+shift+backspace / ctrl+alt+h、delete-word-forward 含 ctrl+delete /
 *   ctrl+shift+delete、delete-forward 含 shift+delete、delete-to-line-start 含
 *   meta+backspace；global.model-cycle 缺省键撤下（3a 已落——动作保留可自绑）；
 * - R160：拒载 detail 三段式（事实 + 出路——07 §4.4 律二；配置路径与 /help 指路
 *   在装配位 keybindingRejectionNote 补全）。
 *
 * 2026-12-03 Wave 8 键位契约泳道 1 首轮独立冷读清偿（07 §4.1 L253 落码注——受理面 =
 * 派发面）：
 * - ①和弦值形只受理可和弦派发的动作：`isChordDispatchDomain` 单源判据（全局 / 聊天域
 *   + thinking.toggle / tools.toggle-expand 两席），预检对域外动作配两段串拒载并给出路
 *   （改单键）；backend chordDispatchable / filterChordTable 同读、用户受理的在域和弦
 *   无派发柄时经 chordHandleAbsentNotices 呈报（stagedChordActions 判据）；
 * - ②同动作「单键 + 同前缀和弦」= 冲突拒（去自遮蔽豁免——codex its prefix shadows）；
 * - ④显式 leader 与他动作同键两条全拒（既有形补锁）；主面保留键 detail 补出路句。
 */

/**
 * 输入上下文位集（R159——2026-12-03 TUI 对标 Codex 批 3a；对标 codex
 * tui/src/keymap/chords.rs:46-60 KeymapContextSet 的 u64 位集形）：routeEvent 头
 * 按 backend 现态现算一次，`ActionDef.when` 门与 leader 上下文门按位判。位名 =
 * 上下文态（非键名）——增位只扩位、不改既有位序。
 */
export const INPUT_CTX = Object.freeze({
  /** 编辑器在场（主屏输入框持焦——副屏 / 外编期不在场） */
  EDITOR: 1 << 0,
  /** 历史回搜态（ctrl+r 开搜中——搜索态吃尽一切键） */
  SEARCHING_HISTORY: 1 << 1,
  /** input-ask 应答窗在场（编辑器作应答车——稿位属应答车道） */
  INPUT_ASK: 1 << 2,
  /** 主屏 overlay 栈非空（ask 三面板模态占焦） */
  OVERLAY: 1 << 3,
  /** 补全弹层在场 */
  POPUP: 1 << 4,
  /** 后台任务段光标激活态 */
  JOBS_CURSOR: 1 << 5,
  /** leader 待续态（ctrl+x 已按、待分支字母） */
  LEADER_ARMED: 1 << 6,
  /** vim 模态编辑 normal 态 */
  MODAL_NORMAL: 1 << 7,
  /** vim 模态编辑 insert 态 */
  MODAL_INSERT: 1 << 8,
  /** vim 模态编辑 operator-pending 态 */
  MODAL_PENDING: 1 << 9,
  /** 任务忙态（在飞 run） */
  BUSY: 1 << 10,
  /** 草稿为空 */
  DRAFT_EMPTY: 1 << 11,
  /** jump 待靶态（ctrl+] 后待收靶字符——下一键是跳靶字符） */
  JUMP_PENDING: 1 << 12,
});

/** 输入上下文（位集——INPUT_CTX 各位的或） */
export type InputContext = number;

/** 位判：mask 内各位全在 ctx 中 */
export function ctxHas(ctx: InputContext, mask: number): boolean {
  return (ctx & mask) === mask;
}

/** 位判：mask 内各位全不在 ctx 中（清位判——可用性门的「无 X 态」形） */
export function ctxClear(ctx: InputContext, ...bits: number[]): boolean {
  return bits.every((bit) => (ctx & bit) === 0);
}

/** 动作域（冲突检测与 /help 分组〔10k〕的判据位；approval 随 Wave 3b R145 / R148(a) 入册） */
export type ActionScope =
  'global' | 'chat' | 'thinking' | 'tools' | 'editor' | 'history' | 'mode' | 'list' | 'pager' | 'approval';

/** 动作定义（册条目——id / 域 / 中文标签 / 缺省键位 / 可覆盖性 / 可选可用性门） */
export interface ActionDef {
  readonly id: string;
  readonly scope: ActionScope;
  readonly label: string;
  readonly keys: readonly string[];
  readonly overridable: boolean;
  /**
   * 可用性门（R159——可选；缺席 = 到达即可用）：入参 = routeEvent 头现算的
   * 上下文位集；键命中且门开才派发。散置闸（教学键门 / ctrl+g / ctrl+v /
   * chat 域门）在此单源收编——HUD / keymap-picker 据 when 门过滤可用动作
   * （R158 / R153 消费）。
   */
  readonly when?: (ctx: InputContext) => boolean;
}

/**
 * 主面保留键表（R161 ①——codex MAIN_RESERVED_BINDINGS，tui/src/keymap.rs:2961-2983
 * 的 berry 对位六键：fixed.interrupt_or_quit / fixed.quit / fixed.paste_image 两形 /
 * fixed.cycle_collaboration_mode / fixed.backtrack）。`/` `!` `@` `$` 四前缀是
 * text 路派生态（保留形不入键册）；alt+← / → 空稿代理导航为派生位（R225）。
 * 消费方 = 多遍冲突校验第二遍（主面唯一）与 leader 校验「主面保留键拒」引用。
 */
export const RESERVED_KEYS: readonly string[] = Object.freeze([
  'ctrl+c',
  'ctrl+d',
  'ctrl+v',
  'ctrl+alt+v',
  'shift+tab',
  'escape',
]);

/**
 * 「无模态面」可用性门（R159——chat 域动作与 ctrl+g / ctrl+v 共用）：无弹层 /
 * 无浮层 / 无 input-ask 应答窗 / 非回搜态。overlay 栈与弹层在层序上先于应用
 * 动作键消费（结构性已隔），此处入位是门单源的诚实形——when 门直读亦成立。
 */
const noModalSurface = (ctx: InputContext): boolean =>
  ctxClear(ctx, INPUT_CTX.POPUP, INPUT_CTX.OVERLAY, INPUT_CTX.INPUT_ASK, INPUT_CTX.SEARCHING_HISTORY);

/**
 * `?` 速查键可用性门（R159 × R161 ③；R158 ① 翻档——07 篇 L245 3d 规范先行，设计稿 B9
 * ShortcutsOverlay）：空稿 + 无模态面（无 overlay / 弹层 / input-ask / 回搜 / jump 待靶）——
 * **不看任务运行态**（对齐 codex toggle_shortcut_mode：忙态空稿照开、流式帧继续；原忙态闸
 * 随 B9 退席）。「非 paste burst」归事件轨（bracketed paste 走 paste 事件、不进 text 路；
 * 无 bracketed paste 的击键粘贴形——首字符开速查、次字符即收且入稿，输入不丢）；
 * 「无 hint_override」= 无模态面本体。与 leader 上下文门分门——leader 不看空稿与忙态。
 */
const helpShortcutGate = (ctx: InputContext): boolean =>
  ctxHas(ctx, INPUT_CTX.DRAFT_EMPTY) &&
  ctxClear(
    ctx,
    INPUT_CTX.INPUT_ASK,
    INPUT_CTX.OVERLAY,
    INPUT_CTX.POPUP,
    INPUT_CTX.JUMP_PENDING,
    INPUT_CTX.SEARCHING_HISTORY,
  );

/**
 * leader 上下文门（R159 ③——2026-12-03 翻档对齐 codex KeymapContextSet）：
 * 无 overlay / 弹层 / input-ask / 回搜 / jump 待靶即可 arm 或执行分支，**不看
 * 草稿空否与任务运行态**（去空稿闸与忙态闸、保留模态闸）。arm 门与分支门同源。
 */
export const leaderContextGate = (ctx: InputContext): boolean =>
  ctxClear(
    ctx,
    INPUT_CTX.OVERLAY,
    INPUT_CTX.POPUP,
    INPUT_CTX.INPUT_ASK,
    INPUT_CTX.SEARCHING_HISTORY,
    INPUT_CTX.JUMP_PENDING,
  );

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
  // 模型循环（挂账解挂批 2026-09-15——ctrl+p 轮换会话模型；层③.5 应用动作路）。
  // R55 让位（终裁 30 ①——07 §4.1 L253 翻档注，2026-12-03 TUI 对标 Codex 批 3a）：
  // ctrl+p 缺省键撤下让位 editor.history-prev / list.move-up；动作保留、可由用户
  // 自绑（正门 ctrl+x m 与 /model）。无缺省键形 = keys 空集（keyText 诚实空串、
  // /help 注记「未绑定」——editor.queue-followup 同律）
  {
    id: 'global.model-cycle',
    scope: 'global',
    label: '切换模型（下一轮对话起生效）',
    keys: [],
    overridable: true,
  },
  // 档位模式循环（2026-10-05 ZCode TUI 对标批增册；2026-12-03 3a R161 ①：自可覆盖位
  // 改保留位 overridable: false——codex fixed.cycle_collaboration_mode，keymap.rs:2969-2972；
  // 标签同步改权限档；循环至 danger 先经 R03 确认闸——闸内聚在宿主装配 selectSandbox）
  {
    id: 'global.mode-cycle',
    scope: 'global',
    label: '循环切换权限档（进 danger 档先确认）',
    keys: ['shift+tab'],
    overridable: false,
  },
  // 档位模式反向循环（2026-12-03 3a R156 ③——codex keymap.rs:1951-1952：缺省不绑供
  // keybindings 自绑；onModeCycle(-1) 与正向同经 R03 danger 档确认闸）
  {
    id: 'global.mode-cycle-back',
    scope: 'global',
    label: '反向循环切换权限档（进 danger 档先确认）',
    keys: [],
    overridable: true,
  },
  // 快捷帮助（2026-12-03 3a R161 ③ 翻档：自「? 教学键投影位」改真绑定可配——
  // codex composer.toggle_shortcuts，keymap.rs:1960-1963 两形 '?' / 'shift+/'；
  // backend text 路按 keyText('global.help') 首键比对，改绑为 f1 等非单字符键后走 key 路 actionMatches。
  // Wave 8 R09 ①：'ctrl+x h' 自投影串复归为**真和弦**（和弦真源在注册表——R161 ③
  // 「leader 分支 h 改映射同一动作、和弦真源在 R09 ① 注册表」的兑现位）；居末 =
  // keyText 首键显示单源仍是 '?'（底栏教学提示不随和弦漂移）
  {
    id: 'global.help',
    scope: 'global',
    label: '打开快捷键帮助',
    keys: ['?', 'shift+/', 'ctrl+x h'],
    overridable: true,
    when: helpShortcutGate,
  },
  // leader 前缀键（Wave 8 R09 ②——07 §4.1 L253 R09 翻档批注「leader 前缀可配」）：
  // 两段和弦的前缀、缺省 ctrl+x（单段前缀键——数组 = 多前缀备选、`[]` = 解绑即
  // 册内 leader 和弦全部失锚）。校验四类 = 禁可打印字符与 AltGr / 既有键位撞车拒
  //（ctrl+z 挂起位经冲突遍）/ 主面保留键拒 / 单段前缀键（和弦串 malformed）。
  // 前缀键不是可派发动作：actionMatches 命中只作武装依据（路由 chord 小层消费），
  // 不入主面保留键显式遍与占用判定（actionOccupying 跳过本条——B4 arm 键占用
  // fail-loud 既有律不翻：他动作挪上本键零拒载、族禁用归装配位呈报）
  {
    id: 'global.leader',
    scope: 'global',
    label: 'leader 前缀键（按后接分支字母）',
    keys: ['ctrl+x'],
    overridable: true,
  },
  // 转录回看器入口（Wave 8 R154 ①——codex app.open_transcript 缺省 ctrl+t，
  // keymap.rs:1923；ctrl+t 自 thinking.toggle 让位——R09 ③ 单键席位让位 codex 缺省义）。
  // inline 下沿现行 /history 回看器开合入口（装配位命令派发单源）；全屏转录模式下
  // 的「切换呈现态」语义归屏幕泳道（ownsScreen 分诊——本册只登键）。门 = 无模态面
  //（弹层 / 浮层 / 应答窗 / 回搜在场让位——与 copy-response 同律）
  {
    id: 'global.open-transcript',
    scope: 'global',
    label: '打开转录回看器',
    keys: ['ctrl+t'],
    overridable: true,
    when: noModalSurface,
  },
  // 警告视图入口（3c R88 规范先行——Wave 8 随键位契约批入册；codex app.open_warnings
  // 缺省 f2，keymap.rs:1927）：本批**只入册**——处理器（/warnings 命令与警告面）归
  // 警告面泳道，键按下按「未绑定处理器的动作」现行兜底走（主面无匹配归编辑器终局
  // 丢弃）；入册即过多遍校验（他动作挪上 f2 拒——新默认让位机制后置）
  {
    id: 'global.open-warnings',
    scope: 'global',
    label: '打开警告视图',
    keys: ['f2'],
    overridable: true,
  },
  // leader 前缀键分支投影三席（B4——2026-10-05 ZCode TUI 对标批增册至 33；
  // 挖掘 36 轮批 [2] 扩第三席 copy——增册至 37）。Wave 8 R09 ① 翻档：'ctrl+x b'
  // 自**投影位**（绑定永不命中）改**真和弦**——解析在本册 chords 和弦表、派发在
  // 路由 chord 小层（keys/leader.ts 同一待续位）；册内和弦随生效 leader 前缀重前缀
  //（用户显式覆盖的和弦串按字面前缀）。jobs / model-picker 维持不可覆盖（分支面
  // 无用户改键面——R154 只给 thinking / tools / copy 三席开可改键）
  {
    id: 'global.jobs',
    scope: 'global',
    label: '打开后台任务清单',
    keys: ['ctrl+x b'],
    overridable: false,
  },
  // 复制最近一条回复（挖掘 36 轮批 [2] 增册；Wave 8 R154 ⑥ 翻档：自复合投影串
  // 'ctrl+x c' 改真绑定单键 ctrl+o（codex app.copy 缺省键——tools.toggle-expand 自
  // ctrl+o 让位，R09 ③）+ 'ctrl+x c' 留为 leader 分支别名；overridable 翻 true。
  // 路由位在模态快捷键之后、弹层在场时让位弹层（noModalSurface 门单源）；分支
  // 消费 = dispatch '/copy' 单源
  {
    id: 'global.copy-response',
    scope: 'global',
    label: '复制最近一条回复',
    keys: ['ctrl+o', 'ctrl+x c'],
    overridable: true,
    when: noModalSurface,
  },
  {
    id: 'global.model-picker',
    scope: 'global',
    label: '打开模型选择面板',
    keys: ['ctrl+x m'],
    overridable: false,
  },
  // 对话域（2026-12-03 3a R156 ①——codex ChatKeymap，keymap.rs:1943-1950）：
  // 推理力度步进两席——仅无弹层/无浮层/无 input-ask/非回搜时生效（noModalSurface
  // 门单源）；沿 THINKING_LEVELS 序步进、到边界 notify info、会话内级别不写盘
  {
    id: 'chat.decrease-reasoning-effort',
    scope: 'chat',
    label: '降低推理力度（会话级）',
    keys: ['alt+,', 'shift+down'],
    overridable: true,
    when: noModalSurface,
  },
  {
    id: 'chat.increase-reasoning-effort',
    scope: 'chat',
    label: '提高推理力度（会话级）',
    keys: ['alt+.', 'shift+up'],
    overridable: true,
    when: noModalSurface,
  },
  // 思考块开关（批 10i——会话级折叠/展开）。Wave 8 R154 ①②：缺省键自 ctrl+t 让位
  // global.open-transcript（codex 缺省义——R09 ③），改 leader 和弦 ctrl+x t（leader
  // 字母位表 b/c/m/h 之外增 t；可改键——和弦串与单键串同为合法覆盖值形）
  { id: 'thinking.toggle', scope: 'thinking', label: '思考块折叠/展开', keys: ['ctrl+x t'], overridable: true },
  // 工具卡开关（批 10i——会话级展开/收起）。Wave 8 R154：缺省键自 ctrl+o 让位
  // global.copy-response，改 leader 和弦 ctrl+x o（字母位增 o）
  { id: 'tools.toggle-expand', scope: 'tools', label: '工具卡展开/收起', keys: ['ctrl+x o'], overridable: true },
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
  // 弹回排队末条（挖掘 47 轮件 A + 2026-12-03 3a R156 ②——codex edit_queued_message
  // 对标，keymap.rs:1953）：alt+↑ 居首维持主提示，补 shift+left 别名（kitty 轨可达）；
  // 非空稿弹回前先把现稿入输入史再替换（无损对齐——终裁 35 ③）；jobs 光标激活态
  // alt+↑ 让位面板上移（键别分诊归 backend 层③.5）。when 门与 backend 弹回闭包
  // 同判（应答窗 / 回搜态不弹）——分发经编辑器层④，闭包是该门的执法位
  {
    id: 'editor.queue-edit-last',
    scope: 'editor',
    label: '弹回排队末条（收回编辑）',
    keys: ['alt+up', 'shift+left'],
    overridable: true,
    when: (ctx) => ctxClear(ctx, INPUT_CTX.INPUT_ASK, INPUT_CTX.SEARCHING_HISTORY),
  },
  // 剪贴板图片直贴（TUI 剪贴板图片直贴批 + 2026-12-03 3a R161 ② 翻档：自可覆盖位改
  // 保留位 overridable: false 并补 ctrl+alt+v 别名——codex fixed.paste_image 两键，
  // keymap.rs:2967-2968；文本粘贴走 bracketed paste 通道零争键）
  {
    id: 'editor.paste-image',
    scope: 'editor',
    label: '粘贴剪贴板图片',
    keys: ['ctrl+v', 'ctrl+alt+v'],
    overridable: false,
    when: noModalSurface,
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
  {
    id: 'editor.external-edit',
    scope: 'editor',
    label: '用外部编辑器编辑草稿',
    keys: ['ctrl+g'],
    overridable: true,
    when: noModalSurface,
  },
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
  // 行首 / 行尾（Wave 8 R155 别名补齐款——codex editor 缺省册 keymap.rs:1977-2039：
  // meta+left / meta+right 入列；kitty 轨 super/cmd 位折叠进 meta）
  { id: 'editor.line-start', scope: 'editor', label: '行首', keys: ['home', 'ctrl+a', 'meta+left'], overridable: true },
  { id: 'editor.line-end', scope: 'editor', label: '行尾', keys: ['end', 'ctrl+e', 'meta+right'], overridable: true },
  // jump 族两态字符靶（editor.ts 头注语义同源——ctrl+] / ctrl+alt+] 先入待靶态、
  // 下一可打印字符为靶、jumpToChar 跳至该字符下/上一出现；此前误标「跳至下一/
  // 上一空行」与实装零交集，2026-09-20 TUI 战役定谳勘正——对拍锁在测试面）
  { id: 'editor.jump-forward', scope: 'editor', label: '跳至下一指定字符', keys: ['ctrl+]'], overridable: true },
  { id: 'editor.jump-backward', scope: 'editor', label: '跳至上一指定字符', keys: ['ctrl+alt+]'], overridable: true },
  { id: 'editor.page-up', scope: 'editor', label: '编辑器上翻页', keys: ['pageup'], overridable: true },
  { id: 'editor.page-down', scope: 'editor', label: '编辑器下翻页', keys: ['pagedown'], overridable: true },
  // 删字 / 删词 / 行删族（Wave 8 R155 别名补齐款——codex keymap.rs:1977-2039 全列）：
  // delete-backward 增 ctrl+h（兼修 legacy 轨 0x08 ^H 退格丢失——C0 0x08 解码为
  // key 'h' + ctrl，修前零绑定即丢键）与 shift+backspace；delete-word-backward 增
  // ctrl+backspace / ctrl+shift+backspace / ctrl+alt+h；delete-word-forward 增
  // ctrl+delete / ctrl+shift+delete；delete-forward 增 shift+delete；
  // delete-to-line-start 增 meta+backspace；kill-whole-line 不立项
  {
    id: 'editor.delete-backward',
    scope: 'editor',
    label: '向前删字符',
    keys: ['backspace', 'ctrl+h', 'shift+backspace'],
    overridable: true,
  },
  {
    id: 'editor.delete-forward',
    scope: 'editor',
    label: '向后删字符',
    keys: ['delete', 'ctrl+d', 'shift+delete'],
    overridable: true,
  },
  {
    id: 'editor.delete-word-backward',
    scope: 'editor',
    label: '向前删一词',
    keys: ['ctrl+w', 'alt+backspace', 'ctrl+backspace', 'ctrl+shift+backspace', 'ctrl+alt+h'],
    overridable: true,
  },
  {
    id: 'editor.delete-word-forward',
    scope: 'editor',
    label: '向后删一词',
    keys: ['alt+d', 'alt+delete', 'ctrl+delete', 'ctrl+shift+delete'],
    overridable: true,
  },
  {
    id: 'editor.delete-to-line-start',
    scope: 'editor',
    label: '删至行首',
    keys: ['ctrl+u', 'meta+backspace'],
    overridable: true,
  },
  { id: 'editor.delete-to-line-end', scope: 'editor', label: '删至行尾', keys: ['ctrl+k'], overridable: true },
  // kill-ring 消费键（R3 批 10j——kill 族键位即上方词删/行删既有条目，入环是行为升级非新键）
  { id: 'editor.yank', scope: 'editor', label: '粘贴最近 kill 段', keys: ['ctrl+y'], overridable: true },
  { id: 'editor.yank-pop', scope: 'editor', label: '环游标步进替换', keys: ['alt+y'], overridable: true },
  // 翻阅两席（R55——07 §4.1 L211 R55 翻档注：↑/↓ 翻阅许可 = 草稿空，或光标在
  // 全文首／末且文本等于上次召回条目）；ctrl+p / ctrl+n 入两席（codex editor
  // move_up = Up / ctrl+p、move_down = Down / ctrl+n——keymap.rs:1979-1980；
  // global.model-cycle 撤下 ctrl+p 缺省让位——终裁 30 ①）。回搜态内 ↑/↓ 兼作步进
  //（不另立册目——挖掘 31 轮 [3]）
  {
    id: 'editor.history-prev',
    scope: 'editor',
    label: '上一条历史',
    keys: ['up', 'ctrl+p'],
    overridable: true,
  },
  {
    id: 'editor.history-next',
    scope: 'editor',
    label: '下一条历史',
    keys: ['down', 'ctrl+n'],
    overridable: true,
  },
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
  // 列表导航域十席（2026-12-03 3a R157——codex ListKeymap，keymap.rs:2182-2204）：
  // R09 作用域机制落地前以投影位先入册（overridable: false，不参与主面冲突倒排；
  // 分诊真源 = keys/list-nav.ts，由 SelectPanel / picker 族 / popup 统一消费；
  // 可搜索面裸字母 j / k 入 query 不作导航）。r-023 同键异义账：list.move-up
  // ctrl+p vs editor.history-prev（作用域隔离）
  {
    id: 'list.move-up',
    scope: 'list',
    label: '列表上一项',
    keys: ['up', 'ctrl+p', 'ctrl+k', 'k'],
    overridable: false,
  },
  {
    id: 'list.move-down',
    scope: 'list',
    label: '列表下一项',
    keys: ['down', 'ctrl+n', 'ctrl+j', 'j'],
    overridable: false,
  },
  { id: 'list.move-left', scope: 'list', label: '列表向左切换', keys: ['left', 'ctrl+h'], overridable: false },
  { id: 'list.move-right', scope: 'list', label: '列表向右切换', keys: ['right', 'ctrl+l'], overridable: false },
  { id: 'list.page-up', scope: 'list', label: '列表上翻页', keys: ['pageup', 'ctrl+b'], overridable: false },
  { id: 'list.page-down', scope: 'list', label: '列表下翻页', keys: ['pagedown', 'ctrl+f'], overridable: false },
  { id: 'list.jump-top', scope: 'list', label: '列表跳至首项', keys: ['home'], overridable: false },
  { id: 'list.jump-bottom', scope: 'list', label: '列表跳至末项', keys: ['end'], overridable: false },
  { id: 'list.accept', scope: 'list', label: '列表选定当前项', keys: ['enter'], overridable: false },
  { id: 'list.cancel', scope: 'list', label: '列表取消关闭', keys: ['escape'], overridable: false },
  // 分页器域九席（2026-12-03 3a R157——codex PagerKeymap，keymap.rs:2159-2181）：
  // R09 作用域机制落地前以投影位先入册（overridable: false，不参与主面冲突倒排；
  // 分诊真源 = ScrollView 与只读 viewer 族；esc 收屏维持 berry 既有律、/history 内
  // esc 例外为进/退浏览见 R183；/jobs 例外维持 ctrl+c 打断）
  { id: 'pager.scroll-up', scope: 'pager', label: '视口上滚一行', keys: ['up', 'k'], overridable: false },
  { id: 'pager.scroll-down', scope: 'pager', label: '视口下滚一行', keys: ['down', 'j'], overridable: false },
  {
    id: 'pager.page-up',
    scope: 'pager',
    label: '视口上翻整页',
    keys: ['pageup', 'shift+space', 'ctrl+b'],
    overridable: false,
  },
  {
    id: 'pager.page-down',
    scope: 'pager',
    label: '视口下翻整页',
    keys: ['pagedown', 'space', 'ctrl+f'],
    overridable: false,
  },
  { id: 'pager.half-page-up', scope: 'pager', label: '视口上翻半页', keys: ['ctrl+u'], overridable: false },
  { id: 'pager.half-page-down', scope: 'pager', label: '视口下翻半页', keys: ['ctrl+d'], overridable: false },
  { id: 'pager.jump-top', scope: 'pager', label: '视口跳至顶部', keys: ['home'], overridable: false },
  { id: 'pager.jump-bottom', scope: 'pager', label: '视口跳至底部', keys: ['end'], overridable: false },
  { id: 'pager.close', scope: 'pager', label: '关闭只读查看页', keys: ['q', 'ctrl+c'], overridable: false },
  // 审批域两席（Wave 3b——07 §4.3 L415 / L417 R145 / R148(a)；册数 75 → 77）：
  // 模态期由 ApprovalPanel 消费，按 scope 隔离不与主面 editor.line-start（ctrl+a）或
  // mode.enter-insert（o）冲突；单修饰键或单字符均可在审批域自由改绑（非和弦派发域）。
  {
    id: 'approval.open-fullscreen',
    scope: 'approval',
    label: '全屏查看审批内容',
    keys: ['ctrl+a', 'ctrl+shift+a'],
    overridable: true,
  },
  {
    id: 'approval.open-thread',
    scope: 'approval',
    label: '查看审批来源线程',
    keys: ['o'],
    overridable: true,
  },
];

/** 具名功能键上限（R152 ④——codex config/src/tui_keymap.rs:28 MAX_FUNCTION_KEY：f1–f24 可配） */
export const MAX_FUNCTION_KEY = 24;

/**
 * 具名键全集（键串文法的非单字符键位——键名与 InputDecoder 输出形同源小写）。
 * f1–f12 随 R25 ⑤ 入册（F7 = undo 键族——legacy 轨 TILDE_KEYS / SS3 同源键名）；
 * f13–f24 随 R152 ④ 入册（可配表达位——两轨解码面是否产出该键名归 engine）。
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
  ...Array.from({ length: MAX_FUNCTION_KEY }, (_, i) => `f${i + 1}`),
]);

/** 修饰符别名表（R152 ④——codex tui_keymap.rs:683-712 归一序 ctrl/alt/shift/super；berry 第四修饰名 = meta） */
const MODIFIER_ALIASES: Readonly<Record<string, 'ctrl' | 'alt' | 'meta' | 'shift'>> = Object.freeze({
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
  super: 'meta',
  cmd: 'meta',
  command: 'meta',
  meta: 'meta',
});

/**
 * 键名短别名表（R152 ④——规范列六枚反向短名 esc / return / pgup / pgdn / del /
 * spacebar；page-up / page-down 两形随 `-` 分隔符别名一并收——codex 规范形对位）。
 */
const KEY_NAME_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  esc: 'escape',
  return: 'enter',
  pgup: 'pageup',
  'page-up': 'pageup',
  pgdn: 'pagedown',
  'page-down': 'pagedown',
  del: 'delete',
  spacebar: 'space',
});

/** 单段修饰词起手（`+` 或 `-` 分隔——`-` 是输入别名、规范形恒 `+`） */
const MODIFIER_HEAD_RE = /^(ctrl|control|alt|option|shift|super|cmd|command|meta)([+-])/;

/**
 * 单段键串归一（R152 ④）：小写化 → 修饰符任意序剥取（重复修饰 / 键名段残留修饰词
 * 即畸形）→ 键名短别名归一 → 固序 ctrl+alt+meta+shift+ 拼回。返回 null = 畸形。
 * 键名段含 `+` 即畸形（`+` 是分隔符——裸 `+` 键不可表达；`a+ctrl` 修饰在键后同拒）；
 * 键名 `-` 单字符合法（undo 别名 ctrl+- 在 `-` 分隔符文法下不破：`ctrl+-` 剥
 * `ctrl+` 后余 `-`、`ctrl--` 剥 `ctrl-` 后余 `-`——两形同归一）。
 */
export function normalizeStroke(raw: string): string | null {
  let rest = raw.trim().toLowerCase();
  if (rest === '') return null;
  const mods = new Set<'ctrl' | 'alt' | 'meta' | 'shift'>();
  for (;;) {
    const match = MODIFIER_HEAD_RE.exec(rest);
    if (match === null) break;
    const mod = MODIFIER_ALIASES[match[1]!]!;
    if (mods.has(mod)) return null; // 重复修饰（ctrl+control+a）
    mods.add(mod);
    rest = rest.slice(match[0].length);
  }
  if (rest === '') return null; // 缺键名（ctrl+ / shift-）
  if (rest.includes('+')) return null; // 键名段残留 `+`（a+ctrl / 裸 +）
  const key = KEY_NAME_ALIASES[rest] ?? rest;
  if (key.length === 1 ? /\s/.test(key) : !NAMED_KEYS.has(key)) return null;
  let out = '';
  if (mods.has('ctrl')) out += 'ctrl+';
  if (mods.has('alt')) out += 'alt+';
  if (mods.has('meta')) out += 'meta+';
  if (mods.has('shift')) out += 'shift+';
  return out + key;
}

/**
 * 键串归一（单段 / 两段和弦——R09 ① 和弦文法「前缀 完成」空格分段，codex
 * tui/src/keymap/chords.rs:1-8；三段以上畸形）。返回 null = 畸形。
 */
export function normalizeBinding(raw: string): string | null {
  const strokes = raw.trim().split(/\s+/);
  if (strokes.length > 2) return null;
  const prefix = normalizeStroke(strokes[0]!);
  if (prefix === null) return null;
  if (strokes.length === 1) return prefix;
  const completion = normalizeStroke(strokes[1]!);
  return completion === null ? null : `${prefix} ${completion}`;
}

/** 和弦判定（规范形含单个空格 = 两段「前缀 完成」） */
export function isChordBinding(binding: string): boolean {
  return binding.includes(' ');
}

/** 和弦拆段（非和弦返 null） */
export function splitChordBinding(binding: string): { readonly prefix: string; readonly completion: string } | null {
  if (!isChordBinding(binding)) return null;
  const [prefix, completion] = binding.split(' ');
  return { prefix: prefix!, completion: completion! };
}

/** 可打印单键判（无 ctrl / alt / meta 修饰的单字符——含 shift 形） */
function isPlainTextStroke(stroke: string): boolean {
  return /^(?:shift\+)?\S$/.test(stroke);
}

/** AltGr 形判（ctrl+alt+单字符——Windows 上可能是 AltGr 文本输入；codex key_hint::is_altgr） */
function isAltGrStroke(stroke: string): boolean {
  return /^ctrl\+alt\+\S$/.test(stroke);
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

/**
 * 拒载形（五形——R161 ④ 2026-12-03 翻档自四形扩五形，增 printable-reserved；
 * detail 为点名文案）。R160：detail 取 §4.4 律二三段式的前两段（事实 + 出路），
 * 配置路径段由装配位 keybindingRejectionNote 补全（本册零文件系统触感）。
 */
export interface KeybindingRejection {
  readonly kind: 'unknown-action' | 'not-overridable' | 'malformed-binding' | 'printable-reserved' | 'conflict';
  readonly actionId?: string;
  readonly binding?: string;
  readonly detail: string;
}

/** 解析产物：动作 → 当前键集（缺省或覆盖后；单键串与和弦串混列——册序即声明序）+ 拒载清单 + 用户受理的和弦动作 */
export interface ResolvedKeybindings {
  readonly keysByAction: ReadonlyMap<string, readonly string[]>;
  readonly rejections: readonly KeybindingRejection[];
  /**
   * 用户覆盖受理（预检过、冲突遍未拒）且键集含和弦的动作 id 列表（对象键序）：装配期
   * 「和弦待派发柄缺席、未生效」呈报的判据（backend chordHandleAbsentNotices）——只列
   * 用户自绑和弦，册内缺省和弦不入列（缺省席的柄在场性是装配形态非用户配置，裸构
   * 测试面零噪音）。
   */
  readonly stagedChordActions: readonly string[];
}

/**
 * 用户覆盖值形（R152 ①——07 §4.1 L253 R152 翻档批注「扁平动作 id 值形」）：
 * 单键串 / 多键备选（数组——首键主提示；`[]` = 显式解绑，configured 在场即权威）。
 * 和弦串（'ctrl+x t'）与单键串同为合法元素。
 */
export type KeybindingOverrideValue = string | readonly string[];

/** 用户覆盖表（动作 id → 值形——settings.json `keybindings` 键的读侧投影形） */
export type KeybindingOverrides = Readonly<Record<string, KeybindingOverrideValue>>;

/**
 * 和弦表（R09 ①——路由 chord 小层〔keys/leader.ts〕消费的注册表解析产物窄面；
 * leader.ts 零 Keymap 触感，只认本表）：
 * - prefixes：和弦前缀键 → 是否 leader 前缀（leader 前缀待续窗与普通和弦分立）；
 * - completions：前缀键 → 完成键 → 动作 id（同前缀下完成键唯一——和弦冲突校验已保）；
 * - leaderKeys：生效 leader 前缀键列（global.leader 当前键集——空 = 前缀键已解绑）。
 */
export interface ChordTable {
  readonly prefixes: ReadonlyMap<string, boolean>;
  readonly completions: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly leaderKeys: readonly string[];
}

/** 缺省 leader 前缀键（册内 leader 和弦的重前缀基准——规范形 ctrl+x） */
export const DEFAULT_LEADER_KEYS: readonly string[] = Object.freeze(['ctrl+x']);

/** 缺省册索引（id → 定义——O(1) 查阅位） */
const CATALOG_BY_ID: ReadonlyMap<string, ActionDef> = new Map(ACTION_CATALOG.map((def) => [def.id, def]));

/**
 * `global.help` 覆盖仍禁止的四枚前缀触发符（07 篇 L253 R161 勘正）：
 * `global.help` 强制经 `helpShortcutGate` 空稿门控，豁免常规 printable-reserved
 * 拒载以允许绑定 `?`、`f` 等未冲突单字符走 text 路（撞 `mode` 域等仍由冲突检测把关）；
 * 但仍拒 `/`、`!`、`@`、`$`，避免抢占斜杠命令、shell 直达与提及补全入口。
 */
const HELP_PREFIX_TRIGGER_KEYS: ReadonlySet<string> = new Set(['/', '!', '@', '$']);

/**
 * 可打印保留键判（R161 ④——codex tui/src/keymap.rs:2270-2278）：无 ctrl / alt /
 * meta 修饰的单字符键串（含 `shift+单字符`，如 `shift+a` / `shift+/`）即属可打印
 * 键，保留给文本输入面。具名键（f1 / enter / shift+tab 等）非单字符不受此判。
 */
export function isPrintableReservedBinding(binding: string): boolean {
  return isPlainTextStroke(binding);
}

/** 作用域是否参与主面冲突倒排（list / pager / approval 为副屏与模态浮层隔离域——层序已结构性隔离，不入主面冲突表以免同键异义误拒主面覆盖） */
function isMainConflictScope(scope: ActionScope): boolean {
  return scope !== 'list' && scope !== 'pager' && scope !== 'approval';
}

/**
 * 可和弦派发域（册内单源声明——07 §4.1 L253 落码注①「和弦值形只受理可和弦派发的动作」；
 * Wave 8 键位契约泳道 1 首轮独立冷读乙路 F1「受理面 > 派发面」清偿）：全局域 / 聊天域
 * 动作与 `thinking.toggle` / `tools.toggle-expand` 两席会话级开关——路由 chord 小层
 * （keys/leader.ts + backend 层⓪ 完成路 dispatchChordCompletion）结构性只派发这些动作；
 * leader 分支席（jobs / model-picker / help）属全局域自然在内。编辑器族 / 回看器翻页族 /
 * 模态 / 列表 / 翻页投影域不在域：派发面结构性不含（编辑器经 editor.handleEvent 吃单键、
 * 无「完成即执行目标动作处理器」的回灌路——codex 全域形立题后置），受理即静默失能且
 * 缺省键被整体替换（违 fail-loud 律）。
 *
 * 判据而非逐条声明位：规则本身是「域 + 两席」的作用域陈述，一处成文零漂移（逐条
 * `chord: true` 位是十三处副本）。消费方三处同读本函数、不得各写一份——
 * resolveKeybindings 预检（域外动作配两段串拒载——执法位）、backend chordDispatchable
 * （防御位——执法在前与判据不变式锁）与 filterChordTable（可派发过滤）。`global.leader`
 * 是前缀键自身非和弦目标（单段键专项 malformed 拒在前、永不以和弦命中）。
 */
export function isChordDispatchDomain(def: Pick<ActionDef, 'id' | 'scope'>): boolean {
  if (def.id === 'global.leader') return false;
  return (
    def.scope === 'global' || def.scope === 'chat' || def.id === 'thinking.toggle' || def.id === 'tools.toggle-expand'
  );
}

/** 动作 id → 是否在可和弦派发域（未知动作 / 域外动作 false——backend 可派发过滤的册侧判据入口） */
export function chordDispatchableAction(actionId: string): boolean {
  const def = CATALOG_BY_ID.get(actionId);
  return def !== undefined && isChordDispatchDomain(def);
}

/** 主面保留键的缺省持有者点名（RESERVED_KEYS 六键各有不可覆盖缺省持有者——拒载文案用） */
function reservedKeyHolder(binding: string): string {
  const holders = ACTION_CATALOG.filter((def) => isMainConflictScope(def.scope) && def.keys.includes(binding));
  return holders[0]?.id ?? '主面保留键';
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
 * 覆盖值形判（R152 ①——settings-store 读侧与 resolveKeybindings 预检共用的**单源**：
 * 两处不得各写一份校验；经 channels 公开面导出供 host 引用）：返回 undefined =
 * 好形（键串 / 键串数组且元素皆字符串）；否则坏因文案（点名用——键串文法与
 * 和弦形的语义校验仍归 resolveKeybindings）。
 */
export function keybindingValueProblem(raw: unknown): string | undefined {
  if (typeof raw === 'string') return undefined;
  if (Array.isArray(raw)) {
    return raw.every((item) => typeof item === 'string') ? undefined : '数组元素须皆为键串';
  }
  return '值须为键串或键串数组';
}

/**
 * 值形归一（string | string[] → 规范键串列）：值形经 keybindingValueProblem 单源判，
 * 逐元素 normalizeBinding，任一畸形返回首条坏原值；别名归一后重复条目去重保
 * 首见序（首键 = 主提示）。
 */
function normalizeOverrideKeys(
  raw: KeybindingOverrideValue,
): { readonly keys: readonly string[] } | { readonly bad: string } {
  if (keybindingValueProblem(raw) !== undefined) return { bad: String(raw) };
  const list = typeof raw === 'string' ? [raw] : raw;
  const keys: string[] = [];
  for (const item of list as readonly string[]) {
    const normalized = normalizeBinding(item);
    if (normalized === null) return { bad: item };
    if (!keys.includes(normalized)) keys.push(normalized);
  }
  return { keys };
}

/**
 * 生效键集（不动点迭代的每轮现算）：已受理覆盖 = staged 中未拒载者，其余回缺省册；
 * 册内缺省 leader 和弦（前缀恰为 DEFAULT_LEADER_KEYS 位）按生效 leader 前缀重前缀
 * （R09 ②「leader 前缀可配」——册内分支随前缀走；用户显式覆盖的和弦串按字面前缀）。
 * leader 已解绑（空集）时册内 leader 和弦失锚——整条让位（无前缀即无分支）。
 */
function effectiveBindings(
  staged: ReadonlyMap<string, readonly string[]>,
  rejected: ReadonlySet<string>,
): Map<string, readonly string[]> {
  const leaderStaged = staged.has('global.leader') && !rejected.has('global.leader');
  const leaderKeys = leaderStaged ? staged.get('global.leader')! : CATALOG_BY_ID.get('global.leader')!.keys;
  const keysByAction = new Map<string, readonly string[]>();
  for (const def of ACTION_CATALOG) {
    const override = staged.get(def.id);
    if (override !== undefined && !rejected.has(def.id)) {
      keysByAction.set(def.id, override);
      continue;
    }
    // 缺省回退形：册内 leader 和弦重前缀（多前缀备选逐前缀展开——codex leader_defaults 同律）
    const keys: string[] = [];
    for (const key of def.keys) {
      const chord = splitChordBinding(key);
      if (chord === null || chord.prefix !== DEFAULT_LEADER_KEYS[0]) {
        keys.push(key);
        continue;
      }
      for (const leader of leaderKeys) keys.push(`${leader} ${chord.completion}`);
    }
    keysByAction.set(def.id, keys);
  }
  return keysByAction;
}

/** 单键倒排（主面域——和弦串不入单键表） */
function invertSingles(
  keysByAction: ReadonlyMap<string, readonly string[]>,
  useDefaults: boolean,
): Map<string, Set<string>> {
  const byBinding = new Map<string, Set<string>>();
  for (const def of ACTION_CATALOG) {
    if (!isMainConflictScope(def.scope)) continue;
    const keys = useDefaults ? def.keys : keysByAction.get(def.id);
    if (keys === undefined) continue;
    for (const key of keys) {
      if (isChordBinding(key)) continue;
      const set = byBinding.get(key) ?? new Set<string>();
      set.add(def.id);
      byBinding.set(key, set);
    }
  }
  return byBinding;
}

interface EffectiveChord {
  readonly actionId: string;
  readonly prefix: string;
  readonly completion: string;
  readonly staged: boolean;
}

/** 生效和弦全集（主面域——staged 位标明来自用户覆盖） */
function effectiveChords(
  keysByAction: ReadonlyMap<string, readonly string[]>,
  staged: ReadonlyMap<string, readonly string[]>,
  rejected: ReadonlySet<string>,
): EffectiveChord[] {
  const chords: EffectiveChord[] = [];
  for (const def of ACTION_CATALOG) {
    if (!isMainConflictScope(def.scope)) continue;
    const keys = keysByAction.get(def.id);
    if (keys === undefined) continue;
    const stagedHere = staged.has(def.id) && !rejected.has(def.id);
    for (const key of keys) {
      const chord = splitChordBinding(key);
      if (chord !== null)
        chords.push({ actionId: def.id, prefix: chord.prefix, completion: chord.completion, staged: stagedHere });
    }
  }
  return chords;
}

/**
 * 冲突校验一轮（R152 ② 四遍——对当前生效键集判，返回本轮新拒载清单；调用位循环至
 * 零新拒载 = 不动点，即「回退复查」）：
 * 1. 可打印保留已在预检（第一遍）；
 * 2. 主面保留键显式遍：用户覆盖落 RESERVED_KEYS 六键 → conflict 点名保留键持有者；
 * 3. 分域唯一 + 各面遮蔽：主面域单键倒排整集对拍缺省册——某键动作集超 1 且与
 *    缺省册该键集不等时，该键上全部用户覆盖条目拒载（同域两动作同键 / 应用键遮蔽
 *    编辑键 / 编辑键遮蔽应用键同律；缺省既有双绑 ctrl+d 分层消解形与裸 Enter
 *    共键放行重叠不扰）。B4 既有律豁免：缺省 leader 键未被显式改绑、且恰有一个
 *    用户覆盖挪上该键时零拒载——占用呈报与族禁用归装配位（fail-loud warn）；
 * 4. 和弦遍：前缀须带修饰或非字符键（可打印 / AltGr 前缀拒）、完成键 ≠ 前缀
 *    （重按前缀保留给取消 / 续窗）、两段不落主面保留键、前缀不遮蔽任一在册单键
 *    （含本动作自己的单键——L253 落码注②；leader 前缀键自身豁免——同族）、同和弦两动作
 *    同前缀同完成键拒——用户覆盖方拒载（两方皆用户覆盖则两条全拒）。
 */
function conflictRound(
  keysByAction: ReadonlyMap<string, readonly string[]>,
  staged: ReadonlyMap<string, readonly string[]>,
  rejected: ReadonlySet<string>,
): KeybindingRejection[] {
  const round: KeybindingRejection[] = [];
  const marked = new Set<string>(); // 本轮已拒载动作（一动作只报一次）
  const leaderStaged = staged.has('global.leader') && !rejected.has('global.leader');
  const isDefaultLeaderKey = (key: string): boolean => !leaderStaged && DEFAULT_LEADER_KEYS.includes(key);
  const stagedSinglesOf = (actionId: string): readonly string[] =>
    staged.has(actionId) && !rejected.has(actionId)
      ? (staged.get(actionId) ?? []).filter((k) => !isChordBinding(k))
      : [];

  // 第 2 遍：主面保留键显式遍（审批等模态隔离域单键由面板自决，仍避主面保留键以免与 ctrl+c/ctrl+d/escape 冲突）
  for (const actionId of staged.keys()) {
    if (rejected.has(actionId)) continue;
    for (const key of stagedSinglesOf(actionId)) {
      if (!RESERVED_KEYS.includes(key)) continue;
      marked.add(actionId);
      round.push({
        kind: 'conflict',
        actionId,
        binding: key,
        detail: `键 ${key} 是主面保留键（${reservedKeyHolder(key)} 持有——中断 / 退出 / 粘贴 / 权限档循环 / 浮层收屏不可让位）——请换一个键`,
      });
      break;
    }
  }

  // 第 2.5 遍：审批模态域内唯一性（scope === 'approval' 隔离于主面，但域内两动作同键仍须冲突拒载）
  const approvalByBinding = new Map<string, Set<string>>();
  for (const def of ACTION_CATALOG) {
    if (def.scope !== 'approval') continue;
    const keys = keysByAction.get(def.id) ?? [];
    for (const key of keys) {
      if (isChordBinding(key)) continue;
      const set = approvalByBinding.get(key) ?? new Set<string>();
      set.add(def.id);
      approvalByBinding.set(key, set);
    }
  }
  for (const [binding, actions] of approvalByBinding) {
    if (actions.size < 2) continue;
    for (const actionId of actions) {
      if (!stagedSinglesOf(actionId).includes(binding) || marked.has(actionId)) continue;
      marked.add(actionId);
      const peer = [...actions].filter((id) => id !== actionId).join(', ');
      round.push({
        kind: 'conflict',
        actionId,
        binding,
        detail: `键 ${binding} 冲突：审批域内 ${actionId} 与 ${peer} 同键——请先迁走对家或另择键位`,
      });
    }
  }

  // 第 3 遍：分域唯一 + 各面遮蔽（整集对拍缺省册）
  const actionsByBinding = invertSingles(keysByAction, false);
  const defaultActionsByBinding = invertSingles(keysByAction, true);
  for (const [binding, actions] of actionsByBinding) {
    if (actions.size < 2) continue; // 单动作键无冲突
    const preset = defaultActionsByBinding.get(binding);
    if (preset !== undefined && setsEqual(preset, actions)) continue; // 缺省册既有集——分层双绑既定形
    const stagedOnes = [...actions].filter((id) => stagedSinglesOf(id).includes(binding));
    if (
      isDefaultLeaderKey(binding) &&
      stagedOnes.length === 1 &&
      preset !== undefined &&
      setsEqual(preset, new Set(['global.leader']))
    ) {
      continue; // B4 arm 键占用既有律：缺省 leader 键被占——零拒载，族禁用归装配位呈报
    }
    for (const actionId of stagedOnes) {
      if (marked.has(actionId)) continue;
      marked.add(actionId);
      const peer = [...actions].filter((id) => id !== actionId).join(', ');
      round.push({
        kind: 'conflict',
        actionId,
        binding,
        detail: `键 ${binding} 冲突：${actionId} 与 ${peer} 同键（默认键位无此组合）——先迁走对家或另择键位`,
      });
    }
  }

  // 第 4 遍：和弦
  const chords = effectiveChords(keysByAction, staged, rejected);
  const singleHolders = new Map<string, string[]>(); // 单键 → 持有动作（主面域生效形）
  for (const [binding, actions] of actionsByBinding) singleHolders.set(binding, [...actions]);
  for (const chord of chords) {
    if (!chord.staged || marked.has(chord.actionId)) continue;
    const spec = `${chord.prefix} ${chord.completion}`;
    const reject = (kind: KeybindingRejection['kind'], detail: string): void => {
      marked.add(chord.actionId);
      round.push({ kind, actionId: chord.actionId, binding: spec, detail });
    };
    if (isPlainTextStroke(chord.prefix) || isAltGrStroke(chord.prefix)) {
      reject(
        'printable-reserved',
        `和弦 ${spec} 的前缀 ${chord.prefix} 是可打印键——保留给文本输入；前缀请用 ctrl / alt / meta 修饰键或功能键`,
      );
      continue;
    }
    if (chord.completion === chord.prefix) {
      reject('malformed-binding', `和弦 ${spec} 的完成键与前缀相同——重按前缀保留给取消 / 续窗；请换一个完成键`);
      continue;
    }
    const reservedStroke = RESERVED_KEYS.includes(chord.prefix)
      ? chord.prefix
      : RESERVED_KEYS.includes(chord.completion)
        ? chord.completion
        : null;
    if (reservedStroke !== null) {
      reject(
        'conflict',
        `和弦 ${spec} 用到主面保留键 ${reservedStroke}（${reservedKeyHolder(reservedStroke)} 持有）——请换一个键`,
      );
      continue;
    }
    // 前缀遮蔽任一在册单键即拒——含本动作自己的单键（07 §4.1 L253 落码注②：同动作
    // 「单键 + 同前缀和弦」= 冲突拒；codex keymap/chords.rs validate_chord_conflicts
    // `its prefix shadows` 同律）：修前显式豁免本动作（id !== chord.actionId）→
    // 受理后单键成死键（层③.4 先武装即 return，f6 永不触发）。leader 前缀键自身
    // 豁免（同族——缺省 ctrl+x 是所有 leader 和弦的前缀）
    const shadowed = (singleHolders.get(chord.prefix) ?? []).filter((id) => id !== 'global.leader');
    if (shadowed.length > 0) {
      reject(
        'conflict',
        `和弦 ${spec} 的前缀 ${chord.prefix} 遮蔽 ${shadowed.join(', ')} 的单键——请先迁走该单键或换前缀`,
      );
      continue;
    }
    const rival = chords.find(
      (other) =>
        other.actionId !== chord.actionId && other.prefix === chord.prefix && other.completion === chord.completion,
    );
    if (rival !== undefined) {
      reject('conflict', `和弦 ${spec} 与 ${rival.actionId} 同和弦——请换一个完成键（和弦写法如 ctrl+x t）`);
    }
  }
  return round;
}

/**
 * 用户覆盖解析 + 校验（纯函数——装配面与测试直锁消费）。
 *
 * 校验序（R161 ④ 五形拒载闭集 + R152 ② 四遍）：
 * 1. 预检（第一遍可打印保留在内）：未知动作（unknown-action）/ 不可覆盖
 *    （not-overridable）/ 畸形键串或值形（malformed-binding——含 leader 多段、
 *    三段以上和弦）/ 可打印保留（printable-reserved——覆盖为无 ctrl/alt/meta 修饰
 *    的单字符或 shift+单字符即拒；global.help 四前缀触发符另拒；leader 与和弦
 *    前缀另拒 AltGr 形；history 域只读副屏 text 路镜像键豁免）；
 * 2. 冲突不动点：conflictRound 循环至零新拒载（每轮拒载者回退缺省后重判——
 *    回退复查）。
 * 拒载粒度 = 弃该条（动作整条覆盖回退缺省键集）+ warn 点名、非进程退出。
 */
export function resolveKeybindings(overrides?: KeybindingOverrides): ResolvedKeybindings {
  // 第一步：逐条预检（只涉单条，直接拒）
  const staged = new Map<string, readonly string[]>(); // 已预检受理的覆盖（动作 → 规范键串列）
  const rejections: KeybindingRejection[] = [];
  if (overrides !== undefined) {
    for (const [actionId, raw] of Object.entries(overrides)) {
      const def = CATALOG_BY_ID.get(actionId);
      if (def === undefined) {
        rejections.push({
          kind: 'unknown-action',
          actionId,
          detail: `未知动作 ${actionId}——不在动作册；动作 id 见 /help 键位册`,
        });
        continue;
      }
      const rawText = typeof raw === 'string' ? raw : Array.isArray(raw) ? JSON.stringify(raw) : String(raw);
      if (!def.overridable) {
        rejections.push({
          kind: 'not-overridable',
          actionId,
          binding: rawText,
          detail: `${def.label}（${actionId}）不可覆盖——可改绑其他动作或换一个键`,
        });
        continue;
      }
      const normalized = normalizeOverrideKeys(raw);
      if ('bad' in normalized) {
        rejections.push({
          kind: 'malformed-binding',
          actionId,
          binding: normalized.bad,
          detail: `键串 ${normalized.bad} 不合文法——如 \`ctrl+a\` / \`shift+enter\` / \`page-down\`（修饰键 ctrl+alt+meta+shift+ 任序 + 单字符/具名键 f1–f24；和弦两段如 ctrl+x t）`,
        });
        continue;
      }
      // leader 前缀键须单段（和弦串 / 空数组以外的多段形拒）
      if (actionId === 'global.leader' && normalized.keys.some((key) => isChordBinding(key))) {
        rejections.push({
          kind: 'malformed-binding',
          actionId,
          binding: rawText,
          detail: `leader 前缀键须为单段键串（如 ctrl+x）——不支持两段和弦`,
        });
        continue;
      }
      // 和弦值形只受理可和弦派发的动作（07 §4.1 L253 落码注①——受理面 = 派发面）：
      // 域外动作（编辑器族 / 回看器翻页族 / 模态投影域等）配两段串拒载并给出路（改单键）
      // ——修前受理而派发面结构性不含：缺省键整体丢失、按下前缀后完成键入稿（静默失能）。
      // kind 取 malformed-binding = 「值形对本动作不合法」（leader 多段拒同例——五形闭集不扩）
      if (!isChordDispatchDomain(def)) {
        const chord = normalized.keys.find((key) => isChordBinding(key));
        if (chord !== undefined) {
          rejections.push({
            kind: 'malformed-binding',
            actionId,
            binding: chord,
            detail: `动作 ${actionId}（${def.label}）不支持两段和弦 ${chord}——和弦只受理可经和弦派发的动作（全局 / 聊天域、思考块与工具卡开关）；请改为单键（如 ctrl+q）`,
          });
          continue;
        }
      }
      // 第五形拒载 printable-reserved（R161 ④ + 07 篇 L253 勘正）：覆盖为无
      // ctrl/alt/meta 修饰的单字符（含 shift+字母）即拒；豁免：① history 域只读
      // 副屏 text 路镜像键；② global.help（强制空稿门控不抢正文输入，支持未冲突
      // 单字符覆盖如 '?' / 'f'，但仍拒 '/' / '!' / '@' / '$' 四前缀触发符）。
      // R09 ②：leader 键与和弦前缀另拒 AltGr 形（ctrl+alt+字符——Windows 上可能是
      // AltGr 文本输入，codex keymap/chords.rs validate_binding_shape 同律）
      if (actionId === 'global.help') {
        const trigger = normalized.keys.find((key) => HELP_PREFIX_TRIGGER_KEYS.has(key));
        if (trigger !== undefined) {
          rejections.push({
            kind: 'printable-reserved',
            actionId,
            binding: trigger,
            detail: `键串 ${trigger} 不可绑定到 ${actionId}：前缀触发符保留给命令/shell/提及入口`,
          });
          continue;
        }
      } else if (def.scope !== 'history' && def.scope !== 'approval') {
        const printable = normalized.keys.find((key) => isPrintableReservedBinding(key));
        if (printable !== undefined) {
          rejections.push({
            kind: 'printable-reserved',
            actionId,
            binding: printable,
            detail: `键串 ${printable} 不可绑定到 ${actionId}：可打印键保留给文本输入——请改用带 ctrl / alt / meta 修饰的键或功能键`,
          });
          continue;
        }
        if (actionId === 'global.leader') {
          const altgr = normalized.keys.find((key) => isAltGrStroke(key));
          if (altgr !== undefined) {
            rejections.push({
              kind: 'printable-reserved',
              actionId,
              binding: altgr,
              detail: `键串 ${altgr} 不可作 leader 前缀键：ctrl+alt 字符可能是 AltGr 文本输入——请换一个前缀键`,
            });
            continue;
          }
        }
      }
      staged.set(actionId, normalized.keys); // 后写覆盖前写（同动作多条以末条为准——对象键序语义）
    }
  }

  // 第二步：冲突校验不动点（四遍 + 回退复查）
  const rejected = new Set<string>();
  for (;;) {
    const round = conflictRound(effectiveBindings(staged, rejected), staged, rejected);
    if (round.length === 0) break;
    for (const rejection of round) {
      if (rejected.has(rejection.actionId!)) continue; // 一动作只拒一次（防重复记录）
      rejected.add(rejection.actionId!);
      rejections.push(rejection);
    }
  }
  // 用户受理的和弦动作（冲突遍后定稿——被拒者已回退缺省不入列）
  const stagedChordActions = [...staged.keys()].filter(
    (actionId) => !rejected.has(actionId) && (staged.get(actionId) ?? []).some((key) => isChordBinding(key)),
  );
  return { keysByAction: effectiveBindings(staged, rejected), rejections, stagedChordActions };
}

/**
 * 键位注册表消费面（TuiBackend 装配位持有一个实例——会话级；R152 ③ 起可 rebind
 * 原地重算）。rejections 非空时装配面负责呈报（拒载键不生效但点名可见——fail-loud）。
 */
export class Keymap {
  private keysByAction: ReadonlyMap<string, readonly string[]>;
  private rejectionList: readonly KeybindingRejection[];
  private stagedChordActionList: readonly string[];
  private chordTableCache: ChordTable | null = null;

  constructor(overrides?: KeybindingOverrides) {
    this.keysByAction = new Map();
    this.rejectionList = [];
    this.stagedChordActionList = [];
    this.rebind(overrides);
  }

  /**
   * 原地重算（R152 ③ 即时生效）：keysByAction / rejections / 和弦表缓存按新覆盖表
   * 重算——共享本实例的消费面（编辑器 dispatch、转录键名提示、/help 投影、路由
   * chord 小层）随之跟动；装配位联动 leaderArmOccupant 复算 + footer 重建。
   * 无参 = 回缺省册。
   */
  rebind(overrides?: KeybindingOverrides): void {
    const resolved = resolveKeybindings(overrides);
    this.keysByAction = resolved.keysByAction;
    this.rejectionList = resolved.rejections;
    this.stagedChordActionList = resolved.stagedChordActions;
    this.chordTableCache = null;
  }

  /** 拒载清单（rebind 随动） */
  get rejections(): readonly KeybindingRejection[] {
    return this.rejectionList;
  }

  /**
   * 用户覆盖受理且含和弦的动作 id（rebind 随动）——装配位据此对无派发柄的在域动作
   * 呈报「和弦待派发柄缺席、未生效」（L253 落码注①：受理面 = 派发面在 backend 的
   * 后半边——注册表按域受理、派发柄在场性归装配形态，缺席不得静默剔除）。
   */
  stagedChordActions(): readonly string[] {
    return this.stagedChordActionList;
  }

  /** 事件命中判定（动作当前键集含该事件的规范键串即命中——和弦串单键事件恒不命中） */
  actionMatches(ev: KeyInput, actionId: string): boolean {
    const binding = keyEventToBinding(ev);
    return binding !== null && (this.keysByAction.get(actionId)?.includes(binding) ?? false);
  }

  /**
   * 可用性门判（R159——ActionDef.when）：动作在册且 when 在场按上下文位集判；
   * when 缺席或未知动作恒可用（门只收编在册声明——未声明门的动作到达即可用）。
   */
  actionAvailable(actionId: string, ctx: InputContext): boolean {
    return CATALOG_BY_ID.get(actionId)?.when?.(ctx) ?? true;
  }

  /** 键命中 ∧ 可用性门开（routeEvent 层③.5 应用动作键的派发判据——ctx 头部现算一次） */
  actionMatchesWhen(ev: KeyInput, actionId: string, ctx: InputContext): boolean {
    return this.actionMatches(ev, actionId) && this.actionAvailable(actionId, ctx);
  }

  /** 动作当前首键名（显示面单源——覆盖后随动；和弦给和弦串；未知动作 / 已解绑返空串） */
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
   * fail-loud 判据）：解析后生效键集里恰含该单键串的动作（用户覆盖把某动作
   * 挪上 ctrl+x 即命中——装配位点名 warn + leader 族整体禁用）。和弦串与单段
   * 键串恒不等——不误咬；global.leader 自身是前缀键持有者不算占用。无占用返 null
   * （缺省册 ctrl+x 零占用）。
   */
  actionOccupying(binding: string): ActionView | null {
    if (isChordBinding(binding)) return null;
    for (const view of this.actions) {
      if (!isMainConflictScope(view.scope) || view.id === 'global.leader') continue; // list/pager 投影域与 leader 自身不占
      if (view.keys.includes(binding)) return view;
    }
    return null;
  }

  /** 生效 leader 前缀键列（global.leader 当前键集——空 = 已解绑） */
  leaderKeys(): readonly string[] {
    return this.keysByAction.get('global.leader') ?? [];
  }

  /** leader arm 键占用者（任一生效前缀键被他动作实占即返该动作；null = 前缀键族可用） */
  leaderArmOccupant(): ActionView | null {
    for (const leader of this.leaderKeys()) {
      const occupant = this.actionOccupying(leader);
      if (occupant !== null) return occupant;
    }
    return null;
  }

  /**
   * 和弦表（R09 ①——路由 chord 小层消费；rebind 后按新键集重铸）。前缀位标 leader
   * 与否决定待续窗（leader 前缀 = 持久哨兵 PERSISTENT_WINDOW_MS、普通和弦 = CHORD_WINDOW_MS）。
   */
  get chords(): ChordTable {
    if (this.chordTableCache !== null) return this.chordTableCache;
    const leaderKeys = this.leaderKeys();
    const prefixes = new Map<string, boolean>();
    const completions = new Map<string, Map<string, string>>();
    for (const def of ACTION_CATALOG) {
      for (const key of this.keysByAction.get(def.id) ?? []) {
        const chord = splitChordBinding(key);
        if (chord === null) continue;
        prefixes.set(chord.prefix, leaderKeys.includes(chord.prefix));
        const under = completions.get(chord.prefix) ?? new Map<string, string>();
        // 同前缀同完成键两动作：和弦冲突校验对用户覆盖已拒；册内缺省恒唯一——
        // 首见者胜（册序）
        if (!under.has(chord.completion)) under.set(chord.completion, def.id);
        completions.set(chord.prefix, under);
      }
    }
    this.chordTableCache = Object.freeze({ prefixes, completions, leaderKeys });
    return this.chordTableCache;
  }
}
