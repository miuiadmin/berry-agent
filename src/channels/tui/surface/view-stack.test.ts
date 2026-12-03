/**
 * 呈现层契约与 ViewStack 单测（tui-screen B3）：
 * - `presentation()` 三态（inline / centered / full 与缺省 inline）及 `topBottomView()` 过滤 full；
 * - `completion()` 返 accepted / cancelled 自动弹栈 + `onClosed` 恰触发一次（与手动 `handle.close()` 互斥幂等）；
 * - R94 `ActivationKeyGuard` 完整平移验证（`armViewTransitionGuard` / `consumeTransitionGuard` / `controlKeysOnly` / `ctrl+c` 豁免 / 自动弹栈武装）；
 * - `OverlayHandle.requestRepaint?.()` 透传与关层后静默 no-op；
 * - `FixedLayout` / `FixedSegment` / `SurfaceOptions` / `TranscriptRowSource` / `TranscriptInteraction` 形状与单次量高契约单测。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, type InputEvent, type Renderable } from '../../engine/index.js';
import {
  ACTIVATION_INITIAL_GUARD_MS,
  ACTIVATION_LEGACY_REPEAT_GUARD_MS,
  ActivationKeyGuard,
  ViewStack,
  createFixedLayout,
  physicalKeyOfEvent,
  type FixedLayout,
  type FixedSegment,
  type SurfaceOptions,
  type SurfaceView,
  type TranscriptInteraction,
  type TranscriptRowSource,
  type ViewCompletion,
  type ViewPresentation,
} from './index.js';

/* ---------------- 测试助手 ---------------- */

/** 键事件便捷构造 */
function key(
  k: string,
  opts: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; phase?: 'press' | 'repeat' | 'release' } = {},
): InputEvent {
  return {
    kind: 'key',
    key: k,
    ctrl: opts.ctrl ?? false,
    alt: opts.alt ?? false,
    shift: opts.shift ?? false,
    meta: opts.meta ?? false,
    phase: opts.phase ?? 'press',
  };
}

/** 构造可控视图夹具：支持指定呈现形、可编程 completion、onClosed 追踪与自定义事件处理 */
function makeView(
  opts: {
    presentation?: ViewPresentation;
    omitPresentation?: boolean;
    initialCompletion?: ViewCompletion;
    omitCompletion?: boolean;
    onEvent?: (event: InputEvent, ctl: { setCompletion: (c: ViewCompletion) => void }) => boolean | void;
    onClosed?: () => void;
    height?: number;
  } = {},
): SurfaceView & {
  readonly events: InputEvent[];
  readonly maxHeights: number[];
  setCompletion: (c: ViewCompletion) => void;
} {
  const events: InputEvent[] = [];
  const maxHeights: number[] = [];
  let completionState: ViewCompletion = opts.initialCompletion ?? 'active';
  const setCompletion = (c: ViewCompletion): void => {
    completionState = c;
  };
  const view: SurfaceView & {
    readonly events: InputEvent[];
    readonly maxHeights: number[];
    setCompletion: (c: ViewCompletion) => void;
  } = {
    events,
    maxHeights,
    setCompletion,
    measure: () => opts.height ?? 1,
    render: () => {},
    handleEvent(event) {
      events.push(event);
      const res = opts.onEvent?.(event, { setCompletion });
      return res ?? true;
    },
    setMaxHeight(maxHeight: number) {
      maxHeights.push(maxHeight);
    },
    ...(opts.omitPresentation ? {} : { presentation: () => opts.presentation ?? 'inline' }),
    ...(opts.omitCompletion ? {} : { completion: () => completionState }),
    ...(opts.onClosed ? { onClosed: opts.onClosed } : {}),
  };
  return view;
}

/* ---------------- presentation 三态与 topBottomView 过滤 ---------------- */

describe('ViewStack presentation 三态与几何分诊', () => {
  it('空栈返回 null / false，缺省无 presentation() 视作 inline', () => {
    const stack = new ViewStack();
    expect(stack.size).toBe(0);
    expect(stack.top).toBeNull();
    expect(stack.topPresentation()).toBeNull();
    expect(stack.topBottomView()).toBeNull();
    expect(stack.hasFullView()).toBe(false);

    const plain = makeView({ omitPresentation: true });
    stack.push(plain);
    expect(stack.top).toBe(plain);
    expect(stack.topPresentation()).toBe('inline');
    expect(stack.topBottomView()).toBe(plain);
    expect(stack.hasFullView()).toBe(false);
  });

  it('inline / centered / full 叠放时 topBottomView 跳过 full 视图，hasFullView 如实反映', () => {
    const stack = new ViewStack();
    const inlineView = makeView({ presentation: 'inline' });
    const centeredView = makeView({ presentation: 'centered' });
    const fullView = makeView({ presentation: 'full' });

    stack.push(inlineView);
    expect(stack.topPresentation()).toBe('inline');
    expect(stack.topBottomView()).toBe(inlineView);
    expect(stack.hasFullView()).toBe(false);

    stack.push(centeredView);
    expect(stack.topPresentation()).toBe('centered');
    expect(stack.topBottomView()).toBe(centeredView);
    expect(stack.hasFullView()).toBe(false);

    // owned 下 full 视图入栈仅供路由与门控，BottomArea 几何通过 topBottomView 忽略它
    const fullHandle = stack.push(fullView);
    expect(stack.topPresentation()).toBe('full');
    expect(stack.topBottomView()).toBe(centeredView);
    expect(stack.hasFullView()).toBe(true);

    // 事件仍独占流向栈顶 full 视图
    const ev = key('down');
    expect(stack.routeEvent(ev)).toBe(true);
    expect(fullView.events).toEqual([ev]);
    expect(centeredView.events).toEqual([]);

    // 关掉 full 视图后，状态恢复至 centered
    fullHandle.close();
    expect(stack.topPresentation()).toBe('centered');
    expect(stack.topBottomView()).toBe(centeredView);
    expect(stack.hasFullView()).toBe(false);
  });

  it('仅含 full 视图时 topBottomView 返回 null，hasFullView 返回 true', () => {
    const stack = new ViewStack();
    const fullOnly = makeView({ presentation: 'full' });
    stack.push(fullOnly);
    expect(stack.topPresentation()).toBe('full');
    expect(stack.topBottomView()).toBeNull();
    expect(stack.hasFullView()).toBe(true);
  });
});

/* ---------------- completion 自动弹栈与 onClosed 互斥幂等 ---------------- */

describe('ViewStack completion() 自动弹栈与 onClosed 单源幂等', () => {
  it('completion 返 accepted 自动弹栈，onClosed 恰触发一次且后续 handle.close() 幂等', () => {
    const stack = new ViewStack();
    const onChange = vi.fn();
    const onClosed = vi.fn();
    stack.onChange = onChange;

    const view = makeView({
      onClosed,
      onEvent(event, { setCompletion }) {
        if (event.kind === 'key' && event.key === 'enter') {
          setCompletion('accepted');
        }
      },
    });
    const handle = stack.push(view);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(0);

    // 仍处于 active 时不弹栈
    expect(stack.routeEvent(key('down'))).toBe(true);
    expect(stack.size).toBe(1);
    expect(handle.closed).toBe(false);
    expect(onClosed).toHaveBeenCalledTimes(0);

    // enter 使 completion 变为 accepted → 自动弹栈 + 调 onClosed 一次
    expect(stack.routeEvent(key('enter'))).toBe(true);
    expect(stack.size).toBe(0);
    expect(handle.closed).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onClosed).toHaveBeenCalledTimes(1);

    // 外部再次手动 close 必须完全幂等（不再触发 onClosed / onChange）
    handle.close();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it('completion 返 cancelled 同样自动弹栈并触发一次 onClosed', () => {
    const stack = new ViewStack();
    const onClosed = vi.fn();
    const view = makeView({
      onClosed,
      onEvent(event, { setCompletion }) {
        if (event.kind === 'key' && event.key === 'escape') {
          setCompletion('cancelled');
        }
      },
    });
    const handle = stack.push(view);
    expect(stack.routeEvent(key('escape'))).toBe(true);
    expect(stack.size).toBe(0);
    expect(handle.closed).toBe(true);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it('视图在 handleEvent 内手动 handle.close() 且同时置 completion，onClosed 仍恰触发一次', () => {
    const stack = new ViewStack();
    const onClosed = vi.fn();
    let handle!: ReturnType<ViewStack['push']>;
    const view = makeView({
      onClosed,
      onEvent(event, { setCompletion }) {
        if (event.kind === 'key' && event.key === 'enter') {
          setCompletion('accepted');
          handle.close();
        }
      },
    });
    handle = stack.push(view);
    stack.routeEvent(key('enter'));
    expect(stack.size).toBe(0);
    expect(handle.closed).toBe(true);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it('手动 close 非栈顶视图时触发一次 onClosed，重复 close 幂等', () => {
    const stack = new ViewStack();
    const closedBottom = vi.fn();
    const closedTop = vi.fn();
    const bottom = makeView({ onClosed: closedBottom });
    const top = makeView({ onClosed: closedTop });
    const hBottom = stack.push(bottom);
    stack.push(top);

    hBottom.close();
    hBottom.close();
    expect(stack.size).toBe(1);
    expect(stack.top).toBe(top);
    expect(closedBottom).toHaveBeenCalledTimes(1);
    expect(closedTop).toHaveBeenCalledTimes(0);
  });

  it('handleEvent 压入子视图且父视图自身置 accepted 时按身份移除父视图、保留子视图', () => {
    const stack = new ViewStack();
    const parentClosed = vi.fn();
    const child = makeView({ presentation: 'centered' });
    const parent = makeView({
      onClosed: parentClosed,
      onEvent(_ev, { setCompletion }) {
        stack.push(child);
        setCompletion('accepted');
      },
    });
    const parentHandle = stack.push(parent);
    stack.routeEvent(key('enter'));
    expect(parentHandle.closed).toBe(true);
    expect(parentClosed).toHaveBeenCalledTimes(1);
    expect(stack.size).toBe(1);
    expect(stack.top).toBe(child);
  });
});

/* ---------------- settleTop：结算钩之后的同步补弹 ---------------- */

describe('ViewStack settleTop——栈顶已结算即同步出栈（onInterruptKey 结算钩不经 routeEvent 的补弹；幂等 / 未完成零动作）', () => {
  it('栈顶 completion 已离 active → 弹栈、onChange 与 onClosed 恰一次、返回 true；再调零动作返回 false', () => {
    const stack = new ViewStack();
    const onChange = vi.fn();
    const onClosed = vi.fn();
    stack.onChange = onChange;
    const view = makeView({ onClosed });
    const handle = stack.push(view);
    expect(onChange).toHaveBeenCalledTimes(1); // 仅入栈通知
    // 未结算：零动作
    expect(stack.settleTop()).toBe(false);
    expect(stack.size).toBe(1);
    expect(handle.closed).toBe(false);
    // 结算钩只置完成态（不经 routeEvent）→ 补弹：单源 closeEntry（onChange / onClosed 恰一次）
    view.setCompletion('cancelled');
    expect(stack.top).toBe(view); // 补弹前仍滞留栈顶（修前：后续按键全被已完成视图吃掉）
    expect(stack.settleTop()).toBe(true);
    expect(stack.size).toBe(0);
    expect(handle.closed).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(stack.viewTransitionKeyGuard).toBeNull(); // 补弹不误武装 R94 守卫（N2-R2）
    expect(stack.settleTop()).toBe(false); // 幂等：栈空零动作
  });

  it('accepted 与 cancelled 两态都补弹；未声明 completion() 的视图零动作；空栈返回 false', () => {
    for (const completion of ['accepted', 'cancelled'] as const) {
      const stack = new ViewStack();
      const view = makeView();
      stack.push(view);
      view.setCompletion(completion);
      expect(stack.settleTop(), completion).toBe(true);
      expect(stack.size).toBe(0);
    }
    const bare = new ViewStack();
    bare.push(makeView({ omitCompletion: true }));
    expect(bare.settleTop()).toBe(false);
    expect(bare.size).toBe(1);
    expect(new ViewStack().settleTop()).toBe(false);
  });

  it('只弹栈顶：栈顶已结算时其下的前序视图不受影响并成为新栈顶', () => {
    const stack = new ViewStack();
    const parent = makeView();
    stack.push(parent);
    const child = makeView({ presentation: 'centered' });
    stack.push(child);
    child.setCompletion('accepted');
    expect(stack.settleTop()).toBe(true);
    expect(stack.size).toBe(1);
    expect(stack.top).toBe(parent);
  });
});

/* ---------------- R94 ActivationKeyGuard 完整平移验证 ---------------- */

describe('ViewStack R94 ActivationKeyGuard 完整平移', () => {
  it('自动弹栈自动武装守卫：1s 窗内同物理键吞并续窗，超窗放行，他键即解，release 清并吞', () => {
    let now = 5000;
    const stack = new ViewStack({ now: () => now });
    const bottom = makeView();
    const top = makeView({
      onEvent(ev, { setCompletion }) {
        if (ev.kind === 'key' && ev.key === 'enter') setCompletion('accepted');
      },
    });
    stack.push(bottom);
    stack.push(top);

    // enter 自动弹出 top 并武装 'enter' 守卫
    expect(stack.routeEvent(key('enter'))).toBe(true);
    expect(stack.size).toBe(1);
    expect(stack.viewTransitionKeyGuard).toEqual({ key: 'enter', activatedAt: 5000, active: true });

    // 窗内连发 enter 被吞且续窗 1s（bottom 收不到）
    now += ACTIVATION_INITIAL_GUARD_MS - 100;
    expect(stack.routeEvent(key('enter'))).toBe(true);
    expect(bottom.events).toEqual([]);

    // 续窗期内再次按住 enter 仍被吞
    now += ACTIVATION_LEGACY_REPEAT_GUARD_MS - 50;
    expect(stack.routeEvent(key('enter', { phase: 'repeat' }))).toBe(true);
    expect(bottom.events).toEqual([]);

    // 同键 release 清守卫并被吞
    now += 10;
    expect(stack.routeEvent(key('enter', { phase: 'release' }))).toBe(true);
    expect(stack.viewTransitionKeyGuard?.active).toBe(false);
    expect(bottom.events).toEqual([]);

    // 守卫解后 enter 正常达 bottom
    const passEv = key('enter');
    expect(stack.routeEvent(passEv)).toBe(true);
    expect(bottom.events).toEqual([passEv]);
  });

  it('显式 armViewTransitionGuard：超窗放行、他键即解、ctrl+c 永不受守卫影响', () => {
    let now = 1000;
    const stack = new ViewStack({ now: () => now });
    const view = makeView();
    stack.push(view);

    // 武装 escape → 超窗后放行
    stack.armViewTransitionGuard('escape');
    now += ACTIVATION_INITIAL_GUARD_MS + 1;
    const afterExpire = key('escape');
    expect(stack.routeEvent(afterExpire)).toBe(true);
    expect(view.events).toEqual([afterExpire]);

    // 武装 enter → 他键立即解守卫并直达视图
    stack.armViewTransitionGuard('enter');
    const other = key('down');
    expect(stack.routeEvent(other)).toBe(true);
    expect(view.events).toEqual([afterExpire, other]);
    expect(stack.viewTransitionKeyGuard?.active).toBe(false);

    // 武装 c（或任意键）→ ctrl+c 永不被吞且解守卫
    stack.armViewTransitionGuard('c');
    const ctrlC = key('c', { ctrl: true });
    expect(stack.routeEvent(ctrlC)).toBe(true);
    expect(view.events).toEqual([afterExpire, other, ctrlC]);
    expect(stack.viewTransitionKeyGuard?.active).toBe(false);
  });

  it('ctrl+c 触发自动弹栈时不武装守卫（安全生命线）', () => {
    let now = 2000;
    const stack = new ViewStack({ now: () => now });
    const view = makeView({
      onEvent(ev, { setCompletion }) {
        if (ev.kind === 'key' && ev.ctrl && ev.key === 'c') setCompletion('cancelled');
      },
    });
    stack.push(view);
    stack.routeEvent(key('c', { ctrl: true }));
    expect(stack.size).toBe(0);
    expect(stack.viewTransitionKeyGuard).toBeNull();
  });

  it('consumeTransitionGuard 支持 controlKeysOnly：仅护 enter/escape、不吞合法可打印首字且豁免 ctrl+c', () => {
    let now = 3000;
    const stack = new ViewStack({ now: () => now });

    // 'y' 武装后在 controlKeysOnly 下收到 text('y')：放行并清守卫
    stack.armViewTransitionGuard('y');
    now += 50;
    expect(stack.consumeTransitionGuard({ kind: 'text', text: 'y' }, { controlKeysOnly: true })).toBe(false);
    expect(stack.viewTransitionKeyGuard).toBeNull();

    // 'enter' 武装后在 controlKeysOnly 下 1s 内连发 enter 被吞
    stack.armViewTransitionGuard('enter');
    now += 50;
    expect(stack.consumeTransitionGuard(key('enter'), { controlKeysOnly: true })).toBe(true);

    // 'escape' 武装后 ctrl+c 永不被吞并解守卫
    stack.armViewTransitionGuard('escape');
    expect(stack.consumeTransitionGuard(key('c', { ctrl: true }), { controlKeysOnly: true })).toBe(false);
    expect(stack.viewTransitionKeyGuard?.active).toBe(false);
  });

  it('physicalKeyOfEvent 与独立 ActivationKeyGuard 行为保持一致', () => {
    expect(physicalKeyOfEvent(key(' '))).toBe('space');
    expect(physicalKeyOfEvent(key('Enter'))).toBe('enter');
    expect(physicalKeyOfEvent(key('a', { phase: 'release' }))).toBeNull();
    expect(physicalKeyOfEvent(key('c', { ctrl: true }))).toBeNull();
    expect(physicalKeyOfEvent({ kind: 'text', text: ' ' })).toBe('space');
    expect(physicalKeyOfEvent({ kind: 'text', text: 'ab' })).toBeNull();

    const guard = new ActivationKeyGuard();
    guard.arm(' ', 100);
    expect(guard.consume({ kind: 'text', text: ' ' }, 500)).toBe(true);
    expect(guard.consume({ kind: 'text', text: 'x' }, 600)).toBe(false);
  });
});

/* ---------------- OverlayHandle.requestRepaint 透传 ---------------- */

describe('OverlayHandle.requestRepaint 透传', () => {
  it('透传构造注入的 onRequestRepaint，关层或自动弹栈后变为静默 no-op', () => {
    const onRequestRepaint = vi.fn();
    const stack = new ViewStack({ onRequestRepaint });
    const view = makeView({
      onEvent(ev, { setCompletion }) {
        if (ev.kind === 'key' && ev.key === 'enter') setCompletion('accepted');
      },
    });
    const handle = stack.push(view);

    handle.requestRepaint?.();
    expect(onRequestRepaint).toHaveBeenCalledTimes(1);

    // 自动弹栈后再次 requestRepaint 必须静默 no-op
    stack.routeEvent(key('enter'));
    expect(handle.closed).toBe(true);
    handle.requestRepaint?.();
    expect(onRequestRepaint).toHaveBeenCalledTimes(1);
  });

  it('单次 push 级 onRequestRepaint 覆盖栈默认回调；未注入任何回调时不抛异常', () => {
    const defaultRepaint = vi.fn();
    const customRepaint = vi.fn();
    const stack = new ViewStack({ onRequestRepaint: defaultRepaint });

    const hDefault = stack.push(makeView());
    const hCustom = stack.push(makeView(), { onRequestRepaint: customRepaint });

    hDefault.requestRepaint?.();
    hCustom.requestRepaint?.();
    expect(defaultRepaint).toHaveBeenCalledTimes(1);
    expect(customRepaint).toHaveBeenCalledTimes(1);

    hCustom.close();
    hCustom.requestRepaint?.();
    expect(customRepaint).toHaveBeenCalledTimes(1);

    // 零回调构造时不抛异常
    const bare = new ViewStack();
    const hBare = bare.push(makeView());
    expect(() => hBare.requestRepaint?.()).not.toThrow();
  });

  it('closeAll（R91 ②）：自栈顶至栈底逐项强收多层自关层与无 completion / full 视图，结束后 size === 0 且 onClosed 恰一次', () => {
    const stack = new ViewStack();
    const events: string[] = [];

    // 底层 A：自关层视图（onInterruptKey 内同步 handle.close()）
    const viewA: SurfaceView = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
      onInterruptKey: () => {
        events.push('A:interrupt');
        handleA.close();
        return 'handled';
      },
      onClosed: () => events.push('A:closed'),
    };
    const handleA = stack.push(viewA);

    // 中层 B：自关层视图（onInterruptKey 内同步 handle.close()）
    const viewB: SurfaceView = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
      onInterruptKey: () => {
        events.push('B:interrupt');
        handleB.close();
        return 'handled';
      },
      onClosed: () => events.push('B:closed'),
    };
    const handleB = stack.push(viewB);

    // 顶层 C：模拟 owned full 包装器（不声明 completion() 且不自关层）
    const viewFull: SurfaceView = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
      presentation: () => 'full',
      onClosed: () => events.push('Full:closed'),
    };
    stack.push(viewFull);

    expect(stack.size).toBe(3);
    stack.closeAll();
    expect(stack.size).toBe(0);
    expect(events).toEqual(['Full:closed', 'B:interrupt', 'B:closed', 'A:interrupt', 'A:closed']);
    // 幂等：空栈再调零动作
    stack.closeAll();
    expect(events).toEqual(['Full:closed', 'B:interrupt', 'B:closed', 'A:interrupt', 'A:closed']);
  });
});

/* ---------------- FixedLayout / SurfaceOptions / Transcript 契约单测 ---------------- */

describe('FixedLayout 与屏幕模型契约形状', () => {
  it('createFixedLayout 汇总 total、防御性拷贝段列表、钳制负高并按末次为准派生 cursorHost', () => {
    const measureSpy = vi.fn(() => 99);
    const dummyRenderable: Renderable = {
      measure: measureSpy,
      render(buffer, region) {
        buffer.writeText(region.row, region.col, 'ok');
      },
    };
    const input: FixedSegment[] = [
      { id: 'banner', height: 1, render: (b, r) => dummyRenderable.render(b, r) },
      { id: 'editor', height: 3, render: (b, r) => dummyRenderable.render(b, r), cursorOwner: true },
      { id: 'popup', height: -2, render: (b, r) => dummyRenderable.render(b, r) },
      { id: 'status', height: 2, render: (b, r) => dummyRenderable.render(b, r) },
    ];
    const layout: FixedLayout = createFixedLayout(80, input);

    expect(layout.columns).toBe(80);
    expect(layout.total).toBe(6); // 1 + 3 + 0 + 2
    expect(layout.cursorHost).toBe('editor');
    expect(layout.segments[2]?.height).toBe(0);
    // 编排外消费方落位不触发 measure（§2.5-1 单次量高契约）
    expect(measureSpy).not.toHaveBeenCalled();

    // 外部修改原数组不影响不可变布局
    input.push({ id: 'jobs', height: 2, render: (b, r) => dummyRenderable.render(b, r) });
    expect(layout.segments).toHaveLength(4);
    expect(layout.total).toBe(6);

    // 按段高度落位渲染，全程零次调用 measure
    const grid = new CellGrid(layout.columns, layout.total);
    let row = 0;
    for (const seg of layout.segments) {
      if (seg.height > 0) {
        seg.render(grid, { row, col: 0, width: layout.columns, height: seg.height });
        row += seg.height;
      }
    }
    expect(row).toBe(layout.total);
    expect(measureSpy).not.toHaveBeenCalled();
  });

  it('createFixedLayout 无光标宿主时省略 cursorHost，多宿主时按末次为准', () => {
    const noop = (): void => {};
    const none = createFixedLayout(40, [{ id: 'status', height: 1, render: noop }]);
    expect('cursorHost' in none).toBe(false);
    expect(none.cursorHost).toBeUndefined();

    const multi = createFixedLayout(40, [
      { id: 'editor', height: 2, render: noop, cursorOwner: true },
      { id: 'overlay', height: 4, render: noop, cursorOwner: true },
    ]);
    expect(multi.cursorHost).toBe('overlay');
  });

  it('SurfaceOptions / TranscriptRowSource / TranscriptInteraction 形状符合两模式口径', () => {
    const rows = 30;
    const inlineOpts: SurfaceOptions = {
      ownsScreen: false,
      popupPlacement: 'above-composer',
      mouseReachable: false,
      maxHeight: null,
      separateStatusLine: false,
    };
    const ownedOpts: SurfaceOptions = {
      ownsScreen: true,
      popupPlacement: 'overlay',
      mouseReachable: false,
      maxHeight: Math.min(rows, Math.max(8, Math.floor((rows * 2) / 3))),
      separateStatusLine: false,
      composerGap: true,
      overlayTop: 0,
    };
    expect(inlineOpts.maxHeight).toBeNull();
    expect(ownedOpts.maxHeight).toBe(20);
    expect(inlineOpts.separateStatusLine).toBe(false);
    expect(ownedOpts.separateStatusLine).toBe(false);

    const source: TranscriptRowSource = {
      blocks: [],
      offset: 0,
      themeRevision: 1,
      presentation: 'compact',
    };
    const interaction: TranscriptInteraction = {
      kind: 'scrolled',
      footerText: 'Esc / Enter 返回最新',
    };
    expect(source.offset).toBe(0);
    expect(interaction.kind).toBe('scrolled');
  });
});
