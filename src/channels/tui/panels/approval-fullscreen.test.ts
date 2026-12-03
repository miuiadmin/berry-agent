/**
 * approval-fullscreen 单元测试（Wave 3b——R41 ③ / R145 ③ 四族全屏查看与滚动/退出锁）。
 */
import { describe, expect, it } from 'vitest';
import { ansiColor, CellGrid } from '../../engine/index.js';
import type { InputEvent } from '../../engine/index.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { ApprovalFullscreenViewer, fullscreenTitleFor } from './approval-fullscreen.js';

function key(k: string, mods?: { ctrl?: boolean; alt?: boolean; shift?: boolean }): InputEvent {
  return {
    kind: 'key',
    key: k,
    ctrl: mods?.ctrl ?? false,
    alt: mods?.alt ?? false,
    shift: mods?.shift ?? false,
    meta: false,
    phase: 'press',
  };
}

function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let c = 0; c < width; c++) out += grid.getCell(row, c)?.grapheme ?? ' ';
  return out.trimEnd();
}

function readAll(grid: CellGrid, rows: number, width: number): string {
  return Array.from({ length: rows }, (_, r) => readRow(grid, r, width)).join('\n');
}

describe('ApprovalFullscreenViewer 四族全屏查看（R41 ③ / R145 ③）', () => {
  const theme = resolveTheme(DARK_PALETTE, 'truecolor');

  it('Exec 族：标题「E X E C」+ 语法高亮命令全文且无 `$ ` 前缀', () => {
    const viewer = new ApprovalFullscreenViewer({
      request: {
        kind: 'exec',
        command: 'echo "hello world"\nnpm test -- --run',
      },
      theme,
      onExit: () => {},
    });
    expect(fullscreenTitleFor({ kind: 'exec' })).toBe('E X E C');
    expect(viewer.presentation()).toBe('full');
    const grid = new CellGrid(60, 8);
    viewer.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(grid, 0, 60)).toContain('E X E C');
    const cmdLine0 = readRow(grid, 1, 60);
    const cmdLine1 = readRow(grid, 2, 60);
    expect(cmdLine0).toBe('echo "hello world"');
    expect(cmdLine0.startsWith('$ ')).toBe(false); // 全屏无 `$ ` 前缀
    expect(cmdLine1).toBe('npm test -- --run');
    // 语法高亮生效（至少有一个非 plain token 带有 fg 样式）
    let hasStyledCell = false;
    for (let c = 0; c < cmdLine0.length; c++) {
      if (grid.getCell(1, c)?.style?.fg !== undefined) hasStyledCell = true;
    }
    expect(hasStyledCell).toBe(true);
  });

  it('ApplyPatch 族：标题「P A T C H」+ DiffSummary 增删着色', () => {
    const viewer = new ApprovalFullscreenViewer({
      request: {
        kind: 'apply-patch',
        destinations: ['src/app.ts'],
        diffText: '*** Update File: src/app.ts\n@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;',
      },
      theme,
      onExit: () => {},
    });
    const grid = new CellGrid(60, 10);
    viewer.render(grid, { row: 0, col: 0, width: 60, height: 10 });
    const text = readAll(grid, 10, 60);
    expect(readRow(grid, 0, 60)).toContain('P A T C H');
    expect(text).toContain('src/app.ts');
    expect(text).toContain('-const a = 1;');
    expect(text).toContain('+const a = 2;');
    // 删除行与新增行各有 diffRemoved / diffAdded 前景色
    const delRow = Array.from({ length: 10 }, (_, r) => r).find((r) => readRow(grid, r, 60).startsWith('-const'));
    const addRow = Array.from({ length: 10 }, (_, r) => r).find((r) => readRow(grid, r, 60).startsWith('+const'));
    expect(delRow).toBeDefined();
    expect(addRow).toBeDefined();
    expect(grid.getCell(delRow!, 0)?.style?.fg).toEqual(theme.diffRemoved);
    expect(grid.getCell(addRow!, 0)?.style?.fg).toEqual(theme.diffAdded);
  });

  it('Permissions 族：标题「P E R M I S S I O N S」+ Environment / Reason / Permission rule cyan 行', () => {
    const viewer = new ApprovalFullscreenViewer({
      request: {
        kind: 'escalation',
        environment: 'local-sandbox',
        reason: '需要写入测试产物',
        permissionRule: '沙箱 read-only → workspace-write（整档）',
      },
      theme,
      onExit: () => {},
    });
    const grid = new CellGrid(70, 10);
    viewer.render(grid, { row: 0, col: 0, width: 70, height: 10 });
    expect(readRow(grid, 0, 70)).toContain('P E R M I S S I O N S');
    const text = readAll(grid, 10, 70);
    expect(text).toContain('Environment: local-sandbox');
    expect(text).toContain('Reason: 需要写入测试产物');
    expect(text).toContain('Permission rule: 沙箱 read-only → workspace-write（整档）');
    const ruleRow = Array.from({ length: 10 }, (_, r) => r).find((r) =>
      readRow(grid, r, 70).startsWith('Permission rule: '),
    );
    expect(ruleRow).toBeDefined();
    // 规则值部分着 cyan 色（ANSI 6）
    expect(grid.getCell(ruleRow!, 'Permission rule: '.length)?.style?.fg).toBe(ansiColor(6));
  });

  it('McpElicitation 族：标题「E L I C I T A T I O N」+ Server 行（bold）+ 消息正文', () => {
    const viewer = new ApprovalFullscreenViewer({
      request: {
        kind: 'mcp-elicitation',
        serverName: 'postgres-mcp',
        message: '需要访问只读表 schema 信息',
      },
      theme,
      onExit: () => {},
    });
    const grid = new CellGrid(60, 8);
    viewer.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(grid, 0, 60)).toContain('E L I C I T A T I O N');
    expect(readRow(grid, 1, 60)).toBe('Server: postgres-mcp');
    expect(grid.getCell(1, 'Server: '.length)?.style?.bold).toBe(true);
    expect(readRow(grid, 2, 60)).toBe('');
    expect(readRow(grid, 3, 60)).toBe('需要访问只读表 schema 信息');
  });

  it('键面：q / esc / ctrl+c 均单次触发 onExit，且支持 ↓ / end / home 滚动长内容', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `echo line-${i + 1}`).join('\n');
    let exits = 0;
    const viewer = new ApprovalFullscreenViewer({
      request: { kind: 'exec', command: lines },
      theme,
      onExit: () => {
        exits += 1;
      },
    });
    const grid = new CellGrid(40, 8); // 视口正文 6 行
    viewer.render(grid, { row: 0, col: 0, width: 40, height: 8 });
    expect(readRow(grid, 1, 40)).toBe('echo line-1');

    viewer.handleEvent(key('down'));
    viewer.render(grid, { row: 0, col: 0, width: 40, height: 8 });
    expect(readRow(grid, 1, 40)).toBe('echo line-2');

    viewer.handleEvent(key('end'));
    viewer.render(grid, { row: 0, col: 0, width: 40, height: 8 });
    expect(readRow(grid, 6, 40)).toBe('echo line-30');

    viewer.handleEvent(key('home'));
    viewer.render(grid, { row: 0, col: 0, width: 40, height: 8 });
    expect(readRow(grid, 1, 40)).toBe('echo line-1');

    viewer.handleEvent({ kind: 'text', text: 'q' });
    viewer.handleEvent(key('escape')); // 幂等闭锁——不二次触发
    expect(exits).toBe(1);

    let escExits = 0;
    const v2 = new ApprovalFullscreenViewer({
      request: { kind: 'exec', command: 'ls' },
      onExit: () => {
        escExits += 1;
      },
    });
    v2.handleEvent(key('escape'));
    expect(escExits).toBe(1);

    let ctrlCExits = 0;
    const v3 = new ApprovalFullscreenViewer({
      request: { kind: 'exec', command: 'ls' },
      onExit: () => {
        ctrlCExits += 1;
      },
    });
    v3.handleEvent(key('c', { ctrl: true }));
    expect(ctrlCExits).toBe(1);
  });
});
