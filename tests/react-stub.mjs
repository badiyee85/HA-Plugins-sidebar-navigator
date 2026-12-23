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
// State keeps its initial value unless a test maps it (setStateRunner), e.g. to render a
// dialog as open or an input as filled.
let stateRunner = null
export function setStateRunner(runner) {
  stateRunner = runner
}
export const useState = initial => {
  recordHook('useState')
  const value = typeof initial === 'function' ? initial() : initial
  return [stateRunner ? stateRunner(value) : value, () => {}]
}
