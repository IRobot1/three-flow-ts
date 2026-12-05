import { BufferGeometry, ColorRepresentation, MathUtils, Mesh, Object3D, Vector3 } from "three";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry";
import { LineMaterial, LineMaterialParameters } from "three/examples/jsm/lines/LineMaterial";
import { Line2 } from "three/examples/jsm/lines/Line2";
import { FlowArrowParameters, FlowEdgeParameters, EdgeLineStyle, FlowEventType, AnchorType } from "./model";
import { FlowDiagram } from "./diagram";
import { FlowNode } from "./node";
import { FlowArrow } from "./arrow";
import { ConnectorMesh } from "./connector";
import { Path3 } from "./path3";
import { FlowEdgePath3 } from "./edge-path3";
import { FlowLabel } from "./label";

export type CustomPathParams = {
  source: Vector3
  sourcePosition: AnchorType;
  target: Vector3
  targetPosition: AnchorType;
  curvature?: number;
};

export class FlowEdge extends Mesh {
  readonly from: string;
  readonly to: string;
  fromconnector?: string
  toconnector?: string

  private _matparams!: LineMaterialParameters
  get color() { return this._matparams.color! }
  set color(newvalue: ColorRepresentation) {
    if (this._matparams.color != newvalue) {
      this._matparams.color = newvalue as number;
      if (newvalue)
        (this.material as LineMaterial).color.set(newvalue)
    }
  }

  private _linestyle: EdgeLineStyle;
  get linestyle() { return this._linestyle }
  set linestyle(newvalue: EdgeLineStyle) {
    if (this._linestyle != newvalue) {
      this._linestyle = newvalue
      this.updateVisuals()
    }
  }

  private _divisions: number
  get divisions() { return this._divisions }
  set divisions(newvalue: number) {
    newvalue = Math.max(3, newvalue)
    if (this._divisions != newvalue) {
      this._divisions = newvalue
      this.updateVisuals()
    }
  }

  private _thickness: number
  get thickness() { return this._thickness }
  set thickness(newvalue: number) {
    if (this._thickness != newvalue) {
      this._thickness = newvalue
      this.updateVisuals()
    }
  }

  data?: { [key: string]: any; } | undefined;

  public fromArrow: FlowArrow | undefined;
  public toArrow: FlowArrow | undefined;

  lineoffset = 0.2
  z: number

  readonly fromNode: FlowNode | undefined
  readonly toNode: FlowNode | undefined

  private fromConnector: Object3D | undefined
  private toConnector: Object3D | undefined

  public line?: Line2
  public label?: FlowLabel
  public stepRadius: number
  public stepOffset: number
  public bezierCurvature: number

  private _selectable: boolean;
  get selectable() { return this._selectable }
  set selectable(newvalue: boolean) {
    if (this._selectable != newvalue) {
      this._selectable = newvalue;
      this.dispatchEvent<any>({ type: FlowEventType.SELECTABLE_CHANGED })
    }
  }

  get selectableObject(): Object3D {
    return this.line ? this.line : this
  }


  isFlow = true
  constructor(public diagram: FlowDiagram, public parameters: FlowEdgeParameters) {
    super()

    //@ts-ignore
    this.type = 'flowedge'

    this.name = parameters.id = parameters.id ? parameters.id : diagram.nextEdgeId()
    if (this.data) this.userData = this.data

    this.z = parameters.z != undefined ? parameters.z : -0.005

    this.from = parameters.from
    this.to = parameters.to

    this.fromNode = diagram.hasNode(this.from)
    this.toNode = diagram.hasNode(this.to)

    this.listenToNodes(true)

    this.addConnector(parameters.fromconnector, parameters.toconnector, false)

    if (parameters.fromarrow) {
      parameters.fromarrow.type = parameters.fromarrow.type ? parameters.fromarrow.type : 'from'
      this.fromArrow = this.createArrow(parameters.fromarrow)
      this.add(this.fromArrow)
    }
    if (parameters.toarrow) {
      parameters.toarrow.type = parameters.toarrow.type ? parameters.toarrow.type : 'to'
      this.toArrow = this.createArrow(parameters.toarrow)
      this.add(this.toArrow)
    }

    if (parameters.material) {
      this._matparams = parameters.material as LineMaterialParameters
      if (parameters.material.color == undefined) parameters.material.color = 0xffffff
    }
    else
      this._matparams = { color: 0xffffff }

    this._linestyle = parameters.linestyle ? parameters.linestyle : 'bezier'
    this.lineoffset = parameters.lineoffset != undefined ? parameters.lineoffset : 0.2
    this._divisions = parameters.divisions ? parameters.divisions : 20
    this._thickness = parameters.thickness ? parameters.thickness : 0.01

    this.stepRadius = parameters.stepRadius != undefined ? parameters.stepRadius : 0.1
    this.stepOffset = parameters.stepOffset != undefined ? parameters.stepOffset : 0.1
    this.bezierCurvature = parameters.bezierCurvature != undefined ? parameters.bezierCurvature : 0.25

    this._selectable = parameters.selectable != undefined ? parameters.selectable : true

    if (parameters.label) {
      this.label = diagram.createLabel(parameters.label)
      this.add(this.label)
    }

    diagram.addEventListener<any>(FlowEventType.NODE_REMOVED, this.onNodeRemoved)

    requestAnimationFrame(() => {
      if (this.disposedByDiagram) return
      if (this.label)
        this.label.updateLabel()

      this.updateVisuals()

      if (this.line) {
        this.line.position.z = this.z
      }
    })
  }

  private disposedByDiagram = false
  private readonly onNodeRemoved = ({ node }: { node: FlowNode }) => {
    if (node === this.fromNode || node === this.toNode) this.diagram.removeEdge(this)
  }
  private readonly onNodeVisibilityChanged = () => {
    this.visible = (this.fromNode?.visible ?? true) && (this.toNode?.visible ?? true)
  }
  private listenToNodes(add: boolean) {
    new Set([this.fromNode, this.toNode]).forEach(node => {
      if (!node) return
      if (add) {
        node.addEventListener(FlowEventType.DRAGGED, this.onConnectorMoved)
        node.addEventListener(FlowEventType.SCALE_CHANGED, this.onConnectorMoved)
        node.addEventListener(FlowEventType.HIDDEN_CHANGED, this.onNodeVisibilityChanged)
      } else {
        node.removeEventListener(FlowEventType.DRAGGED, this.onConnectorMoved)
        node.removeEventListener(FlowEventType.SCALE_CHANGED, this.onConnectorMoved)
        node.removeEventListener(FlowEventType.HIDDEN_CHANGED, this.onNodeVisibilityChanged)
      }
    })
  }

  /** Called by the owning diagram on removal. Materials belong to the diagram cache. */
  dispose(): void {
    if (this.disposedByDiagram) return
    this.disposedByDiagram = true
    this.listenToNodes(false)
    this.releaseConnectors()
    this.diagram.removeEventListener<any>(FlowEventType.NODE_REMOVED, this.onNodeRemoved)
    this.geometry.dispose()
    this.line?.geometry.dispose()
  }

  private dragged() {
    // invalidate layout points
    if (this.parameters.points) this.parameters.points = undefined
    this.updateVisuals()
    this.dispatchEvent<any>({ type: FlowEventType.DRAGGED })
  }

  private deleteEdge() { this.diagram.removeEdge(this) }

  private readonly onConnectorMoved = () => this.dragged()
  private readonly onConnectorDeleted = () => this.deleteEdge()
  private readonly endpointFrom = new Vector3()
  private readonly endpointTo = new Vector3()
  private readonly refreshFrom = new Vector3()
  private readonly refreshTo = new Vector3()
  private haveEndpointSnapshot = false

  private releaseConnectors() {
    new Set([
      this.fromConnector !== this.fromNode ? this.fromConnector : undefined,
      this.toConnector !== this.toNode ? this.toConnector : undefined
    ]).forEach(port => {
      port?.removeEventListener(FlowEventType.DRAGGED, this.onConnectorMoved)
      port?.removeEventListener(FlowEventType.EDGE_DELETE, this.onConnectorDeleted)
    })
  }

  addConnector(fromconnector?: string, toconnector?: string, update = true) {
    if (this.disposedByDiagram) return
    const previousFrom = this.fromconnector, previousTo = this.toconnector
    this.releaseConnectors()
    this.fromConnector = this.fromNode?.getConnector(fromconnector)
    this.toConnector = this.toNode?.getConnector(toconnector)
    this.fromconnector = this.fromConnector?.name
    this.toconnector = this.toConnector?.name
    this.parameters.fromconnector = this.fromConnector !== this.fromNode ? fromconnector : undefined
    this.parameters.toconnector = this.toConnector !== this.toNode ? toconnector : undefined
    const current = new Set([
      this.fromConnector !== this.fromNode ? this.fromConnector : undefined,
      this.toConnector !== this.toNode ? this.toConnector : undefined
    ])
    current.forEach(port => {
      port?.addEventListener(FlowEventType.DRAGGED, this.onConnectorMoved)
      port?.addEventListener(FlowEventType.EDGE_DELETE, this.onConnectorDeleted)
    })
    this.diagram.reindexEdgeConnectors(this, previousFrom, previousTo)
    if (update) this.updateVisuals()
  }

  removeConnector() {
    this.addConnector(undefined, undefined)
  }

  private readEndpoints(from: Vector3, to: Vector3) {
    const source = this.fromConnector ?? this.fromNode
    const target = this.toConnector ?? this.toNode
    from.set(0, 0, 0)
    to.set(0, 0, 0)
    if (source) from.copy(this.diagram.getFlowPosition(source))
    if (target) to.copy(this.diagram.getFlowPosition(target))
  }

  /**
   * Refresh automatically routed edges after programmatic parent transforms.
   * Explicit layout points remain authoritative. Returns true when redrawn.
   */
  refreshTransformedEndpoints(): boolean {
    if (this.disposedByDiagram || this.parameters.points) return false
    this.readEndpoints(this.refreshFrom, this.refreshTo)
    if (this.haveEndpointSnapshot
      && this.refreshFrom.distanceToSquared(this.endpointFrom) < 1e-12
      && this.refreshTo.distanceToSquared(this.endpointTo) < 1e-12) return false
    this.updateVisuals()
    return true
  }

  removeArrows() {
    if (this.toArrow) {
      this.remove(this.toArrow)
      this.toArrow = undefined
    }

    if (this.fromArrow) {
      this.remove(this.fromArrow)
      this.fromArrow = undefined
    }
  }

  private arrowLookAt(source: Vector3, target: Vector3) {
    // Calculate the angle to rotate
    return Math.atan2(target.y - source.y, target.x - source.x)
  }

  curvepoints: Array<Vector3> = []

  updateVisuals() {
    if (this.disposedByDiagram) return
    // also used for arrows
    const from = new Vector3()
    const to = new Vector3()
    let path: Path3
    let center: Vector3 | undefined

    // use layout when provided
    if (this.parameters.points) {
      this.haveEndpointSnapshot = false
      const curvepoints: Array<Vector3> = []
      this.parameters.points.forEach(point => {
        curvepoints.push(new Vector3(point.x, -point.y))
      })
      path = new Path3(curvepoints)

      from.copy(curvepoints[0])
      to.copy(curvepoints[curvepoints.length - 1])
    }
    else {
      let fromanchor: AnchorType = 'center'
      let toanchor: AnchorType = 'center'

      this.readEndpoints(from, to)
      this.endpointFrom.copy(from)
      this.endpointTo.copy(to)
      this.haveEndpointSnapshot = true
      if (this.fromConnector?.type === 'flowconnector') fromanchor = (this.fromConnector as ConnectorMesh).anchor
      if (this.toConnector?.type === 'flowconnector') toanchor = (this.toConnector as ConnectorMesh).anchor

      if (fromanchor == 'center' || toanchor == 'center') {
        const xdiff = Math.abs(to.x - from.x)
        const ydiff = Math.abs(to.y - from.y)
        if (xdiff > ydiff) {
          if (from.x < to.x) {
            fromanchor = 'right'
            toanchor = 'left'
          }
          else if (from.x > to.x) {
            fromanchor = 'left'
            toanchor = 'right'
          }
        }
        else {
          if (from.y < to.y) {
            fromanchor = 'top'
            toanchor = 'bottom'
          }
          else if (from.y > to.y) {
            fromanchor = 'bottom'
            toanchor = 'top'
          }
        }
      }

      const edge = new FlowEdgePath3()
      switch (this.linestyle) {
        case 'straight': {
          const result = edge.getStraightPath({ source: from, target: to })
          path = result.path
          center = result.label
        }
          break
        case 'step':
          const result = edge.getSmoothStepPath({ source: from, sourcePosition: fromanchor, target: to, targetPosition: toanchor, borderRadius: this.stepRadius, lineoffset: this.stepOffset })
          path = result.path
          center = result.label
          break
        case 'bezier': {
          const result = edge.getBezierPath({ source: from, sourcePosition: fromanchor, target: to, targetPosition: toanchor, curvature: this.bezierCurvature })
          path = result.path
          center = result.label
        }
          break
        case 'custom': {
          const result = this.getCustomPath({ source: from, sourcePosition: fromanchor, target: to, targetPosition: toanchor })
          path = result.path
          center = result.center
        }
      }
    }

    const curvepoints = path.getPoints(this.divisions)
    // avoid errors if something isn't right
    if (curvepoints.length == 0) return

    this.curvepoints = curvepoints

    const geometry = this.createGeometry(curvepoints, this.thickness)
    if (geometry) {
      this.geometry.dispose()
      this.geometry = geometry
      this.material = this.diagram.getMaterial('geometry', 'edge', this.parameters.material)

    }
    else {
      if (!this.line) {
        this.line = new Line2()
        this.material = this.line.material = this.diagram.getMaterial('line', 'edge', this.parameters.material) as LineMaterial
        this.add(this.line)
      }
      this.line.geometry.dispose()
      this.line.geometry = this.createLine(curvepoints)
      this.line.computeLineDistances()
    }

    if (center && this.label) {
      if (this.label.labelMesh) {
        this.label.labelMesh.position.copy(center)
      }
      this.dispatchEvent<any>({ type: FlowEventType.EDGE_CENTER, center })
    }

    if (this.toArrow) {
      const start = path.getPointAt(0.9)
      const end = path.getPointAt(0.95)
      this.toArrow.position.copy(path.getPointAt(1 - this.toArrow.offset))
      if (this.toConnector) {
        const angle = this.arrowLookAt(start, end)
        this.toArrow.rotate = angle + MathUtils.degToRad(90)
      }
    }
    if (this.fromArrow) {
      const start = path.getPointAt(0.1)
      const end = path.getPointAt(0.05)
      this.fromArrow.position.copy(path.getPointAt(this.fromArrow.offset))
      if (this.fromConnector) {
        const angle = this.arrowLookAt(start, end)
        this.fromArrow.rotate = angle + MathUtils.degToRad(90)
      }
    }
  }

  // overridable
  createLine(curvepoints: Array<Vector3>): LineGeometry {
    const positions: Array<number> = []
    curvepoints.forEach(p => positions.push(p.x, p.y, p.z))
    return new LineGeometry().setPositions(positions)
  }

  createGeometry(curvepoints: Array<Vector3>, thickness: number): BufferGeometry | undefined {
    return undefined
  }

  createArrow(arrow: FlowArrowParameters): FlowArrow {
    return new FlowArrow(this.diagram, arrow)
  }

  getCustomPath({
    source,
    sourcePosition = 'bottom',
    target,
    targetPosition = 'top',
  }: CustomPathParams): { path: Path3, center: Vector3 } {
    console.warn('custom path not implemented')
    return { path: new Path3(), center: new Vector3 }
  }
}


