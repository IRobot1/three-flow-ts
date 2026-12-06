import type { Object3D } from 'three'
import type { FlowDiagram } from './diagram'
import type { FlowEdge } from './edge'

export interface FlowPathEmphasisChange {
  /** Current visible matches, in the order requested by the host. */
  readonly current: readonly FlowEdge[]
  /** Newly visible or requested edges, identified by object identity. */
  readonly entered: readonly FlowEdge[]
  /** Previously selected edges that are no longer eligible. */
  readonly exited: readonly FlowEdge[]
}

/**
 * Track explicitly named visible edges without changing their geometry,
 * materials, visibility, pointer state, or the diagram topology.
 *
 * The host supplies the IDs and chooses how to style the resulting edges.
 * Call update after host selection, visibility or topology changes. The
 * controller installs no listeners and has no external resources to dispose.
 */
export class FlowPathEmphasis {
  private previous = new Set<FlowEdge>()
  private readonly diagram: FlowDiagram

  constructor(diagram: FlowDiagram) {
    this.diagram = diagram
  }

  update(ids: Iterable<string>, include: (edge: FlowEdge) => boolean = () => true): FlowPathEmphasisChange {
    const next = new Set<FlowEdge>()
    for (const id of new Set(ids)) {
      const edge = this.diagram.hasEdge(id)
      if (edge && this.isVisible(edge) && include(edge)) next.add(edge)
    }
    const entered = [...next].filter(edge => !this.previous.has(edge))
    const exited = [...this.previous].filter(edge => !next.has(edge))
    this.previous = next
    return { current: [...next], entered, exited }
  }

  /** Clear emphasis and return the set of edges the host previously styled. */
  clear(): FlowPathEmphasisChange {
    return this.update([])
  }

  private isVisible(edge: FlowEdge): boolean {
    let attached = false
    for (let node: Object3D | null = edge; node; node = node.parent) {
      if (!node.visible) return false
      if (node === this.diagram) attached = true
    }
    return attached
  }
}
