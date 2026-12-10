import { atom, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { RouteStats } from '../types'

// ── Настройки ───────────────────────────────────────────────────────────────
const CHEAP_MODEL = 'haiku'
const AGENT = 'haiku-writer'
const FORCE_MAIN_PREFIX = '!' // «!задача» — принудительно на основной модели

// Простые задачи: метаданные и тексты для YouTube / Instagram
const SIMPLE =
  /(описани|тег|хэштег|хештег|hashtag|назван|заголов|подпис|caption|seo|сео|ключев\S* слов|keyword|title|description|\btags?\b|био\b|bio\b|шапк\S* профил)/i

// Сложные задачи: остаются на основной модели (сложное всегда побеждает)
const COMPLEX =
  /(сценари|скрипт|script|монтаж|смонтир|раскадров|storyboard|рендер|render|видеоряд|обработ\S* видео|нарез|склей|переход|таймлайн|timeline|субтитр|озвучк|voice ?over|анимац|remotion|capcut|premiere|davinci|ffmpeg|edit\S* (the )?video|video edit)/i

export type Route = 'haiku' | 'main'

export function classify(text: string): Route {
  const t = text.trim()
  if (t.startsWith(FORCE_MAIN_PREFIX)) return 'main'
  if (COMPLEX.test(t)) return 'main'
  if (SIMPLE.test(t)) return 'haiku'
  return 'main'
}

export const WRITER_PROMPT = `Ты — профессиональный SMM-копирайтер для YouTube и Instagram.
Пиши на языке запроса (по умолчанию — русский). Только по делу, без выдуманных фактов:
не придумывай цифры, отзывы, цены и обещания, которых нет в запросе.

Правила платформ:
- YouTube: название до 100 символов (ключевое слово ближе к началу, лучше до ~60–70 символов, чтобы не обрезалось);
  описание до 5000 символов, главное — в первых 1–2 строках; теги суммарно до 500 символов;
  при необходимости таймкоды и 3–5 хэштегов в конце описания.
- Instagram: подпись до 2200 символов, крючок в первой строке, призыв к действию в конце;
  хэштеги — немного, точные и релевантные (3–5), без спама.
- SEO: используй естественные ключевые фразы, которые реально ищут по теме запроса.

Формат ответа: сразу готовый текст с короткими подзаголовками (Название / Описание / Теги / Хэштеги — что запрошено),
при уместности 2–3 варианта названия. Без вступлений и пояснений.`

const stats = atom(
  { plugin: 'econom-haiku', key: 'stats' } as const,
  { haiku: 0, main: 0, direct: 0, last: '—' },
  { shape: 'stats-1' },
)

const statusText = (s: RouteStats) =>
  `💰 Haiku: ${s.haiku + s.direct} · Основная: ${s.main} · последняя: ${s.last}`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.agent.register({
      name: AGENT,
      description:
        'Дешёвый писатель на Haiku: описания, теги, названия, подписи, хэштеги и SEO для YouTube и Instagram. Используй для любых таких простых текстовых задач.',
      prompt: WRITER_PROMPT,
      model: CHEAP_MODEL,
      tools: [], // проверено по журналу: агент получает только инструмент сдачи ответа
      effort: 'low', // меньше внутренних размышлений — дешевле; для метаданных этого достаточно
      maxTurns: 2,
    })
    await $.command.register({
      name: 'haiku',
      description: 'Сразу отправить задачу на Haiku (без основной модели): /haiku <задача>',
    })
    await $.tool.register({
      name: 'econom_check',
      description:
        'Самопроверка мода econom-haiku: делает короткий вызов дешёвой модели и сообщает, какая модель реально ответила, и какую модель получил последний запуск агента haiku-writer.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      isReadOnly: true,
    })
    await $.command.register({
      name: 'econom',
      description: 'Показать настройки и статистику мода экономии лимитов',
    })

    return next(e)
  })

  // Авто-маршрутизация каждого запроса
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)

    const route = classify(e.text)
    const text = e.text.trim().startsWith(FORCE_MAIN_PREFIX)
      ? e.text.trim().slice(FORCE_MAIN_PREFIX.length).trim()
      : e.text

    const s = await update($, stats, old =>
      route === 'haiku'
        ? { ...old, haiku: old.haiku + 1, last: 'Haiku' }
        : { ...old, main: old.main + 1, last: 'Основная' },
    )
    $.ui.status(statusText(s))

    if (route === 'main') return next({ ...e, text })

    const note =
      `[econom-haiku] Запрос классифицирован как ПРОСТОЙ (метаданные/тексты для YouTube или Instagram). ` +
      `Чтобы сэкономить лимиты, не пиши текст сам: сразу вызови инструмент Agent с subagent_type ` +
      `"econom-haiku:${AGENT}", передай ему полный запрос пользователя и нужный контекст из диалога, ` +
      `затем отдай пользователю его ответ как есть, коротко, без переписывания. ` +
      `Если задача на деле сложная (сценарий, монтаж, работа с видео) — выполни её сам.`

    return next({ ...e, text, context: [...(e.context ?? []), note] })
  })

  // Каждый запуск агента haiku-writer: запоминаем модель, которую движок реально выдал
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (e.subagentType.includes(AGENT) && r.model) {
      const s = await update($, stats, old => ({ ...old, last: `агент → ${r.model}` }))
      $.ui.status(statusText(s))
    }
    return r
  })

  on('tool.run', { tool: 'mcp__econom-haiku__econom_check' }, async $ => {
    const res = await $.model.complete({
      model: CHEAP_MODEL,
      prompt: 'Ответь одним словом: ок',
      maxTokens: 20,
      timeoutMs: 60_000,
    })
    const s = await update($, stats, old => old)
    const lines = res.isAnswered
      ? [
          `Прямой вызов (как /haiku): ответила модель ${res.model}`,
          `Токены: вход ${res.usage.input_tokens}, выход ${res.usage.output_tokens}`,
          `Ответ: ${res.text.trim()}`,
        ]
      : [`Прямой вызов не удался: ${res.reason}`]
    lines.push(`Последний маршрут/агент: ${s.last}`)
    const text = lines.join('\n')
    return { result: text, content: [{ type: 'text', text }] }
  })

  // /haiku <задача> — напрямую в Haiku, основная модель не тратится вообще
  on('command.run', { command: 'haiku' }, async ($, e) => {
    const task = e.args.trim()
    if (!task) return { text: 'Напишите задачу: /haiku описание и теги для видео о …', isTextDisplayOnly: true }

    const res = await $.model.complete({
      model: CHEAP_MODEL,
      system: WRITER_PROMPT,
      prompt: task,
      maxTokens: 2000,
      timeoutMs: 120_000,
    })
    if (!res.isAnswered) {
      return { text: `Haiku не ответила (${res.reason}). Повторите или отправьте задачу без /haiku.`, isTextDisplayOnly: true }
    }

    const s = await update($, stats, old => ({ ...old, direct: old.direct + 1, last: 'Haiku (/haiku)' }))
    $.ui.status(statusText(s))
    const u = res.usage
    return {
      text: `${res.text}\n\n— ${res.model} · токены: вход ${u.input_tokens}, выход ${u.output_tokens}`,
    }
  })

  on('command.run', { command: 'econom' }, async $ => {
    const s = await update($, stats, old => old)
    return {
      text: [
        'econom-haiku — экономия лимитов',
        `• Дешёвая модель: ${CHEAP_MODEL} (агент econom-haiku:${AGENT}, без инструментов, до 2 ходов)`,
        '• На Haiku: описания, теги, хэштеги, названия, заголовки, подписи, SEO, ключевые слова, био',
        '• На основной модели: сценарии, скрипты, монтаж, раскадровка, рендер, субтитры, озвучка, работа с видео',
        `• «${FORCE_MAIN_PREFIX}задача» — принудительно основная модель; /haiku <задача> — напрямую в Haiku`,
        `• Статистика сессии: Haiku ${s.haiku}, /haiku ${s.direct}, основная ${s.main}`,
      ].join('\n'),
      isTextDisplayOnly: true,
    }
  })
}
