/**
 * 高亮语言数据表（07 §4.1 R1 自研轻量词法器——批 10h）。
 *
 * 12 常用语言 × 五类 token（keyword / string / comment / number / function）+
 * R08 扩语言 13 种（2026-12-02 TUI 对标 Codex 批——07 篇 L207 注「语法高亮
 * 扩语言」；以对标来源 codex ~250 语言清单为对位，本词法器数据表能诚实覆盖
 * 的才列——注释定界 / 引号形 / 关键字集三形齐者；diff 行首前缀形、HTML 内嵌
 * PHP 等需词法器扩形的语言不列、诚实退单色）。
 * 纯数据件：只描语言形（注释定界符、引号形、关键字集），扫描算法归 scan.ts
 * 单源。覆盖语言外**诚实退单色**——不发明半高亮（R1 分句原文）。
 *
 * 关键字集取各语言核心常用词（非全规范词表——轻量子集的刻意裁剪）；
 * 函数名类走「标识符后随 `(`」通用判据（js/ts/python/go 及 R08 多数新语言），
 * shell/sql/markup 形不合该判据故关。
 */
import type { LanguageSpec } from './scan.js';

/** 关键字空白串 → Set（表载体紧凑形） */
function kw(text: string): ReadonlySet<string> {
  return new Set(text.split(/\s+/).filter((w) => w !== ''));
}

/** 语言表构造简写（缺省：无注释无引号无函数判据——逐字段覆写） */
function lang(over: Partial<Omit<LanguageSpec, 'keywords'>> & { keywords: string }): LanguageSpec {
  return {
    keywords: kw(over.keywords),
    ci: over.ci ?? false,
    lineComment: over.lineComment ?? [],
    blockComment: over.blockComment ?? [],
    stringQuotes: over.stringQuotes ?? [],
    tripleQuotes: over.tripleQuotes ?? [],
    functionCall: over.functionCall ?? false,
    identColonKey: over.identColonKey ?? false,
    linePrefixKeyword: over.linePrefixKeyword ?? false,
  };
}

/** TS / TSX（JS 超集——JS 词并入） */
export const TS_SPEC: LanguageSpec = lang({
  keywords: `abstract any as asserts async await boolean break case catch class const continue debugger
    declare default delete do else enum export extends false finally for from function get if implements
    import in infer instanceof interface is keyof let module namespace never new null number object of
    package private protected public readonly require return satisfies set static string super switch
    symbol this throw true try type typeof undefined union unknown var void while with yield
    console`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ["'", '"', '`'],
  functionCall: true,
});

/** JS / JSX（TS 子集——类型位词剥除） */
export const JS_SPEC: LanguageSpec = lang({
  keywords: `async await boolean break case catch class const continue debugger default delete do else
    export extends false finally for from function get if import in instanceof let new null of return
    set static super switch this throw true try typeof undefined var void while with yield
    console`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ["'", '"', '`'],
  functionCall: true,
});

/** JSON（三字面量即全部关键字——键位天然是字符串类） */
export const JSON_SPEC: LanguageSpec = lang({
  keywords: 'true false null',
  stringQuotes: ['"'],
});

/** Python（三引号跨行串 + # 行注释；内建函数走 ident+( 判据） */
export const PYTHON_SPEC: LanguageSpec = lang({
  keywords: `and as assert async await break class continue def del elif else except False finally for
    from global if import in is lambda None nonlocal not or pass raise return True try while with yield
    self cls print len range str int float dict list set tuple open type isinstance enumerate zip map
    filter sorted min max sum abs round super`,
  lineComment: ['#'],
  stringQuotes: ["'", '"'],
  tripleQuotes: ['"""', "'''"],
  functionCall: true,
});

/** Bash / Shell / Zsh（控制词 + 高频命令词并集；函数判据不合 shell 形故关） */
export const BASH_SPEC: LanguageSpec = lang({
  keywords: `if then else elif fi for while until do done case esac function return in select time
    local export readonly declare typeset unset shift source alias echo eval exec exit read set trap
    test true false cd pushd popd pwd ls cp mv rm mkdir rmdir touch cat grep sed awk find xargs sort
    uniq head tail wc chmod chown chgrp ln tar gzip gunzip zip unzip ssh scp curl wget git npm npx
    node python python3 pip pip3 printf`,
  lineComment: ['#'],
  stringQuotes: ['"', "'"],
});

/** SQL（关键字大小写不敏感；-- 行注释 + C 形块注释对） */
export const SQL_SPEC: LanguageSpec = lang({
  keywords: `select from where and or not null is in like between as on inner left right full outer
    join group by order having limit offset distinct union all insert into values update set delete
    create table drop alter index view primary key foreign references default check unique constraint
    begin commit rollback transaction case when then else end exists asc desc with recursive
    returning count sum avg min max true false integer int text varchar boolean timestamp date json
    blob real serial`,
  ci: true,
  lineComment: ['--'],
  blockComment: [['/*', '*/']],
  stringQuotes: ["'", '"'],
});

/** YAML（键位 ident: → keyword；# 行注释） */
export const YAML_SPEC: LanguageSpec = lang({
  keywords: 'true false null yes no on off',
  lineComment: ['#'],
  stringQuotes: ["'", '"'],
  identColonKey: true,
});

/** Go */
export const GO_SPEC: LanguageSpec = lang({
  keywords: `break case chan const continue default defer else fallthrough for func go goto if import
    interface map package range return select struct switch type var nil true false iota error any
    string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64
    complex64 complex128 byte rune bool append cap close copy delete imag len make new panic print
    println real recover`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'", '`'],
  functionCall: true,
});

/** Rust */
export const RUST_SPEC: LanguageSpec = lang({
  keywords: `as async await break const continue crate dyn else enum extern false fn for if impl in
    let loop match mod move mut pub ref return self static struct super trait true type unsafe use
    where while i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 usize isize f32 f64 str bool char String
    Vec Option Result Box Some None Ok Err println vec format panic assert`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"'],
  functionCall: true,
});

/** CSS（属性 + 高频取值并集——轻量子集；数字含单位由数字正则收尾） */
export const CSS_SPEC: LanguageSpec = lang({
  keywords: `color background background-color margin margin-top margin-right margin-bottom margin-left
    padding padding-top padding-right padding-bottom padding-left border border-radius border-color
    display position top right bottom left width height min-width max-width min-height max-height
    flex flex-direction flex-wrap flex-grow flex-shrink justify-content align-items align-self gap
    grid grid-template-columns grid-template-rows font font-size font-weight font-family text-align
    text-decoration line-height overflow overflow-x overflow-y z-index opacity transition transform
    cursor box-shadow content visibility white-space list-style important absolute relative fixed
    sticky static block inline-block inline-flex inline-grid grid flexbox none auto inherit initial
    unset solid dotted dashed pointer default px em rem vh vw s ms deg`,
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'"],
});

/** HTML / XML（标签名 + 高频属性词并集——通用扫描器的近似形） */
export const HTML_SPEC: LanguageSpec = lang({
  keywords: `html head body div span p a img ul ol li table thead tbody tr td th form input button
    label select option textarea script style link meta title header footer nav main section article
    aside details summary figure figcaption code pre blockquote strong em hr br iframe video audio
    source canvas svg path g rect circle class id href src type name value placeholder required
    async defer charset content rel media`,
  blockComment: [['<!--', '-->']],
  stringQuotes: ['"', "'"],
});

/** Markdown（行首结构前缀 → keyword；` 码段 → string；<!-- --> 注释） */
export const MARKDOWN_SPEC: LanguageSpec = lang({
  keywords: '',
  blockComment: [['<!--', '-->']],
  stringQuotes: ['`'],
  linePrefixKeyword: true,
});

/* ---------------- R08 扩语言十三种（2026-12-02 TUI 对标 Codex 批——07 篇 L207 注连带件） ---------------- */

/** Java（C 族注释形；字符串仅双引号——char 字面量不入引号集防撇号误吞） */
export const JAVA_SPEC: LanguageSpec = lang({
  keywords: `abstract assert boolean break byte case catch char class const continue default do double else
    enum extends final finally float for goto if implements import instanceof int interface long native new
    package private protected public record return short static strictfp super switch synchronized this throw
    throws transient try var void volatile while sealed permits yield true false null String Object Integer
    Long List Map ArrayList HashMap Set Optional Stream`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"'],
  functionCall: true,
});

/** C（双引号串 + 单引号 char 字面量并收引号集；头文件守卫与定宽整型词入集） */
export const C_SPEC: LanguageSpec = lang({
  keywords: `auto break case char const continue default do double else enum extern float for goto if inline
    int long register restrict return short signed sizeof static struct switch typedef union unsigned void
    volatile while _Bool _Alignas _Alignof _Static_assert NULL true false size_t ptrdiff_t intptr_t uintptr_t
    int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t FILE malloc free printf scanf`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** C++（C 超集 + C++ 词；raw string R"()" 与字符前缀不特判——轻量近似） */
export const CPP_SPEC: LanguageSpec = lang({
  keywords: `alignas alignof and asm auto bitand bitor bool break case catch char char8_t char16_t char32_t class
    concept const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype
    default delete do double dynamic_cast else enum explicit export extern false float for friend goto if
    inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected
    public register reinterpret_cast requires return short signed sizeof static static_assert static_cast
    struct switch template this thread_local throw true try typedef typeid typename union unsigned using
    virtual void volatile wchar_t while xor xor_eq override final std string vector map set unique_ptr
    shared_ptr make_shared make_unique size_t int8_t int16_t int32_t int64_t uint8_t uint64_t NULL`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** C#（verbatim / raw 字符串 @"…" 不特判——轻量近似） */
export const CSHARP_SPEC: LanguageSpec = lang({
  keywords: `abstract as async await base bool break byte case catch char checked class const continue decimal
    default delegate do double else enum event explicit extern false finally fixed float for foreach get goto
    if implicit in int interface internal is lock long namespace new null object operator out override params
    private protected public readonly ref record return sbyte sealed set short sizeof stackalloc static string
    struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile
    while var Task List Dictionary Linq Console IEnumerable`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** Kotlin（字符串模板 $ 不特判——IDENT_RE 首字符含 $ 故 $name 整体走标识符支路归 plain） */
export const KOTLIN_SPEC: LanguageSpec = lang({
  keywords: `abstract annotation as break by catch class companion const constructor continue crossinline data
    do else enum external false final finally for fun get if import in infix init inline interface internal is
    lateinit vararg when while typealias typeof val var override private protected public return sealed super
    suspend object true try null out reified operator Int Long String List Map Boolean Double
    Unit Any Nothing`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"'],
  functionCall: true,
});

/** Swift（字符串插值 \(…) 不特判） */
export const SWIFT_SPEC: LanguageSpec = lang({
  keywords: `associatedtype borrowing class deinit enum extension fileprivate func import init inout internal
    let open operator private precedencegroup protocol public rethrows static struct subscript typealias var
    break case catch continue default defer do else fallthrough for guard if in repeat return switch where
    while as false is nil self Self super throw throws true try Any some any await async`,
  lineComment: ['//'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"'],
  functionCall: true,
});

/** Ruby（=begin/=end 块注按定界对收——行首律靠词位近似；符号 :sym 不特判） */
export const RUBY_SPEC: LanguageSpec = lang({
  keywords: `alias begin break case class def defined? do else elsif end ensure false for if in module next
    nil not or redo rescue retry return self super then true undef unless until when while yield require
    require_relative attr_accessor attr_reader attr_writer puts print p raise new include extend lambda proc
    loop each map select reject reduce collect size length nil? empty?`,
  lineComment: ['#'],
  blockComment: [['=begin', '=end']],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** PHP（// 与 # 双行注释形；HTML 内嵌段不特判——纯 PHP 段近似） */
export const PHP_SPEC: LanguageSpec = lang({
  keywords: `abstract and array as break callable case catch class clone const continue declare default do echo
    else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for
    foreach function global goto if implements include include_once instanceof insteadof interface isset list
    match namespace new or print private protected public readonly require require_once return static switch
    throw trait try unset use var while xor yield true false null int float string bool void iterable object
    mixed never self static parent`,
  lineComment: ['//', '#'],
  blockComment: [['/*', '*/']],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** TOML（键位 `=` 形无 identColonKey 可借——键归 plain；只收注释/串/三字面量） */
export const TOML_SPEC: LanguageSpec = lang({
  keywords: 'true false inf nan',
  lineComment: ['#'],
  stringQuotes: ['"', "'"],
});

/** Lua（-- 行注释 + --[[ ]] 长注；[[ ]] 长串不特判——引号串近似） */
export const LUA_SPEC: LanguageSpec = lang({
  keywords: `and break do else elseif end false for function goto if in local nil not or repeat return then
    true until while print pairs ipairs require tostring tonumber type pcall setmetatable error assert select
    next unpack table string math io os`,
  lineComment: ['--'],
  blockComment: [
    ['--[[', ']]'],
    ['--[==[', ']==]'],
  ],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** R（<- 赋值与 %in% 等算符归 plain；关键字集大小写敏感——TRUE/FALSE 字面量入集） */
export const R_SPEC: LanguageSpec = lang({
  keywords: `if else for while function return in repeat break next TRUE FALSE NA NA_integer_ NA_real_
    NA_character_ NULL Inf NaN library require source setwd getwd print cat summary head tail c list data.frame
    matrix apply lapply sapply vapply tapply subset merge rbind cbind which is.na as.numeric as.character
    install.packages`,
  lineComment: ['#'],
  stringQuotes: ['"', "'"],
  functionCall: true,
});

/** Makefile（指令词入集；特殊目标 .PHONY 族以点起首不入 IDENT_RE——仅收词干位近似；变量 $@ 族归 plain） */
export const MAKE_SPEC: LanguageSpec = lang({
  keywords: `include -include sinclude ifdef ifndef ifeq ifneq else endif define endef export unexport override
    undefine vpath PHONY SUFFIXES DEFAULT PRECIOUS INTERMEDIATE SECONDARY DELETE_ON_ERROR SILENT
    EXPORT_ALL_VARIABLES NOTPARALLEL ONESHELL POSIX`,
  lineComment: ['#'],
  stringQuotes: ['"', "'"],
});

/** Dockerfile（指令词大小写不敏感——ci 档按小写比对，故词表存小写形；# 行注释；JSON 数组形 CMD 不特判） */
export const DOCKER_SPEC: LanguageSpec = lang({
  keywords: `from run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild
    stopsignal healthcheck shell as`,
  ci: true,
  lineComment: ['#'],
  stringQuotes: ['"', "'"],
});
