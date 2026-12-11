import { configDefaults, defineConfig } from 'vitest/config';

/**
 * 时延敏感轨点名件（2026-12-11 三轨批——真 PTY / tmux / 壁钟预算锁族）：
 * node 轨 glob 并行下壁钟断言被竞争拖红轮转抖动（本机全量连跑轮红、孤立恒绿）——
 * 点名入 timing 轨串行隔离（fileParallelism: false）。清单即名册：增件须同笔扩此处与
 * node 轨 exclude（test-roster 闭集律对两面同执法）。
 */
const TIMING_TRACK_FILES = [
  'src/channels/engine/engine-restore.pty.test.ts',
  'src/channels/engine/multiplexer.pty.test.ts',
  'src/host/tui-entry.pty.test.ts',
  'src/host/tui-tmux.e2e.test.ts',
  'src/host/obs-two-state-perf.test.ts',
  'src/channels/tui/surface/transcript-view.test.ts',
] as const;

/**
 * 测试配置（07 篇 §2.3 / §7.5）——批 18a-2 起 projects 双轨，2026-12-11 三轨批
 * 增 timing 轨（现行三轨：node / timing / webui-client）：
 * - **node 轨**（既有全量）：测试文件与被测模块同目录（src/<模块>/*.test.ts），
 *   只覆盖本模块与跨 contracts 的公开面；分层纪律：单元纯逻辑 → 组合根
 *   全栈（mock 只停模型层）。setupFiles 钉扎数据目录（tools/vitest-setup.mjs）：
 *   测试进程永不写真 ~/.berry-agent——纪律从第一天在场（承 berry 基建大扫
 *   #16 教训）。
 * - **webui-client 轨**（批 18a-2 起）：SPA 组件测试（jsdom +
 *   @testing-library/react）；include 收 *.test.tsx（扩展名即选轨——node 轨
 *   *.test.ts 模式天然不撞）；纯折叠器测试同轨共置（纯逻辑零 DOM 触）。
 */
export default defineConfig({
  test: {
    // 覆盖率配置（2026-09-15 四问评估基建短板件——W1 落地）：
    // - provider v8（@vitest/coverage-v8 已入 devDependencies——CLI 走
    //   `npx vitest run --coverage` 即启用；不跑 coverage 的常规门禁零开销零改动）；
    // - reporter 双出口：text（job 日志内联表格）+ json-summary
    //   （coverage/coverage-summary.json——CI artifact 上传消费位，不接第三方服务）；
    // - 不设 include/exclude/thresholds：覆盖面 = 测试实际加载面（include 面
    //   保持既有项目定义不动），阈值门禁未拍板不入（先收集后立线）。
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
    },
    projects: [
      {
        // v5 起内联 project 缺省继承根 test 块（extends 缺省翻 true——v4 时代
        // 不继承）；显式 extends: false 锁 v4 形轨隔离：根级未来加钩子
        // （setupFiles/globalSetup 等）不静默波及本轨——各轨各自显式自持
        // （批 18a-2 双轨分立设计意图书面化，sweep22 vitest5-inline-inherit）。
        extends: false,
        test: {
          name: 'node',
          // 工具件测试（check-api 十查红绿证等——spawn 全闸 + 纯函数单元锁；
          // release.mjs 注入谱——07 §8.3 演习完成判据）点名收进 node 轨：
          // include 显式列举，不开 tools/**/*.test.mjs 通配（否定条目/
          // 宽通配杀 coverage 面——承 berry 基建大扫教训，逐件点名扩）。
          // SDK 包测试（packages/berry-agent-sdk——批 13f-3 起）同轨收编：包内
          // 测试经相对导入吃主仓 src 契约，单轨即闭环。
          // 件区测试（plugins/<id>/——2026-10-17 ④试点件迁移落码批随迁
          // core:obs/core:goal 测试入轨；缺本行即迁移测试静默不跑整类假绿）
          // 时延敏感件让位 timing 轨（三轨批——configDefaults 缺省排除面保全 +
          // 点名排除；点名排除与 timing 轨点名 include 互为显式意志，名册律不视为缺席）
          exclude: [...configDefaults.exclude, ...TIMING_TRACK_FILES],
          include: [
            'src/**/*.test.ts',
            'packages/berry-agent-sdk/src/**/*.test.ts',
            'plugins/**/*.test.ts',
            // build 链恒清回归锁（2026-10-18 批次 4 裁决一）：机械腿抽
            // package.json build 串断言清前缀在场 + 行为腿 spawn 夹具证清
            // 命令真能删旧布局孤儿——root/SDK 双包三脚本面。
            'tools/build-clean.test.mjs',
            // telegram-channel 范式件生命周期锁（examples 域首个 vitest 收录件）：
            // 该件断言面落在真宿主契约上（真 createPluginContext 门检 + 真
            // TriggerRegistry 三闸——装配 rig import src，拷走即失真），故逐件
            // 点名入轨；不开 examples/** 通配——notify 件维持 node 直跑自持形
            // （顶层断言形进 runner 会「No test suite found」红），通配会误收。
            'examples/telegram-channel/test/**/*.test.ts',
            'tools/check-api.test.mjs',
            'tools/check-hook-coverage.test.mjs',
            'tools/check-mock-targets.test.mjs',
            'tools/check-public-docs.test.mjs',
            'tools/check-topology.test.mjs',
            'tools/check-vocab.test.mjs',
            'tools/install-scripts.test.mjs',
            // CLI 入口守卫单源件行为腿 + 静态锁（2026-12-03 工具脚本入口守卫单源化批）
            'tools/invoked-directly.test.mjs',
            // 测试件入轨闭集锁（07 §7.5 2026-12-03 测试件入轨闭集律——名册闭集 / 自持形直跑 /
            // tools·examples 原生语法；本件对名册自身执法：tools/ 与 examples/ 的测试件逐件点名即由此律要求）
            'tools/test-roster.test.mjs',
            // GitHub Actions 工作流 YAML 语法与结构门禁（07 §7.5 2026-12-04 ACP 彻底收官批）
            'tools/workflows-lint.test.mjs',
            'tools/release.test.mjs',
            'tools/soak-verdict.test.mjs',
          ],
          environment: 'node',
          setupFiles: ['tools/vitest-setup.mjs'],
          // v5 起 clearMocks 缺省翻 true（v4 为 false——套件在 v5 缺省下全绿
          // 实证）；显式钉扎同值：把「依赖缺省」升为拍板面，未来 major 再翻
          // 缺省时本轨语义不动（sweep22 vitest5-clearmocks-default）。
          clearMocks: true,
          // per-test 兜底时限（承 berry 壁钟教训：重载全栈用例并行下 5s 可超）；
          // 内层等待各自的窄帽先红，外层兜底不是常态路径。
          testTimeout: 15_000,
        },
      },
      {
        // 时延敏感轨（2026-12-11 三轨批——07 §7.5 批注）：真 PTY / tmux / 壁钟预算
        // 锁件点名串行（fileParallelism: false）——node 轨全量并行下的竞争拖红收口；
        // 同 node 轨自持形（extends: false——根级钩子不静默波及），setupFiles / 超时同律。
        extends: false,
        test: {
          name: 'timing',
          include: [...TIMING_TRACK_FILES],
          environment: 'node',
          setupFiles: ['tools/vitest-setup.mjs'],
          fileParallelism: false,
          testTimeout: 15_000,
          clearMocks: true,
        },
      },
      {
        // 同 node 轨：extends: false 锁 v4 形轨隔离（v5 缺省继承翻转的显式
        // 拒绝——根 coverage 配置经 CLI --coverage 根级面生效，不依赖 project
        // 继承链）；clearMocks: true 同律钉扎。
        extends: false,
        test: {
          name: 'webui-client',
          // webui-client 轨（④批量迁移 D 腿随 webui 件迁 plugins/）：
          include: ['plugins/webui/client/**/*.test.tsx'],
          environment: 'jsdom',
          // 数据目录钉扎与 node 轨同源（tools/vitest-setup.mjs——纯 env/fs 侧，
          // jsdom 环境下 node:* 内建与 vitest 导入照常可用）：本轨此前无钉靠
          // 「测试不触数据目录」侥幸——任何组件链未来间接落盘（fetch/session
          // 态）即写真 ~/.berry-agent，纪律从结构上补齐（承 berry 基建大扫 #16）。
          setupFiles: ['tools/vitest-setup.mjs'],
          testTimeout: 15_000,
          clearMocks: true,
        },
      },
    ],
  },
});
