import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Ellipsoid,
  IntersectionTests,
  Math as CesiumMath,
  Matrix3,
  PerspectiveFrustum,
  Quaternion,
  Ray,
  Viewer,
} from 'cesium'

// Google Earth-style navigation, replacing Cesium's own controller. Cesium's
// orbit can swing past straight down, which flips the heading. Here heading and
// tilt are tracked explicitly, and every gesture solves for the camera position
// that keeps the grabbed point under the cursor. Near the ground, panning holds
// the heading. From far out, the globe turns freely like a ball in the hand.

const ELLIPSOID = Ellipsoid.WGS84
const EARTH_RADIUS = ELLIPSOID.maximumRadius

const MIN_HEIGHT_ABOVE_TERRAIN = 80
const MIN_DISTANCE = 80
const MAX_HEIGHT = 60_000_000
const ORBIT_RADIANS_PER_PIXEL = CesiumMath.toRadians(0.3)
const WHEEL_ZOOM = 0.002
const DRAG_ZOOM = 0.008
const KEY_PAN_PIXELS_PER_SECOND = 500
const KEY_ORBIT_PIXELS_PER_SECOND = 200
const KEY_ZOOM_PER_SECOND = 1.5
const ZOOM_EASE_SECONDS = 0.09
const VIEW_ANIMATION_SECONDS = 0.7
const SPIN_GLIDE_SECONDS = 0.4
const MAX_SPIN_SPEED = CesiumMath.toRadians(180)
// Above this height the view is of a globe rather than a landscape
const GLOBE_HEIGHT = 500_000
const POLAR_LATITUDE = CesiumMath.toRadians(75)

interface Point {
  x: number
  y: number
}

/** A camera pose with no roll. Tilt is 0 looking straight down, 90° at level. */
interface Pose {
  position: Cartesian3
  heading: number
  tilt: number
}

/** A ground point and where on screen it should stay. */
interface Anchor {
  ground: Cartesian3
  cursor: Point
}

type Gesture = 'pan' | 'orbit' | 'look' | 'zoom'

export interface CameraControls {
  resetNorth: () => void
  resetTilt: () => void
  destroy: () => void
}

function add(a: Cartesian3, b: Cartesian3, scale = 1): Cartesian3 {
  return new Cartesian3(a.x + b.x * scale, a.y + b.y * scale, a.z + b.z * scale)
}

function localAxes(position: Cartesian3) {
  const up = ELLIPSOID.geodeticSurfaceNormal(position, new Cartesian3())
  const east = new Cartesian3(-up.y, up.x, 0)
  if (Cartesian3.magnitude(east) < 1e-9) east.y = 1
  Cartesian3.normalize(east, east)
  return { east, north: Cartesian3.cross(up, east, new Cartesian3()), up }
}

function heightOf(position: Cartesian3): number {
  return Cartographic.fromCartesian(position)?.height ?? 0
}

/** 0 up to where the view becomes a globe, rising to 1 from far away. */
function farness(height: number): number {
  return CesiumMath.clamp(Math.log(height / GLOBE_HEIGHT) / Math.log(20), 0, 1)
}

/**
 * Most tilt allowed at a height. Near the ground that is almost level. Further
 * out it shrinks with the angle to the horizon, so the globe stays in view.
 */
function maxTilt(height: number): number {
  const horizon = Math.asin(EARTH_RADIUS / (EARTH_RADIUS + Math.max(height, 0)))
  return horizon * CesiumMath.lerp(0.985, 0.6, farness(height))
}

/** Tilt for a drag, scaled so the full range takes a similar distance at any height. */
function tiltPerPixel(height: number): number {
  return (ORBIT_RADIANS_PER_PIXEL * maxTilt(height)) / CesiumMath.PI_OVER_TWO
}

function isGlobe(position: Cartesian3): boolean {
  return heightOf(position) > GLOBE_HEIGHT
}

/** How squarely a point must be viewed to be held under the cursor. */
function minFacing(height: number): number {
  return height > GLOBE_HEIGHT ? CesiumMath.lerp(0.15, 0.5, farness(height)) : 0.03
}

function angleBetween(from: number, to: number): number {
  return CesiumMath.negativePiToPi(to - from)
}

export function createCameraControls(viewer: Viewer): CameraControls {
  const { scene, camera, canvas } = viewer
  scene.screenSpaceCameraController.enableInputs = false
  scene.screenSpaceCameraController.enableCollisionDetection = false

  let pose = readCamera()
  let appliedPosition = Cartesian3.clone(camera.position)
  let appliedDirection = Cartesian3.clone(camera.direction)

  function readCamera(): Pose {
    return {
      position: Cartesian3.clone(camera.positionWC),
      heading: camera.heading,
      tilt: camera.pitch + CesiumMath.PI_OVER_TWO,
    }
  }

  /** Pick up moves made elsewhere, such as flying to a search result. */
  function sync() {
    if (
      !Cartesian3.equals(camera.position, appliedPosition) ||
      !Cartesian3.equals(camera.direction, appliedDirection)
    ) {
      pose = readCamera()
    }
  }

  function apply(next: Pose) {
    pose = { ...next, heading: CesiumMath.zeroToTwoPi(next.heading) }
    const minHeight = groundHeight(pose.position) + MIN_HEIGHT_ABOVE_TERRAIN
    if (heightOf(pose.position) < minHeight) pose.position = atHeight(pose.position, minHeight)
    camera.setView({
      destination: pose.position,
      orientation: {
        heading: pose.heading,
        pitch: pose.tilt - CesiumMath.PI_OVER_TWO,
        roll: 0,
      },
    })
    appliedPosition = Cartesian3.clone(camera.position)
    appliedDirection = Cartesian3.clone(camera.direction)
  }

  function groundHeight(position: Cartesian3): number {
    const carto = Cartographic.fromCartesian(position)
    const height = (carto && scene.globe.getHeight(carto)) ?? 0
    // Terrain near the poles sometimes reads thousands of meters off, so ignore impossible heights
    return height > -1_000 && height < 10_000 ? height : 0
  }

  function atHeight(position: Cartesian3, height: number): Cartesian3 {
    const { longitude, latitude } = Cartographic.fromCartesian(position)
    return Cartesian3.fromRadians(longitude, latitude, height)
  }

  // --- Geometry ---

  function radiansPerPixel(): number {
    const { fovy } = camera.frustum as PerspectiveFrustum
    return (2 * Math.tan((fovy ?? 1) / 2)) / canvas.clientHeight
  }

  function rayDirection({ position, heading, tilt }: Pose, cursor: Point): Cartesian3 {
    const { east, north, up } = localAxes(position)
    const sinH = Math.sin(heading)
    const cosH = Math.cos(heading)
    const scale = radiansPerPixel()
    const x = (cursor.x - canvas.clientWidth / 2) * scale
    const y = (canvas.clientHeight / 2 - cursor.y) * scale
    // Components along local right, forward (horizontal) and up
    const forward = Math.sin(tilt) + y * Math.cos(tilt)
    const upward = -Math.cos(tilt) + y * Math.sin(tilt)
    const direction = Cartesian3.multiplyByScalar(east, x * cosH + forward * sinH, new Cartesian3())
    const result = add(add(direction, north, forward * cosH - x * sinH), up, upward)
    return Cartesian3.normalize(result, result)
  }

  /** How squarely a point is viewed: 1 is from directly above, 0 is edge-on. */
  function facing(from: Cartesian3, ground: Cartesian3): number {
    const toCamera = Cartesian3.subtract(from, ground, new Cartesian3())
    Cartesian3.normalize(toCamera, toCamera)
    return Cartesian3.dot(toCamera, ELLIPSOID.geodeticSurfaceNormal(ground, new Cartesian3()))
  }

  /** Whether a point is too near the edge of the globe to be held under the cursor. */
  function outOfReach(position: Cartesian3, ground: Cartesian3): boolean {
    return facing(position, ground) < minFacing(heightOf(position))
  }

  function pickGround(cursor: Point): Cartesian3 | null {
    const ray = new Ray(pose.position, rayDirection(pose, cursor))
    // Terrain is too coarse from far out to pick accurately
    let ground = isGlobe(pose.position) ? undefined : scene.globe.pick(ray, scene)
    if (!ground) {
      const hit = IntersectionTests.rayEllipsoid(ray, ELLIPSOID)
      if (hit) ground = Ray.getPoint(ray, hit.start)
    }
    return ground ?? null
  }

  function anchorAt(cursor: Point): Anchor | null {
    const ground = pickGround(cursor)
    return ground && !outOfReach(pose.position, ground) ? { ground, cursor } : null
  }

  function screenCenter(): Point {
    return { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
  }

  /**
   * Position with the given heading and tilt that sees the anchor under its
   * cursor from `distance` away. Newton's method, because the local axes that
   * heading and tilt are measured from turn as the camera moves over the globe.
   */
  function solveOrbit(start: Pose, anchor: Anchor, distance: number): Pose | null {
    const error = (position: Cartesian3) => {
      const seen = add(position, rayDirection({ ...start, position }, anchor.cursor), distance)
      return Cartesian3.subtract(anchor.ground, seen, seen)
    }
    const axes = [Cartesian3.UNIT_X, Cartesian3.UNIT_Y, Cartesian3.UNIT_Z]
    const step = Math.max(1, distance * 1e-5)
    let position = start.position
    for (let i = 0; i < 12; i++) {
      const e = error(position)
      if (Cartesian3.magnitude(e) < distance * 1e-7 + 0.001) return { ...start, position }
      const [a, b, c] = axes.map((axis) => {
        const change = Cartesian3.subtract(e, error(add(position, axis, step)), new Cartesian3())
        return Cartesian3.divideByScalar(change, step, change)
      })
      const jacobian = new Matrix3(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z)
      if (Math.abs(Matrix3.determinant(jacobian)) < 1e-6) return null
      const inverse = Matrix3.inverse(jacobian, new Matrix3())
      position = add(position, Matrix3.multiplyByVector(inverse, e, new Cartesian3()))
    }
    return null
  }

  /** Carry the camera around the center of the earth, turning the view with it. */
  function rotateAround(start: Pose, axis: Cartesian3, angle: number): Pose {
    const rotation = Matrix3.fromQuaternion(Quaternion.fromAxisAngle(axis, angle))
    const rotate = (v: Cartesian3) => Matrix3.multiplyByVector(rotation, v, new Cartesian3())
    const position = atHeight(rotate(start.position), heightOf(start.position))
    const before = localAxes(start.position)
    const forward = Cartesian3.multiplyByScalar(
      before.east,
      Math.sin(start.heading),
      new Cartesian3(),
    )
    return {
      ...start,
      position,
      heading: headingOf(position, rotate(add(forward, before.north, Math.cos(start.heading)))),
    }
  }

  function headingOf(position: Cartesian3, forward: Cartesian3): number {
    const { east, north } = localAxes(position)
    return Math.atan2(Cartesian3.dot(forward, east), Cartesian3.dot(forward, north))
  }

  /** Carry the camera so that the point it sees at `from` becomes `to`. */
  function rotateBetween(start: Pose, from: Cartesian3, to: Cartesian3): Pose {
    const axis = Cartesian3.cross(from, to, new Cartesian3())
    const angle = Cartesian3.angleBetween(from, to)
    if (angle < 1e-10 || Cartesian3.magnitude(axis) === 0) return start
    return rotateAround(start, axis, angle)
  }

  /**
   * The point on the globe under the cursor. Toward the edge a pixel covers ever
   * more ground, so from there outward the surface is unrolled at a steady rate.
   * That lets a drag turn the globe smoothly over its edge and beyond.
   */
  function globePoint(from: Pose, cursor: Point): { point: Cartesian3; onEdge: boolean } {
    const distance = Cartesian3.magnitude(from.position)
    const radius = Cartesian3.magnitude(
      ELLIPSOID.scaleToGeodeticSurface(from.position, new Cartesian3()),
    )
    const up = Cartesian3.divideByScalar(from.position, distance, new Cartesian3())
    const direction = rayDirection(from, cursor)
    const cosine = -Cartesian3.dot(direction, up)
    const side = add(direction, up, cosine)
    const sine = Cartesian3.magnitude(side)
    if (sine > 0) Cartesian3.divideByScalar(side, sine, side)
    const angle = Math.atan2(sine, cosine)

    const edgeFacing = minFacing(heightOf(from.position))
    const edge = Math.asin((radius * Math.sqrt(1 - edgeFacing * edgeFacing)) / distance)
    const onEdge = angle > edge
    const inner = Math.min(angle, edge)
    let turn = Math.asin((distance * Math.sin(inner)) / radius) - inner
    if (onEdge) {
      turn += (angle - edge) * ((distance * Math.cos(edge)) / (radius * edgeFacing) - 1)
    }
    const point = Cartesian3.multiplyByScalar(up, radius * Math.cos(turn), new Cartesian3())
    return { point: add(point, side, radius * Math.sin(turn)), onEdge }
  }

  /** Turn the globe until the anchor is under its cursor. */
  function spinTo(start: Pose, { ground, cursor }: Anchor): Pose {
    let next = start
    // Repeats absorb the slight flattening of the earth
    for (let i = 0; i < 6; i++) {
      const { point } = globePoint(next, cursor)
      if (Cartesian3.angleBetween(point, ground) < 1e-8) break
      next = rotateBetween(next, point, ground)
    }
    return next
  }

  /**
   * Swing around a ground point as if it were the top of the globe, so it works
   * the same everywhere, poles included.
   */
  function orbitGlobe(start: Pose, turn: number, tilt: number, ground: Cartesian3): Pose {
    const distance = Cartesian3.distance(start.position, ground)
    const radius = Cartesian3.magnitude(ground)
    // Straight down differs slightly between the ground and high above it. Use the
    // camera's, so that zero tilt looks exactly at the ground point.
    let normal = localAxes(ground).up
    for (let i = 0; i < 4; i++) normal = localAxes(add(ground, normal, distance)).up
    const { east, north } = localAxes(start.position)
    const right = add(
      Cartesian3.multiplyByScalar(east, Math.cos(start.heading), new Cartesian3()),
      north,
      -Math.sin(start.heading),
    )
    const ahead = Cartesian3.normalize(Cartesian3.cross(normal, right, right), new Cartesian3())
    const aside = Cartesian3.cross(ahead, normal, new Cartesian3())
    const forward = add(
      Cartesian3.multiplyByScalar(ahead, Math.cos(turn), new Cartesian3()),
      aside,
      Math.sin(turn),
    )

    let next = start
    let lean = tilt
    // Repeats absorb the slight flattening of the earth
    for (let i = 0; i < 4; i++) {
      const offset = distance * Math.sin(lean)
      const rise = distance * Math.cos(lean) + Math.sqrt(radius * radius - offset * offset)
      const around = Math.asin(offset / radius)
      const position = add(
        add(ground, normal, rise * Math.cos(around) - radius),
        forward,
        -rise * Math.sin(around),
      )
      const { up } = localAxes(position)
      const toGround = Cartesian3.subtract(ground, position, new Cartesian3())
      const seen = Cartesian3.angleBetween(toGround, Cartesian3.negate(up, new Cartesian3()))
      const level = Cartesian3.cross(up, Cartesian3.cross(forward, normal, new Cartesian3()), up)
      next = { position, heading: headingOf(position, level), tilt }
      if (Math.abs(seen - tilt) < 1e-9) break
      lean = Math.max(0, lean + tilt - seen)
    }
    return next
  }

  /** Move at a constant height until the anchor is under its cursor. */
  function solvePan(start: Pose, anchor: Anchor): Pose | null {
    const radius = Cartesian3.magnitude(anchor.ground)
    const height = heightOf(start.position)
    const seenFrom = (position: Cartesian3, heading: number) => {
      const direction = rayDirection({ ...start, position, heading }, anchor.cursor)
      const along = Cartesian3.dot(position, direction)
      const discriminant = along * along - Cartesian3.magnitudeSquared(position) + radius * radius
      const distance = -along - Math.sqrt(discriminant)
      return distance > 0 ? add(position, direction, distance) : null
    }

    const first = seenFrom(start.position, start.heading)
    if (!first) return null
    const direct = rotateBetween(start, first, anchor.ground)
    const directMove = Cartesian3.distance(start.position, direct.position)

    // Hold the heading, which keeps north up while dragging
    const { east, north } = localAxes(anchor.ground)
    const error = (position: Cartesian3) => {
      const seen = seenFrom(position, start.heading)
      if (!seen) return null
      const offset = Cartesian3.subtract(anchor.ground, seen, seen)
      return new Cartesian2(Cartesian3.dot(offset, east), Cartesian3.dot(offset, north))
    }
    const tolerance = 0.001 + Cartesian3.distance(start.position, anchor.ground) * 1e-7
    let position = direct.position
    for (let i = 0; i < 10; i++) {
      const e = error(position)
      if (!e) break
      if (Cartesian2.magnitude(e) < tolerance) {
        if (Cartesian3.distance(start.position, position) > directMove * 3 + 1) break
        return { ...start, position }
      }
      const axes = localAxes(position)
      const step = Math.max(1, height * 1e-5)
      const a = error(atHeight(add(position, axes.east, step), height))
      const b = error(atHeight(add(position, axes.north, step), height))
      if (!a || !b) break
      const ax = (e.x - a.x) / step
      const ay = (e.y - a.y) / step
      const bx = (e.x - b.x) / step
      const by = (e.y - b.y) / step
      const determinant = ax * by - bx * ay
      if (Math.abs(determinant) < 1e-6) break
      const moveEast = (e.x * by - bx * e.y) / determinant
      const moveNorth = (ax * e.y - e.x * ay) / determinant
      position = atHeight(add(add(position, axes.east, moveEast), axes.north, moveNorth), height)
    }

    // Over a pole no position keeps the heading, so let it turn. Elsewhere this
    // only happens near the horizon.
    const { latitude } = Cartographic.fromCartesian(direct.position)
    return Math.abs(latitude) < POLAR_LATITUDE ? null : direct
  }

  // --- Moves ---

  /** Pan at a steady rate, for when there is no ground to hold on to. */
  function panByPixels(dx: number, dy: number) {
    const height = heightOf(pose.position)
    const center = pickGround(screenCenter())
    const horizon = Math.sqrt(height * (2 * EARTH_RADIUS + height))
    const distance = Math.min(
      center ? Cartesian3.distance(pose.position, center) : horizon,
      Math.max(height - groundHeight(pose.position), MIN_HEIGHT_ABOVE_TERRAIN) * 5,
    )
    const meters = radiansPerPixel() * distance
    const { east, north } = localAxes(pose.position)
    const sinH = Math.sin(pose.heading)
    const cosH = Math.cos(pose.heading)
    const right = -dx * meters
    const forward = dy * meters
    const eastward = right * cosH + forward * sinH
    const northward = forward * cosH - right * sinH

    const surface = ELLIPSOID.scaleToGeodeticSurface(pose.position, new Cartesian3())
    const target = add(add(surface, east, eastward), north, northward)
    const next = rotateBetween(pose, surface, target)
    const { latitude } = Cartographic.fromCartesian(next.position)
    const free = isGlobe(pose.position) || Math.abs(latitude) > POLAR_LATITUDE
    apply(free ? next : { ...next, heading: pose.heading })
  }

  function panAnchor(cursor: Point): Anchor | null {
    if (!isGlobe(pose.position)) return anchorAt(cursor)
    return { ground: globePoint(pose, cursor).point, cursor }
  }

  function panTo(cursor: Point, dx: number, dy: number) {
    if (anchor && isGlobe(pose.position)) {
      apply(spinTo(pose, { ...anchor, cursor }))
      return
    }
    if (anchor) {
      const next = solvePan(pose, { ...anchor, cursor })
      if (next && !outOfReach(next.position, anchor.ground)) {
        apply(next)
        return
      }
    }
    panByPixels(dx, dy)
    anchor = panAnchor(cursor)
  }

  /** Turn by an angle, and to a tilt, around a ground point. */
  function orbitBy(turn: number, tilt: number, around: Anchor | null) {
    const limit = Math.max(maxTilt(heightOf(pose.position)), pose.tilt)
    const turned = {
      ...pose,
      heading: pose.heading + turn,
      tilt: CesiumMath.clamp(tilt, 0, limit),
    }
    if (around && isGlobe(pose.position)) {
      apply(orbitGlobe(pose, turn, turned.tilt, around.ground))
      return
    }
    if (!around) {
      apply(turned)
      return
    }
    const distance = Cartesian3.distance(pose.position, around.ground)
    const clear = (p: Pose | null) =>
      p &&
      heightOf(p.position) >=
        Math.min(
          groundHeight(p.position) + MIN_HEIGHT_ABOVE_TERRAIN,
          heightOf(pose.position) - 0.01,
        )
    const next = solveOrbit(turned, around, distance)
    if (next && clear(next)) {
      apply(next)
      return
    }
    // Stop tilting at the ground, but keep turning
    const level = solveOrbit({ ...turned, tilt: pose.tilt }, around, distance)
    if (level && clear(level)) apply(level)
  }

  function orbitAnchor(cursor: Point): Anchor | null {
    // Turning a distant globe around its edge would swing it out of view
    if (!isGlobe(pose.position)) {
      const under = anchorAt(cursor)
      if (under) return under
    }
    const center = screenCenter()
    const ground = pickGround(center)
    return ground && { ground, cursor: center }
  }

  /** Scale the distance to the anchor. Returns false once it can't be held. */
  function zoomBy(scale: number, around: Anchor | null, turn = 0, tilt = pose.tilt): boolean {
    const height = heightOf(pose.position)
    if (scale > 1) scale = Math.min(scale, Math.max(1, MAX_HEIGHT / height))
    const start = { ...pose, heading: pose.heading + turn, tilt }
    if (isGlobe(pose.position)) {
      const nextHeight = Math.min(height * scale, MAX_HEIGHT)
      const turned = around ? rotateAround(pose, around.ground, -turn) : start
      const next = {
        ...turned,
        position: atHeight(turned.position, nextHeight),
        tilt: Math.min(tilt, maxTilt(nextHeight)),
      }
      const held = around !== null && !globePoint(next, around.cursor).onEdge
      apply(held ? spinTo(next, around) : next)
      return held
    }
    if (around) {
      const distance = Cartesian3.distance(pose.position, around.ground)
      const target = Math.max(distance * scale, Math.min(distance, MIN_DISTANCE))
      let next = solveOrbit(start, around, target)
      if (next && scale > 1) {
        const limit = maxTilt(heightOf(next.position))
        if (next.tilt > limit) next = solveOrbit({ ...start, tilt: limit }, around, target)
      }
      if (next && !outOfReach(next.position, around.ground)) {
        apply(next)
        return true
      }
    }
    const ground = groundHeight(pose.position)
    const nextHeight = Math.min(ground + (height - ground) * scale, MAX_HEIGHT)
    apply({
      ...start,
      position: atHeight(pose.position, nextHeight),
      tilt: scale > 1 ? Math.min(tilt, maxTilt(nextHeight)) : tilt,
    })
    return false
  }

  /** Google Earth's right-drag zoom levels out from space and tilts near the ground. */
  function automaticTilt(scale: number): number {
    const height = heightOf(pose.position) - groundHeight(pose.position)
    const nearness = CesiumMath.clamp(Math.log(20_000 / height) / Math.log(20_000 / 300), 0, 1)
    const target = nearness * CesiumMath.toRadians(60)
    const amount = Math.min(1, 2 * Math.abs(Math.log(scale)))
    const change = (target - pose.tilt) * amount
    return pose.tilt + (scale < 1 ? Math.max(change, 0) : Math.min(change, 0))
  }

  // --- Input ---

  const pointers = new Map<number, Point>()
  const keys = new Set<string>()
  let gesture: Gesture | null = null
  let anchor: Anchor | null = null
  let samples: { x: number; y: number; time: number }[] = []
  let glide: { cursor: Point; vx: number; vy: number } | null = null
  let spin: { axis: Cartesian3; speed: number; slowest: number } | null = null
  let pinch: {
    mode: 'undecided' | 'pinch' | 'tilt'
    start: [Point, Point]
    center: Point
    spread: number
    angle: number
  } | null = null
  let zoomLeft = 0
  let zoomCursor: Point | null = null
  let zoomAnchor: Anchor | null = null
  let turning: {
    from: Pose
    heading: number | null
    tilt: number
    around: Anchor | null
    elapsed: number
  } | null = null

  function stopMotion() {
    camera.cancelFlight()
    sync()
    glide = null
    spin = null
    turning = null
    zoomLeft = 0
    zoomAnchor = null
  }

  function toCanvas(event: MouseEvent): Point {
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function measurePinch() {
    const [a, b] = [...pointers.values()]
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      spread: Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    }
  }

  function begin(cursor: Point, next: Gesture, time: number) {
    gesture = next
    if (next === 'orbit') anchor = orbitAnchor(cursor)
    else if (next === 'pan') anchor = panAnchor(cursor)
    else anchor = next === 'zoom' ? anchorAt(cursor) : null
    samples = [{ ...cursor, time }]
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && pointers.size > 0) return
    stopMotion()
    const cursor = toCanvas(event)
    pointers.set(event.pointerId, cursor)
    canvas.setPointerCapture(event.pointerId)
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      gesture = null
      pinch = { mode: 'undecided', start: [a, b], ...measurePinch() }
      anchor = anchorAt(pinch.center)
      return
    }
    if (pointers.size > 2) return
    if (event.button === 1) {
      event.preventDefault()
      begin(cursor, 'orbit', event.timeStamp)
    } else if (event.button === 2) begin(cursor, 'zoom', event.timeStamp)
    else if (event.shiftKey) begin(cursor, 'orbit', event.timeStamp)
    else if (event.ctrlKey || event.metaKey) begin(cursor, 'look', event.timeStamp)
    else begin(cursor, 'pan', event.timeStamp)
  }

  function onPointerMove(event: PointerEvent) {
    const cursor = toCanvas(event)
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    pointers.set(event.pointerId, cursor)
    sync()
    if (pinch && pointers.size === 2) {
      onPinchMove()
      return
    }
    const dx = cursor.x - previous.x
    const dy = cursor.y - previous.y
    if (!gesture || (dx === 0 && dy === 0)) return

    if (gesture === 'pan') {
      panTo(cursor, dx, dy)
      const time = event.timeStamp
      samples = [...samples.filter((s) => time - s.time < 100), { ...cursor, time }]
    } else if (gesture === 'orbit') {
      orbitBy(
        dx * ORBIT_RADIANS_PER_PIXEL,
        pose.tilt - dy * tiltPerPixel(heightOf(pose.position)),
        anchor,
      )
    } else if (gesture === 'look') {
      const limit = Math.min(maxTilt(heightOf(pose.position)) + CesiumMath.toRadians(60), 2.6)
      apply({
        ...pose,
        heading: pose.heading - dx * radiansPerPixel(),
        tilt: CesiumMath.clamp(pose.tilt + dy * radiansPerPixel(), 0, limit),
      })
    } else {
      const scale = Math.exp(-dy * DRAG_ZOOM)
      if (!zoomBy(scale, anchor, 0, automaticTilt(scale))) anchor = null
    }
  }

  function onPinchMove() {
    if (!pinch) return
    const now = measurePinch()
    if (pinch.mode === 'undecided') {
      const moves = [...pointers.values()].map((p, i) => ({
        x: p.x - pinch!.start[i].x,
        y: p.y - pinch!.start[i].y,
      }))
      // The fingers report separately, so wait until both have moved
      const distances = moves.map((m) => Math.hypot(m.x, m.y))
      if (Math.min(...distances) < 8 && Math.max(...distances) < 24) return
      const together =
        moves[0].y * moves[1].y > 0 &&
        moves.every((m) => Math.abs(m.y) > Math.abs(m.x) * 1.5) &&
        Math.abs(moves[0].y - moves[1].y) < 16
      pinch.mode = together ? 'tilt' : 'pinch'
      if (together) anchor = orbitAnchor(now.center)
    }
    if (pinch.mode === 'tilt') {
      const dy = now.center.y - pinch.center.y
      orbitBy(0, pose.tilt - dy * tiltPerPixel(heightOf(pose.position)), anchor)
    } else {
      if (anchor) anchor = { ...anchor, cursor: now.center }
      const held = zoomBy(pinch.spread / now.spread, anchor, angleBetween(now.angle, pinch.angle))
      if (!held) anchor = anchorAt(now.center)
    }
    Object.assign(pinch, now)
  }

  function onPointerUp(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return
    if (pinch) {
      pinch = null
      // Carry on panning with the finger that is still down
      const [remaining] = pointers.values()
      if (remaining) begin(remaining, 'pan', event.timeStamp)
      return
    }
    if (gesture === 'pan' && event.type === 'pointerup') {
      const last = samples[samples.length - 1]
      const first = samples[0]
      const seconds = (last.time - first.time) / 1000
      if (seconds > 0.01 && event.timeStamp - last.time < 50) {
        const vx = (last.x - first.x) / seconds
        const vy = (last.y - first.y) / seconds
        if (Math.hypot(vx, vy) > 60 && isGlobe(pose.position)) {
          // Keep turning about one axis, as a ball would
          const from = globePoint(pose, last).point
          const to = globePoint(pose, first).point
          const speed = Math.min(Cartesian3.angleBetween(from, to) / seconds, MAX_SPIN_SPEED)
          const axis = Cartesian3.cross(from, to, new Cartesian3())
          if (speed > 0) spin = { axis, speed, slowest: speed * 0.01 }
        } else if (Math.hypot(vx, vy) > 60) glide = { cursor: { x: last.x, y: last.y }, vx, vy }
      }
    }
    gesture = null
    if (!glide) anchor = null
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault()
    camera.cancelFlight()
    sync()
    glide = null
    spin = null
    turning = null
    const cursor = toCanvas(event)
    // Browsers report Shift+wheel as horizontal scrolling
    const delta = (event.deltaY || event.deltaX) * [1, 33, 400][event.deltaMode]
    if (event.shiftKey) {
      const change = (delta / 5) * tiltPerPixel(heightOf(pose.position))
      orbitBy(0, pose.tilt - change, orbitAnchor(cursor))
      return
    }
    // Trackpad pinches arrive as small Ctrl+wheel steps
    startZoom(delta * (event.ctrlKey && Math.abs(delta) < 50 ? WHEEL_ZOOM * 5 : WHEEL_ZOOM), cursor)
  }

  function startZoom(amount: number, cursor: Point) {
    if (!zoomCursor || Math.hypot(cursor.x - zoomCursor.x, cursor.y - zoomCursor.y) > 2) {
      zoomAnchor = null
    }
    if (amount * zoomLeft < 0) zoomLeft = 0
    zoomCursor = cursor
    zoomLeft = CesiumMath.clamp(zoomLeft + amount, -3, 3)
  }

  function onDoubleClick(event: MouseEvent) {
    stopMotion()
    startZoom(-Math.LN2, toCanvas(event))
  }

  /** Animate to a tilt, and to a heading unless it is null. */
  function turnTo(heading: number | null, tilt: number) {
    stopMotion()
    turning = { from: pose, heading, tilt, around: orbitAnchor(screenCenter()), elapsed: 0 }
  }

  const MOVEMENT_KEYS = [
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'PageUp',
    'PageDown',
    '+',
    '=',
    '-',
    '_',
  ]

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (target.closest?.('input, textarea, select, [contenteditable]')) return
    if (event.ctrlKey || event.metaKey) return
    if (MOVEMENT_KEYS.includes(event.key)) {
      event.preventDefault()
      if (!event.repeat && keys.size === 0) stopMotion()
      keys.add(event.key)
      slow = event.altKey
      shift = event.shiftKey
    } else if (event.key === 'Shift') shift = true
    else if (event.key === 'n') turnTo(0, pose.tilt)
    else if (event.key === 'u') turnTo(null, 0)
    else if (event.key === 'r') turnTo(0, 0)
    else if (event.key === ' ' && !target.closest?.('button, a')) {
      event.preventDefault()
      stopMotion()
    }
  }

  let slow = false
  let shift = false

  function onKeyUp(event: KeyboardEvent) {
    if (event.key === 'Shift') shift = false
    if (event.key === 'Alt') slow = false
    // Shift changes which character + and - report, so release both
    if ('+=-_'.includes(event.key)) for (const key of '+=-_') keys.delete(key)
    keys.delete(event.key)
  }

  function onBlur() {
    keys.clear()
    shift = false
    slow = false
  }

  function moveWithKeys(dt: number) {
    const held = (...names: string[]) => (names.some((name) => keys.has(name)) ? 1 : 0)
    const x = held('ArrowRight') - held('ArrowLeft')
    const y = held('ArrowDown') - held('ArrowUp')
    const zoom = held('-', '_', 'PageDown') - held('+', '=', 'PageUp')
    const amount = dt * (slow ? 0.2 : 1)
    if (shift && (x || y)) {
      const pixels = KEY_ORBIT_PIXELS_PER_SECOND * amount
      orbitBy(
        x * pixels * ORBIT_RADIANS_PER_PIXEL,
        pose.tilt - y * pixels * tiltPerPixel(heightOf(pose.position)),
        orbitAnchor(screenCenter()),
      )
    } else if (x || y) {
      const pixels = KEY_PAN_PIXELS_PER_SECOND * amount
      panByPixels(-x * pixels, -y * pixels)
    }
    if (zoom) zoomBy(Math.exp(zoom * KEY_ZOOM_PER_SECOND * amount), anchorAt(screenCenter()))
  }

  // --- Animation ---

  let lastFrame = performance.now()

  function onFrame() {
    const now = performance.now()
    const dt = Math.min((now - lastFrame) / 1000, 0.1)
    lastFrame = now
    sync()

    if (keys.size > 0) moveWithKeys(dt)

    if (turning) {
      turning.elapsed += dt
      const { from, heading, tilt, around, elapsed } = turning
      const t = Math.min(elapsed / VIEW_ANIMATION_SECONDS, 1)
      const eased = t * t * (3 - 2 * t)
      const wanted =
        heading === null ? null : from.heading + angleBetween(from.heading, heading) * eased
      orbitBy(
        wanted === null ? 0 : angleBetween(pose.heading, wanted),
        CesiumMath.lerp(from.tilt, tilt, eased),
        around,
      )
      // Turning around a distant point changes the heading by slightly less or more
      for (let i = 0; i < 5 && wanted !== null; i++) {
        const left = angleBetween(pose.heading, wanted)
        if (Math.abs(left) < 1e-6) break
        orbitBy(left, pose.tilt, around)
      }
      if (t === 1) turning = null
    }

    if (zoomLeft !== 0 && zoomCursor) {
      let step = zoomLeft * (1 - Math.exp(-dt / ZOOM_EASE_SECONDS))
      if (Math.abs(zoomLeft) < 0.002) step = zoomLeft
      zoomLeft -= step
      zoomAnchor ??= anchorAt(zoomCursor)
      if (!zoomBy(Math.exp(step), zoomAnchor)) zoomAnchor = null
    }

    if (glide) {
      const dx = glide.vx * dt
      const dy = glide.vy * dt
      glide.cursor = { x: glide.cursor.x + dx, y: glide.cursor.y + dy }
      panTo(glide.cursor, dx, dy)
      const decay = Math.exp(-dt / 0.35)
      glide.vx *= decay
      glide.vy *= decay
      if (Math.hypot(glide.vx, glide.vy) < 8) glide = null
    }

    if (spin) {
      apply(rotateAround(pose, spin.axis, spin.speed * dt))
      spin.speed *= Math.exp(-dt / SPIN_GLIDE_SECONDS)
      if (spin.speed < spin.slowest) spin = null
    }

    // Terrain loads gradually, so ground can appear above the camera
    const minHeight = groundHeight(pose.position) + MIN_HEIGHT_ABOVE_TERRAIN
    if (heightOf(pose.position) < minHeight - 0.01) apply(pose)
  }

  const preventDefault = (event: Event) => event.preventDefault()
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('dblclick', onDoubleClick)
  canvas.addEventListener('contextmenu', preventDefault)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  const removeFrameListener = scene.preUpdate.addEventListener(onFrame)

  return {
    resetNorth: () => turnTo(0, pose.tilt),
    resetTilt: () => turnTo(null, 0),
    destroy() {
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('dblclick', onDoubleClick)
      canvas.removeEventListener('contextmenu', preventDefault)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      removeFrameListener()
    },
  }
}
