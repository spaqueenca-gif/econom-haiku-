import { expect, test } from 'claude-code/testing'

const NOTE = /econom-haiku:haiku-writer/

function harness(on: any) {
  const seen: { text: string; context: readonly string[] }[] = []
  const status: (string | undefined)[] = []
  on('prompt.submit', (_: unknown, e: any) => {
    seen.push({ text: e.text, context: e.context ?? [] })
    return { text: e.text, context: e.context }
  })
  on('ui.status', (_: unknown, e: any) => {
    status.push(e.text)
    return { value: undefined }
  })
  return { seen, status }
}

const SIMPLE = [
  'Напиши описание и теги для YouTube видео про уход за кожей',
  'Придумай 3 названия для ролика о массаже лица',
  'Подпись и хэштеги для поста в Instagram про спа-день',
  'Сделай SEO для видео: ключевые слова про ароматерапию',
]
const COMPLEX = [
  'Напиши сценарий для видео на 5 минут с описанием сцен',
  'Сделай монтаж ролика и добавь субтитры',
  'Помоги с раскадровкой рилса',
  'Как настроить ffmpeg для нарезки видео?',
  '!Напиши описание канала',
]

test('простые задачи YouTube/Instagram уходят на Haiku', async ($, on) => {
  const h = harness(on)
  for (const text of SIMPLE) await ($ as any).prompt.submit({ text })
  expect(h.seen.length).toBe(SIMPLE.length)
  for (const s of h.seen) expect(s.context.some(c => NOTE.test(c))).toBe(true)
  expect(h.status.at(-1)).toContain('Haiku: 4')
})

test('сложные задачи остаются на основной модели', async ($, on) => {
  const h = harness(on)
  for (const text of COMPLEX) await ($ as any).prompt.submit({ text })
  expect(h.seen.length).toBe(COMPLEX.length)
  for (const s of h.seen) expect(s.context.some(c => NOTE.test(c))).toBe(false)
  expect(h.status.at(-1)).toContain('Основная: 5')
})

test('префикс ! убирается из текста', async ($, on) => {
  const h = harness(on)
  await ($ as any).prompt.submit({ text: '!Придумай теги' })
  expect(h.seen[0]?.text).toBe('Придумай теги')
})

test('/haiku отправляет задачу именно в Haiku', async ($, on) => {
  harness(on)
  const asked: { model: string; prompt: string; system?: string }[] = []
  on('model.complete', (_: unknown, e: any) => {
    asked.push({ model: e.model, prompt: e.prompt, system: e.system })
    return {
      value: {
        isAnswered: true,
        text: 'Название: Спа-день дома',
        model: 'claude-haiku-test',
        usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    } as any
  })
  on('command.run', { plugin: '*' } as any, (_: unknown, e: any) => ({ text: `core ran ${e.command}` }))
  const res: any = await ($ as any).command.run({ command: 'haiku', args: 'название для видео про спа' })
  expect(asked[0]?.model).toBe('haiku')
  expect(asked[0]?.prompt).toBe('название для видео про спа')
  expect(asked[0]?.system ?? '').toContain('YouTube')
  expect(res.text ?? res.value?.text ?? '').toContain('Спа-день дома')
})

test('econom_check возвращает текст (строку), а не объект', async ($, on) => {
  harness(on)
  on('model.complete', () => ({
    value: {
      isAnswered: true,
      text: 'ок',
      model: 'claude-haiku-test',
      usage: { input_tokens: 7, output_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  }) as any)
  const res: any = await ($ as any).tool.run({ tool: 'mcp__econom-haiku__econom_check', input: {} })
  const r = res.result ?? res.value?.result
  expect(typeof r).toBe('string')
  expect(r).toContain('claude-haiku-test')
})
