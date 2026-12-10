import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { extractUserPrompt, forwardAgyEvent } from '../hooks/forward.mjs'

const KEY = 'kioku_test_key'

let server
let base
let events = []
let headersList = []
let nextStatus = 200
beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    if (nextStatus !== 200) {
      const status = nextStatus
      nextStatus = 200
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'temporary' }))
      return
    }
    events.push(body)
    headersList.push(req.headers)
    res.writeHead(200, { 'content-type': 'application/json' })
    const text =
      body.event === 'session.start'
        ? 'AGY_BOOT'
        : body.event === 'prompt.submit'
          ? 'AGY_RECALL'
          : ''
    res.end(
      JSON.stringify({
        hostOutput: {
          mode: 'stdout_json',
          value: { injectSteps: [{ systemMessage: { systemMessage: text } }] },
        },
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
beforeEach(() => {
  events = []
  headersList = []
  nextStatus = 200
  dir = mkdtempSync(join(tmpdir(), 'kioku-agy-hook-'))
  env = { KIOKU_CONFIG_DIR: dir, PLUGIN_DATA: dir }
  writeFileSync(join(dir, 'agy.json'), JSON.stringify({ serverUrl: base, apiKey: KEY }))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('Antigravity Kioku 钩子', () => {
  it('转发 SessionStart 与 PreInvocation，同一轮内多次 PreInvocation 只召回一次，Stop 后保留去重状态并防跨轮泄漏旧回复', async () => {
    const transcript = join(dir, 'transcript.jsonl')
    writeFileSync(
      transcript,
      [JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查网关端口' })].join('\n') +
        '\n',
    )

    const boot = await forwardAgyEvent(
      'session.start',
      JSON.stringify({ conversationId: 'conv-1', workspacePaths: [dir] }),
      env,
    )
    expect(boot).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_BOOT' } }] })

    const recall1 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-1',
        lastUserInput: '查网关端口',
        transcriptPath: transcript,
      }),
      env,
    )
    expect(recall1).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    // 同一轮后续工具调用再次触发 PreInvocation：不再重复打 lifecycle 接口
    const recall2 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-1',
        lastUserInput: '查网关端口',
        transcriptPath: transcript,
      }),
      env,
    )
    expect(recall2).toEqual({})

    // 第 1 轮结束上报
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查网关端口' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '在 18920 端口。' }),
      ].join('\n') + '\n',
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-1',
        lastUserInput: '查网关端口',
        transcriptPath: transcript,
      }),
      env,
    )

    // 第 2 轮无 transcriptPath 时即使输入相同「继续」也不误命中上一轮去重；若无新回复不上报上一轮旧回复
    await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({ conversationId: 'conv-1', lastUserInput: '继续' }),
      env,
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({ conversationId: 'conv-1', lastUserInput: '继续', continuationActive: true }),
      env,
    )

    // 第 2 轮进入 transcript 但尚未产生 PLANNER_RESPONSE 时，绝不复用第 1 轮的回复
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查网关端口' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '在 18920 端口。' }),
        JSON.stringify({ step_index: 3, type: 'USER_INPUT', content: '继续' }),
      ].join('\n') + '\n',
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-1',
        lastUserInput: '继续',
        transcriptPath: transcript,
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual([
      'session.start',
      'prompt.submit',
      'turn.end',
      'prompt.submit',
    ])
    expect(events[0]).toMatchObject({
      event: 'session.start',
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
    })
    expect(events[1]).toMatchObject({
      event: 'prompt.submit',
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
    })
    expect(events[2]).toMatchObject({
      sessionId: 'conv-1',
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
      user: '查网关端口',
      reply: '在 18920 端口。',
    })
  })

  it('唤醒循环重复触发 Stop 时按 (userStep, replyStep, user, reply) 去重，且期间 PreInvocation 不重复召回', async () => {
    const transcript = join(dir, 'transcript-swarm.jsonl')
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查状态' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '已派发，等待结果。' }),
      ].join('\n') + '\n',
    )

    const recall1 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        workspacePaths: [dir],
      }),
      env,
    )
    expect(recall1).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        terminationReason: 'TERMINAL_STEP_TYPE',
      }),
      env,
    )

    const statePath = join(dir, 'turns', 'turn.conv-swarm.json')
    expect(existsSync(statePath)).toBe(true)
    const saved = JSON.parse(readFileSync(statePath, 'utf8'))
    expect(saved.recalledSig).toEqual(expect.any(String))
    expect(saved.reportedSig).toEqual(expect.any(String))

    // 后台唤醒再次触发 PreInvocation 与 Stop（同一轮无新回复）：均不重复发送
    const recallWake1 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        workspacePaths: [dir],
      }),
      env,
    )
    expect(recallWake1).toEqual({})

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        terminationReason: 'TERMINAL_STEP_TYPE',
      }),
      env,
    )

    // 唤醒轮只追加空白 PLANNER_RESPONSE（纯工具调用步）后再次 Stop：同样跳过
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查状态' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '已派发，等待结果。' }),
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', content: '   ' }),
      ].join('\n') + '\n',
    )
    const recallWake2 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        workspacePaths: [dir],
      }),
      env,
    )
    expect(recallWake2).toEqual({})

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-swarm',
        lastUserInput: '查状态',
        transcriptPath: transcript,
        terminationReason: 'NO_TOOL_CALL',
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual(['prompt.submit', 'turn.end'])
    expect(events[1]).toMatchObject({
      sessionId: 'conv-swarm',
      user: '查状态',
      reply: '已派发，等待结果。',
    })
  })

  it('同一 userStep 产生新的 PLANNER_RESPONSE（replyStep 或 reply 变化）时正常再次上报', async () => {
    const transcript = join(dir, 'transcript-multi-reply.jsonl')
    const writeLines = (lines) =>
      writeFileSync(transcript, lines.map((line) => JSON.stringify(line)).join('\n') + '\n')

    writeLines([
      { step_index: 1, type: 'USER_INPUT', content: '总结改动' },
      { step_index: 2, type: 'PLANNER_RESPONSE', content: '阶段汇总。' },
    ])
    await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )

    // 同一 userStep 下产生新的 replyStep 与回复文本：PreInvocation 不重召，Stop 正常上报
    writeLines([
      { step_index: 1, type: 'USER_INPUT', content: '总结改动' },
      { step_index: 2, type: 'PLANNER_RESPONSE', content: '阶段汇总。' },
      { step_index: 5, type: 'PLANNER_RESPONSE', content: '最终结论。' },
    ])
    const wakeRecall = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )
    expect(wakeRecall).toEqual({})

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )
    // 紧接着重复 Stop：跳过
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )

    // 文本相同但 replyStep 推进：视为新回复并上报
    writeLines([
      { step_index: 1, type: 'USER_INPUT', content: '总结改动' },
      { step_index: 2, type: 'PLANNER_RESPONSE', content: '阶段汇总。' },
      { step_index: 5, type: 'PLANNER_RESPONSE', content: '最终结论。' },
      { step_index: 8, type: 'PLANNER_RESPONSE', content: '最终结论。' },
    ])
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )

    // 无 step_index 但回复文本变化：视为新回复并上报，再重复则跳过
    writeLines([
      { step_index: 1, type: 'USER_INPUT', content: '总结改动' },
      { type: 'PLANNER_RESPONSE', content: '补充说明。' },
    ])
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-multi',
        lastUserInput: '总结改动',
        transcriptPath: transcript,
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual([
      'prompt.submit',
      'turn.end',
      'turn.end',
      'turn.end',
      'turn.end',
    ])
    expect(events.slice(1).map((e) => e.reply)).toEqual([
      '阶段汇总。',
      '最终结论。',
      '最终结论。',
      '补充说明。',
    ])
  })

  it('terminationReason 为 ERROR、USER_CANCELED 或 TERMINAL_CUSTOM_HOOK 时跳过上报', async () => {
    const transcript = join(dir, 'transcript-reason.jsonl')
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '执行检查' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '部分输出' }),
      ].join('\n') + '\n',
    )

    for (const reason of ['ERROR', 'USER_CANCELED', 'TERMINAL_CUSTOM_HOOK']) {
      const out = await forwardAgyEvent(
        'turn.end',
        JSON.stringify({
          conversationId: 'conv-reason',
          lastUserInput: '执行检查',
          transcriptPath: transcript,
          terminationReason: reason,
        }),
        env,
      )
      expect(out).toEqual({})
    }
    expect(events).toEqual([])

    // 正常终止原因不受拦截且照常上报
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-reason',
        lastUserInput: '执行检查',
        transcriptPath: transcript,
        terminationReason: 'NO_TOOL_CALL',
      }),
      env,
    )
    expect(events.map((e) => e.event)).toEqual(['turn.end'])
    expect(events[0]).toMatchObject({
      sessionId: 'conv-reason',
      user: '执行检查',
      reply: '部分输出',
    })
  })

  it('无 transcriptPath（userStep 为 null）时 Stop 清空 recalledSig 以兼容连续「继续」，同时保留 reportedSig', async () => {
    // 场景甲：全程无 transcriptPath，连续两轮都发送「继续」
    const r1 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({ conversationId: 'conv-null', lastUserInput: '继续' }),
      env,
    )
    expect(r1).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    // 同一轮第二次 PreInvocation 仍去重
    const r1Dup = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({ conversationId: 'conv-null', lastUserInput: '继续' }),
      env,
    )
    expect(r1Dup).toEqual({})

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({ conversationId: 'conv-null', lastUserInput: '继续' }),
      env,
    )

    // 下一轮再次输入「继续」：因为 Stop 已清空 recalledSig，应正常触发召回
    const r2 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({ conversationId: 'conv-null', lastUserInput: '继续' }),
      env,
    )
    expect(r2).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    // 场景乙：transcript 末尾只有 PLANNER_RESPONSE（无 USER_INPUT，userStep 为 null）
    const replyOnlyTranscript = join(dir, 'transcript-reply-only.jsonl')
    writeFileSync(
      replyOnlyTranscript,
      JSON.stringify({ step_index: 4, type: 'PLANNER_RESPONSE', content: '已完成。' }) + '\n',
    )
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-null',
        lastUserInput: '继续',
        transcriptPath: replyOnlyTranscript,
      }),
      env,
    )
    const stateAfterReport = JSON.parse(
      readFileSync(join(dir, 'turns', 'turn.conv-null.json'), 'utf8'),
    )
    expect(stateAfterReport.recalledSig).toBeNull()
    expect(stateAfterReport.reportedSig).toEqual(expect.any(String))

    // 再次重复 Stop：reportedSig 生效，跳过上报
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-null',
        lastUserInput: '继续',
        transcriptPath: replyOnlyTranscript,
      }),
      env,
    )

    // 下一轮再次输入「继续」：仍可召回且保留 reportedSig
    const r3 = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({ conversationId: 'conv-null', lastUserInput: '继续' }),
      env,
    )
    expect(r3).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    expect(events.map((e) => e.event)).toEqual([
      'prompt.submit',
      'prompt.submit',
      'turn.end',
      'prompt.submit',
    ])
  })

  it('兼容读取旧版状态文件结构 { sig, prompt, project } 并在 Stop 后平滑迁移', async () => {
    const turnsDir = join(dir, 'turns')
    mkdirSync(turnsDir, { recursive: true })
    const legacyHash = createHash('sha256').update('查网关端口').digest('hex').slice(0, 16)
    const legacySig = `1:${legacyHash}`
    const statePath = join(turnsDir, 'turn.conv-legacy.json')
    writeFileSync(
      statePath,
      JSON.stringify({
        sig: legacySig,
        prompt: '查网关端口',
        project: { dirName: 'legacy-proj' },
      }),
    )

    const transcript = join(dir, 'transcript-legacy.jsonl')
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查网关端口' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '旧状态迁移成功。' }),
      ].join('\n') + '\n',
    )

    // PreInvocation 识别旧版 sig 字段，不重复召回
    const recall = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-legacy',
        lastUserInput: '查网关端口',
        transcriptPath: transcript,
      }),
      env,
    )
    expect(recall).toEqual({})

    // Stop 即使省略 lastUserInput 与 workspacePaths 也能沿用旧状态中的 prompt 与 project
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-legacy',
        transcriptPath: transcript,
      }),
      env,
    )

    const migrated = JSON.parse(readFileSync(statePath, 'utf8'))
    expect(migrated).toEqual({
      recalledSig: legacySig,
      reportedSig: expect.any(String),
      prompt: '查网关端口',
      project: { dirName: 'legacy-proj' },
    })

    // 迁移后再次重复 Stop 被去重拦截
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-legacy',
        transcriptPath: transcript,
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual(['turn.end'])
    expect(events[0]).toMatchObject({
      sessionId: 'conv-legacy',
      user: '查网关端口',
      reply: '旧状态迁移成功。',
      project: { dirName: 'legacy-proj' },
    })
  })

  it('超过 24 小时的持久化状态文件仍由 sweepState 自动清理', async () => {
    const turnsDir = join(dir, 'turns')
    mkdirSync(turnsDir, { recursive: true })
    const staleFile = join(turnsDir, 'turn.conv-stale.json')
    const freshFile = join(turnsDir, 'turn.conv-fresh.json')
    writeFileSync(staleFile, JSON.stringify({ recalledSig: '1:old', reportedSig: 'old' }))
    writeFileSync(freshFile, JSON.stringify({ recalledSig: '1:new', reportedSig: 'new' }))

    const staleTime = new Date(Date.now() - 25 * 60 * 60 * 1000)
    utimesSync(staleFile, staleTime, staleTime)

    await forwardAgyEvent(
      'session.start',
      JSON.stringify({ conversationId: 'conv-next', workspacePaths: [dir] }),
      env,
    )

    expect(existsSync(staleFile)).toBe(false)
    expect(existsSync(freshFile)).toBe(true)
  })

  it('Stop 上报失败时不写入 reportedSig，后续重试可补报，损坏状态文件可安全恢复', async () => {
    const turnsDir = join(dir, 'turns')
    mkdirSync(turnsDir, { recursive: true })
    writeFileSync(join(turnsDir, 'turn.conv-retry.json'), 'not-json')

    const transcript = join(dir, 'transcript-retry.jsonl')
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '查日志' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '一切正常。' }),
      ].join('\n') + '\n',
    )

    nextStatus = 500
    await expect(
      forwardAgyEvent(
        'turn.end',
        JSON.stringify({
          conversationId: 'conv-retry',
          lastUserInput: '查日志',
          transcriptPath: transcript,
        }),
        env,
      ),
    ).rejects.toThrow('HTTP 500')

    // 首次失败未污染 reportedSig，再次 Stop 成功补报
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-retry',
        lastUserInput: '查日志',
        transcriptPath: transcript,
      }),
      env,
    )
    // 成功后再重复 Stop 被去重拦截
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-retry',
        lastUserInput: '查日志',
        transcriptPath: transcript,
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual(['turn.end'])
    expect(events[0]).toMatchObject({
      sessionId: 'conv-retry',
      user: '查日志',
      reply: '一切正常。',
    })
  })

  it('支持 zh-CN、zh-TW 与 en 三语言提示、错误与 Accept-Language 请求头', async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'kioku-agy-lang-'))
    try {
      const cases = [
        {
          lang: 'zh-CN',
          notConfigured: 'Kioku 插件尚未配置服务地址和访问密钥',
          unknownEvent: '未知事件 bogus',
        },
        {
          lang: 'zh-TW',
          notConfigured: 'Kioku 外掛尚未設定服務位址與存取金鑰',
          unknownEvent: '未知事件 bogus',
        },
        {
          lang: 'en',
          notConfigured: 'Kioku plugin is not configured with a server URL and API key',
          unknownEvent: 'Unknown event bogus',
        },
      ]
      for (const item of cases) {
        headersList = []
        await forwardAgyEvent('session.start', '{}', { ...env, KIOKU_LANG: item.lang })
        expect(headersList[0]['accept-language']).toBe(item.lang)

        const hint = await forwardAgyEvent('session.start', '{}', {
          KIOKU_CONFIG_DIR: emptyDir,
          PLUGIN_DATA: emptyDir,
          KIOKU_LANG: item.lang,
        })
        expect(hint.injectSteps[0].systemMessage.systemMessage).toContain(item.notConfigured)

        await expect(
          forwardAgyEvent('bogus', '{}', { ...env, KIOKU_LANG: item.lang }),
        ).rejects.toThrow(item.unknownEvent)
      }
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })

  it('解包 T3 Code 指令包装与运行信息，保留真实提问并兼容上下文交接与嵌套标签', async () => {
    const wrapped = [
      '<t3_code_instructions>',
      '## T3 Code interaction mode: Default',
      'x'.repeat(2000),
      '</t3_code_instructions>',
      '',
      '<user_request>',
      '查一下 <user_request>示例</user_request> 的解析逻辑',
      '</user_request><runtime_info>In case you are asked: running in T3 Code.</runtime_info>',
    ].join('\n')

    expect(extractUserPrompt(wrapped)).toBe('查一下 <user_request>示例</user_request> 的解析逻辑')

    const handoffWrapped = [
      '<t3_code_instructions>',
      '## T3 Code instructions',
      '</t3_code_instructions>',
      '',
      '<user_request>',
      'Context handoff (full_thread_summary):',
      'Provider context handoff. Thread: abc',
      '',
      '[Historical user]',
      '旧问题',
      '',
      'User message:',
      '真正的后续问题',
      '</user_request><runtime_info>running in T3 Code</runtime_info>',
    ].join('\n')
    expect(extractUserPrompt(handoffWrapped)).toBe('真正的后续问题')

    expect(
      extractUserPrompt(
        '<user_request>\n仅附带运行信息的续轮提问\n</user_request><runtime_info>info</runtime_info>',
      ),
    ).toBe('仅附带运行信息的续轮提问')
    expect(extractUserPrompt('普通提问含 <user_request>标签</user_request> 原样保留')).toBe(
      '普通提问含 <user_request>标签</user_request> 原样保留',
    )
    expect(
      extractUserPrompt(
        '<t3_code_instructions>rules</t3_code_instructions>\n<user_request>\n  \n</user_request>',
      ),
    ).toBe('')

    // 锚定边界：普通提问引用同名标签、以 </runtime_info> 结尾或外层无 <t3_code_instructions> 的续轮均不误伤
    const quotedTags =
      '请检查 forward.mjs 里 <t3_code_instructions>rules</t3_code_instructions> 和 <user_request>示例</user_request> 的逻辑'
    expect(extractUserPrompt(quotedTags)).toBe(quotedTags)
    expect(extractUserPrompt('请解释 <runtime_info>foo</runtime_info>')).toBe(
      '请解释 <runtime_info>foo</runtime_info>',
    )
    expect(
      extractUserPrompt(
        '<user_request>\n请解释 <t3_code_instructions>abc</t3_code_instructions>\n</user_request><runtime_info>info</runtime_info>',
      ),
    ).toBe('请解释 <t3_code_instructions>abc</t3_code_instructions>')

    // 大写外层 <USER_REQUEST> + 尾部附加元信息块线性剥离
    const outerEnvelope = [
      '<USER_REQUEST>',
      '<t3_code_instructions>',
      'rules',
      '</t3_code_instructions>',
      '',
      '<user_request>',
      '外层包装真实问题',
      '</user_request><runtime_info>info</runtime_info>',
      '</USER_REQUEST>',
      '<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>',
      '<USER_SETTINGS_CHANGE>model</USER_SETTINGS_CHANGE>',
    ].join('\n')
    expect(extractUserPrompt(outerEnvelope)).toBe('外层包装真实问题')

    // CRLF 交接格式与空 User message：不泄漏历史交接全文
    const crlfHandoff =
      '<t3_code_instructions>rules</t3_code_instructions>\r\n<user_request>\r\nContext handoff (full):\r\nold\r\nUser message:\r\nCRLF 后续问题\r\n</user_request><runtime_info>info</runtime_info>'
    expect(extractUserPrompt(crlfHandoff)).toBe('CRLF 后续问题')
    const emptyHandoff =
      '<t3_code_instructions>rules</t3_code_instructions>\n<user_request>\nContext handoff (full):\nold\nUser message:\n\n</user_request>'
    expect(extractUserPrompt(emptyHandoff)).toBe('')

    const transcript = join(dir, 'transcript-t3.jsonl')
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: wrapped }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '已核对解析逻辑。' }),
      ].join('\n') + '\n',
    )

    const recall = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-t3',
        lastUserInput: wrapped,
        transcriptPath: transcript,
        workspacePaths: [dir],
      }),
      env,
    )
    expect(recall).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'AGY_RECALL' } }] })

    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-t3',
        lastUserInput: wrapped,
        transcriptPath: transcript,
      }),
      env,
    )

    // 下一轮为仅带模板壳的空请求时，turn.end 不得回落复用上一轮的 prev.prompt
    const emptyTurnInput =
      '<t3_code_instructions>rules</t3_code_instructions>\n<user_request>\n  \n</user_request><runtime_info>info</runtime_info>'
    writeFileSync(
      transcript,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: wrapped }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: '已核对解析逻辑。' }),
        JSON.stringify({ step_index: 3, type: 'USER_INPUT', content: emptyTurnInput }),
        JSON.stringify({ step_index: 4, type: 'PLANNER_RESPONSE', content: '收到图片。' }),
      ].join('\n') + '\n',
    )
    const emptyRecall = await forwardAgyEvent(
      'prompt.submit',
      JSON.stringify({
        conversationId: 'conv-t3',
        lastUserInput: emptyTurnInput,
        transcriptPath: transcript,
      }),
      env,
    )
    expect(emptyRecall).toEqual({})
    await forwardAgyEvent(
      'turn.end',
      JSON.stringify({
        conversationId: 'conv-t3',
        lastUserInput: emptyTurnInput,
        transcriptPath: transcript,
      }),
      env,
    )

    expect(events.map((e) => e.event)).toEqual(['prompt.submit', 'turn.end'])
    expect(events[0].prompt).toBe('查一下 <user_request>示例</user_request> 的解析逻辑')
    expect(events[1]).toMatchObject({
      sessionId: 'conv-t3',
      user: '查一下 <user_request>示例</user_request> 的解析逻辑',
      reply: '已核对解析逻辑。',
    })
  })
})
