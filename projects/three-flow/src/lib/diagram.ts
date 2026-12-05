import { Box3, Material, MaterialParameters, MeshBasicMaterial, MeshBasicMaterialParameters, Object3D, Vector2, Vector3 } from "three";
import { FlowEdgeParameters, FlowDiagramParameters, FlowNodeParameters, FlowRouteParameters, EdgeLineStyle, FlowEventType, FlowLayout, FlowLabelParameters } from "./model";
import { Font } from "three/examples/jsm/loaders/FontLoader";
import { FlowEdge } from "./edge";
import { FlowNode } from "./node";
import { FlowRoute } from "./route";
import { NoOpLayout } from "./noop-layout";
import { FlowLabel } from "./label";
import { FlowMaterials } from "./materials";

export type FlowMaterialType = 'line' | 'geometry'

export interface FlowDiagramOptions {
  gridsize?: number
  materialCache?: FlowMaterials
  fonts?: Map<string, Font>
  linematerial?: MeshBasicMaterialParameters
  linestyle?: EdgeLineStyle
  linedivisions?: number
  linethickness?: number
  lineoffset?: number
  layout?: FlowLayout
  layoutoptions?: any
  edgez?: number
}

export class FlowDiagram extends Object3D {
  private materials: FlowMaterials
  private graph!: FlowLayout

  private _nextNodeId = 0
  private _nextEdgeId = 0

  private _active: FlowNode | undefined;
  get active() { return this._active }
  set active(newvalue: FlowNode | undefined) {
    if (newvalue != this._active) {
      this._active = newvalue
      this.dispatchEvent<any>({ type: FlowEventType.ACTIVE_CHANGED, node: newvalue })
    }
  }

  constructor(private options: FlowDiagramOptions = {}) {
    super()

    if (options.gridsize != undefined)
      this.gridsize = options.gridsize
    else
      this.gridsize = 0

    if (options.layout)
      this.graph = options.layout

    if (!this.graph)
      this.graph = new NoOpLayout()

    this.materials = this.options.materialCache ? this.options.materialCache : new FlowMaterials()

  }

  saveDiagram(): FlowDiagramParameters {
    const diagram: FlowDiagramParameters = {
      version: 1,
      nodes: [], edges: []
    }
    this.allNodes.forEach(node => {
      node.save()
      diagram.nodes.push(node.parameters)
    })
    this.allEdges.forEach(edge => {
      //edge.save()
      diagram.edges.push(edge.parameters)
    })
    return diagram
  }

  loadDiagram(input: FlowDiagramParameters) {
    const diagram = input as Partial<FlowDiagramParameters>

    if (diagram.nodes) {
      diagram.nodes.forEach(node => {
        if (node.type == 'route')
          this.addRoute(node)
        else
          this.addNode(node)
      })
    }

    if (diagram.edges) {
      diagram.edges.forEach(edge => {
        const line = this.addEdge(edge)
        this.add(line)
      })
    }
  }

  layout(useCalculatedPoints = true, options?: any) {
    if (!options) options = this.options.layoutoptions
    if (!options) options = {}

    const nodes = this.allNodes.filter(node => node.visible).map(node => node.parameters)
    const edges = this.allEdges.filter(edge => edge.toNode?.visible && edge.fromNode?.visible).map(edge => edge.parameters)

    const result = this.graph.layout(nodes, edges, options)

    const centerx = result.width! / 2
    const centery = result.height! / 2

    result.nodes.forEach(node => {
      const item = this.hasNode(node.id)
      if (item) {
        item.position.set(node.x! - centerx, -node.y! + centery, 0)
        item.dispatchEvent<any>({ type: FlowEventType.DRAGGED })
      }
    })

    if (useCalculatedPoints) {
      // redraw edges using calculated points
      result.edges.forEach(edge => {
        const item = this.hasEdge(edge.id)
        if (item) {
          const center = new Vector2(centerx, centery)
          edge.points.forEach(point => point.sub(center))
          item.parameters.points = edge.points

          item.updateVisuals()
        }
      })
    }

  }

  private _center = new Vector3()
  getCenter(): Vector3 {
    const box = new Box3().setFromObject(this)
    return box.getCenter(this._center)
  }

  override clear(): this {
    this.allEdges.forEach(edge => this.removeEdge(edge))
    this.allNodes.forEach(node => node.dispose())
    this.nodesMap.clear()
    this.edgesMap.clear()
    this.connectorMap.clear()
    if (this.options && this.options.layout) this.options.layout.dispose()
    this.dispatchEvent<any>({ type: FlowEventType.DISPOSE })
    return super.clear()
  }

  dispose() { this.clear() }

  private _gridsize = 0
  get gridsize(): number { return this._gridsize }
  set gridsize(newvalue: number) {
    if (this._gridsize != newvalue) {
      this._gridsize = newvalue;
    }
  }

  getFont(name = 'default') {
    if (this.options && this.options.fonts)
      return this.options.fonts.get(name)
    return undefined
  }

  private nodesMap = new Map<string, FlowNode>([])
  private edgesMap = new Map<string, FlowEdge>([])
  private connectorMap = new Map<string, FlowEdge>([])

  get allNodes(): Array<FlowNode> {
    return Array.from(this.nodesMap.values())
  }

  public hasNode(id: string): FlowNode | undefined {
    return this.nodesMap.get(id)
  }

  private extractId(prefix: string, id: string): number | undefined {
    let match = id.match(`^${prefix}(\\d+)$`);
    return match ? parseInt(match[1], 10) : undefined;
  }

  public addNode(parameters: FlowNodeParameters): FlowNode {
    if (parameters.id) {
      const id = this.extractId('n', parameters.id)

      if (id != undefined) {
        // avoid re-using ids
        if (id > this._nextNodeId) this._nextNodeId = id
      }
    }

    const node = this.createNode(parameters)
    this.add(node)
    this._nextNodeId++

    this.nodesMap.set(node.name, node)

    this.dispatchEvent<any>({ type: FlowEventType.NODE_ADDED, node })
    return node
  }

  addRoute(parameters: FlowRouteParameters): FlowRoute {
    const route = this.createRoute(parameters)
    this.add(route)
    this._nextNodeId++;

    this.nodesMap.set(route.name, route)

    this.dispatchEvent<any>({ type: FlowEventType.NODE_ADDED, node: route })
    return route
  }

  public removeNode(node: FlowNode) {

    this.dispatchEvent<any>({ type: FlowEventType.NODE_REMOVED, node })

    this.nodesMap.delete(node.name)

    this.remove(node)
    node.dispose()
  }

  removeRoute(route: FlowRoute) {
    this.removeNode(route)
  }

  nextNodeId(): string {
    return `n${this._nextNodeId}`
  }

  newNode(): FlowNode {
    const parameters: FlowNodeParameters = {
      id: this.nextNodeId(),
    }

    return this.addNode(parameters)
  }


  get allEdges(): Array<FlowEdge> {
    return Array.from(this.edgesMap.values())
  }

  public hasEdge(id: string): FlowEdge | undefined {
    return this.edgesMap.get(id)
  }

  public matchEdge(from: string, to: string): FlowEdge | undefined {
    return this.connectorMap.get(`${from}-${to}`)
  }


  get allConnectors(): Array<FlowEdge> {
    return Array.from(this.connectorMap.values())
  }

  public matchConnector(from: string, to: string): FlowEdge | undefined {
    return this.connectorMap.get(`${from}-${to}`)
  }

  public addEdge(parameters: FlowEdgeParameters): FlowEdge {
    if (!parameters.material && this.options) parameters.material = this.options.linematerial
    if (!parameters.linestyle && this.options) parameters.linestyle = this.options.linestyle
    if (!parameters.divisions && this.options) parameters.divisions = this.options.linedivisions
    if (!parameters.thickness && this.options) parameters.thickness = this.options.linethickness
    if (!parameters.lineoffset && this.options) parameters.lineoffset = this.options.lineoffset
    if (!parameters.z && this.options) parameters.z = this.options.edgez

    if (parameters.id) {
      const id = this.extractId('e', parameters.id)

      if (id != undefined) {
        // avoid re-using ids
        if (id > this._nextEdgeId) this._nextEdgeId = id
      }
    }

    const edge = this.createEdge(parameters)
    this.add(edge)
    this._nextEdgeId++;

    this.edgesMap.set(edge.name, edge)
    this.connectorMap.set(`${edge.from}-${edge.to}`, edge)
    this.reindexEdgeConnectors(edge)

    this.dispatchEvent<any>({ type: FlowEventType.EDGE_ADDED, edge })
    return edge
  }

  /** Keep connector lookups in sync when an existing edge is rebound. */
  reindexEdgeConnectors(edge: FlowEdge, previousFrom?: string, previousTo?: string): void {
    if (this.edgesMap.get(edge.name) !== edge) return
    const nodes = `${edge.from}-${edge.to}`
    if (previousFrom && previousTo) {
      const previous = `${previousFrom}-${previousTo}`
      if (previous !== nodes && this.connectorMap.get(previous) === edge) this.connectorMap.delete(previous)
    }
    if (edge.fromconnector && edge.toconnector) {
      this.connectorMap.set(`${edge.fromconnector}-${edge.toconnector}`, edge)
    }
  }

  public removeEdge(edge: FlowEdge): void {
    if (this.edgesMap.get(edge.name) !== edge) return
    this.edgesMap.delete(edge.name)
    const keys = [`${edge.from}-${edge.to}`, `${edge.fromconnector}-${edge.toconnector}`]
    for (const key of keys) if (this.connectorMap.get(key) === edge) this.connectorMap.delete(key)

    this.dispatchEvent<any>({ type: FlowEventType.EDGE_REMOVED, edge })
    edge.dispose()
    edge.removeFromParent()
  }

  nextEdgeId(): string {
    return `e${this._nextEdgeId}`
  }

  //
  // purpose is node, resize, scale, disabled, error, selected, active, etc
  // note that connector may have multipe purposes based on state
  //
  getMaterial(type: FlowMaterialType, purpose: string, parameters?: MaterialParameters): Material {
    return this.materials.getMaterial(type, purpose, parameters)
  }

  // return local position of object within the diagram
  getFlowPosition(object: Object3D): Vector3 {
    let worldPosition = new Vector3();
    object.localToWorld(worldPosition);
    return this.worldToLocal(worldPosition);
  }

  /**
   * Call once after changing nodes or nested groups by code (desktop or XR).
   * Ordinary drag/scale events still redraw their own edges.
   */
  refreshTransformedEdges(): number {
    let updated = 0
    for (const edge of this.allEdges) if (edge.refreshTransformedEndpoints()) updated++
    return updated
  }

  // allow overriding

  createNode(parameters: FlowNodeParameters): FlowNode {
    return new FlowNode(this, parameters)
  }

  createRoute(parameters: FlowRouteParameters): FlowRoute {
    return new FlowRoute(this, parameters)
  }

  createEdge(parameters: FlowEdgeParameters): FlowEdge {
    return new FlowEdge(this, parameters)
  }

  createLabel(parameters: FlowLabelParameters): FlowLabel {
    return new FlowLabel(this, parameters)
  }

}
