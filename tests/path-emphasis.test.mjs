// Build the package with ng build three-flow before running this test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(resolve(process.env.REVIEW_DEPS ?? root, 'package.json'))
const { build } = require('esbuild')
const built = resolve(root, 'dist/three-flow/fesm2020/three-flow-js.mjs')
const { outputFiles } = await build({
  stdin: { contents: `
    export { FlowDiagram, FlowPathEmphasis } from ${JSON.stringify(built)}
    export { Group } from 'three'
  `, resolveDir: root },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'shared-three',
    setup(b) {
      b.onResolve({ filter: /^three(\/.*)?$/ }, ({ path }) => {
        try { return { path: require.resolve(path) } }
        catch { return { path: require.resolve(path + '.js') } }
      })
    },
  }],
})
const { FlowDiagram, FlowPathEmphasis, Group } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
globalThis.requestAnimationFrame = () => 1
globalThis.window = { innerWidth: 1280, innerHeight: 800 }

function fixture() {
  const diagram = new FlowDiagram({})
  for (const [id, x] of [['intake', 0], ['pump', 1], ['storage', 2]]) diagram.addNode({ id, x })
  const add = (id, from, to) => diagram.addEdge({ id, from, to, linestyle: 'straight' })
  const first = add('feed', 'intake', 'pump'), onward = add('delivery', 'pump', 'storage')
  return { diagram, first, onward, emphasis: new FlowPathEmphasis(diagram), add }
}
test('selects only explicit edges and reports deltas without mutating geometry, material or visibility', () => {
  const { first, onward, emphasis } = fixture()
  const { material, geometry } = first
  assert.deepEqual(emphasis.update(['feed', 'old', 'feed']), { current: [first], entered: [first], exited: [] })
  assert.deepEqual(emphasis.update(['feed']), { current: [first], entered: [], exited: [] })
  assert.equal(first.material, material)
  assert.equal(first.geometry, geometry)
  assert.equal(first.visible, true)
  assert.equal(onward.visible, true)
  assert.deepEqual(emphasis.update(['delivery', 'feed'], edge => edge === onward),
    { current: [onward], entered: [onward], exited: [first] })
  assert.deepEqual(emphasis.clear(), { current: [], entered: [], exited: [onward] })
})
test('ignores hidden ancestors and detachment; reappearing edges enter again', () => {
  const { diagram, first, emphasis } = fixture()
  const group = new Group()
  group.add(diagram)
  emphasis.update(['feed'])
  group.visible = false
  assert.deepEqual(emphasis.update(['feed']).exited, [first])
  group.visible = true
  assert.deepEqual(emphasis.update(['feed']).entered, [first])
  diagram.remove(first)
  assert.deepEqual(emphasis.update(['feed']).exited, [first])
})
test('removing and reusing an ID reports a different edge entering', () => {
  const { diagram, first, emphasis, add } = fixture()
  emphasis.update(['feed'])
  diagram.removeEdge(first)
  const newFeed = add('feed', 'intake', 'pump')
  assert.notEqual(newFeed, first)
  assert.deepEqual(emphasis.update(['feed']), { current: [newFeed], entered: [newFeed], exited: [first] })
})
