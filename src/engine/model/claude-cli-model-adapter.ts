import type { z } from 'zod'
import { classifyCliFailure } from '../cli/classify'
import { resolveClaudeCli, type NodeRuntime } from '../cli/resolve'
import { runClaudeCli } from '../cli/run'
import { claudeModelArgs } from './model-args'
import { parseModelJson } from './parse-json-output'
import { buildJudgePrompt, buildTriagePrompt } from './prompts'
import { JUDGE_JSON_SCHEMA, JudgeOutputSchema, TRIAGE_JSON_SCHEMA, TriageOutputSchema } from './schemas'
import { ModelError, type JudgeOutput, type JudgeSource, type ModelAdapter, type ModelOptions, type TriageOutput } from './types'

export interface ClaudeCliModelAdapterOptions {
  runtime: NodeRuntime
  triageTimeoutMs?: number
  judgeTimeoutMs?: number
  resolve?: typeof resolveClaudeCli
  run?: typeof runClaudeCli
}

export class ClaudeCliModelAdapter implements ModelAdapter {
  readonly id = 'claude-cli' as const
  private readonly runtime: NodeRuntime
  private readonly triageTimeoutMs: number
  private readonly judgeTimeoutMs: number
  private readonly resolve: typeof resolveClaudeCli
  private readonly run: typeof runClaudeCli

  constructor(opts: ClaudeCliModelAdapterOptions) {
    this.runtime = opts.runtime
    this.triageTimeoutMs = opts.triageTimeoutMs ?? 60000
    this.judgeTimeoutMs = opts.judgeTimeoutMs ?? 120000
    this.resolve = opts.resolve ?? resolveClaudeCli
    this.run = opts.run ?? runClaudeCli
  }

  triage(claim: string, opts: ModelOptions = {}): Promise<TriageOutput> {
    return this.call(buildTriagePrompt(claim), TRIAGE_JSON_SCHEMA, TriageOutputSchema, opts, this.triageTimeoutMs)
  }

  judge(claim: string, sources: readonly JudgeSource[], opts: ModelOptions = {}): Promise<JudgeOutput> {
    return this.call(buildJudgePrompt(claim, sources), JUDGE_JSON_SCHEMA, JudgeOutputSchema, opts, this.judgeTimeoutMs)
  }

  private async call<T>(
    prompt: string,
    jsonSchema: string,
    schema: z.ZodType<T>,
    opts: ModelOptions,
    defaultTimeoutMs: number
  ): Promise<T> {
    const signal = opts.signal
    if (signal?.aborted) throw new ModelError('cancelled')
    const loc = await this.resolve({ runtime: this.runtime })
    if (!loc) throw new ModelError('cli-missing')
    const run = await this.run(loc, claudeModelArgs(jsonSchema), prompt, {
      timeoutMs: opts.timeoutMs ?? defaultTimeoutMs,
      ...(signal ? { signal } : {})
    })
    if (run.aborted) throw new ModelError('cancelled')
    const failure = classifyCliFailure(run)
    if (failure) throw new ModelError(failure, run.exitCode)
    if (run.outputTooLarge) throw new ModelError('schema-invalid', run.exitCode)
    const raw = parseModelJson(run.events)
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new ModelError('schema-invalid', run.exitCode)
    return parsed.data
  }
}

export function createModelAdapter(opts: ClaudeCliModelAdapterOptions): ModelAdapter {
  return new ClaudeCliModelAdapter(opts)
}
