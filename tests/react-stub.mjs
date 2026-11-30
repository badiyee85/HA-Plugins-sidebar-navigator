import { recordHook } from './hook-counter.mjs'
// Effects do not run unless a test opts in (setEffectRunner), so existing tests
// keep seeing first-render output only.
let effectRunner = null
export function setEffectRunner(runner) {
  effectRunner = runner
}
export const useEffect = (effect, deps) => {
  recordHook('useEffect')
  if (effectRunner) effectRunner(effect, deps)
}
export const useRef = value => {
  recordHook('useRef')
  return { current: value }
}
export const useState = initial => {
  recordHook('useState')
  return [typeof initial === 'function' ? initial() : initial, () => {}]
}
