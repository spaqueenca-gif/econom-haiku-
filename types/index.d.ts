export type RouteStats = { haiku: number; main: number; direct: number; last: string }

declare module 'claude-code' {
  interface PluginState {
    'econom-haiku': { stats: Shaped<RouteStats> }
  }
}
