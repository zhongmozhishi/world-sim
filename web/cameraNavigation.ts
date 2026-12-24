export interface NavigationInput {
  forward: number;
  right: number;
  turn: number;
}

export interface GroundVector {
  x: number;
  z: number;
}

export interface LookDirection extends GroundVector {
  y?: number;
}

export interface OrbitTarget {
  x: number;
  y: number;
  z: number;
}

/** Radians per second when Q/E turns the viewpoint around its target. */
export const CAMERA_TURN_RATE = 1.25;

/**
 * Turns held keyboard codes into intent. Opposite keys cancel; alternative
 * bindings (WASD and arrow keys) are treated as the same action, not added.
 */
export function navigationInput(keys: ReadonlySet<string>): NavigationInput {
  const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const right = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const turn = Number(keys.has('KeyQ')) - Number(keys.has('KeyE'));
  return { forward, right, turn };
}

/**
 * Moves on the ground plane, in the direction the camera is currently looking.
 * Pitch is discarded by projecting the view vector to x/z; a perfectly vertical
 * gaze falls back to the world's -z direction. Diagonals never exceed unit speed.
 */
export function horizontalMove(lookDirection: LookDirection, forward: number, right: number): GroundVector {
  let forwardX = lookDirection.x;
  let forwardZ = lookDirection.z;
  const length = Math.hypot(forwardX, forwardZ);
  if (length < 1e-6) {
    forwardX = 0;
    forwardZ = -1;
  } else {
    forwardX /= length;
    forwardZ /= length;
  }
  // In three.js, right = forward × up; on x/z that is (-z, x).
  const rightX = -forwardZ;
  const rightZ = forwardX;
  let x = forwardX * forward + rightX * right;
  let z = forwardZ * forward + rightZ * right;
  const magnitude = Math.hypot(x, z);
  if (magnitude > 1) {
    x /= magnitude;
    z /= magnitude;
  }
  return { x, z };
}

/** Keep the orbit focus on the map, with a small margin so it can still be orbited. */
export function clampOrbitTarget<T extends OrbitTarget>(target: T, halfExtent: number, padding = 4): T {
  const limit = Math.max(0, halfExtent - padding);
  return {
    ...target,
    x: Math.min(limit, Math.max(-limit, target.x)),
    z: Math.min(limit, Math.max(-limit, target.z))
  };
}

/** World units per second: precise up close, fast when the camera is pulled far out. */
export function panSpeedForDistance(distance: number): number {
  return Math.min(56, Math.max(4, distance * 0.16));
}

export function isResetViewKey(code: string): boolean {
  return code === 'KeyR' || code === 'Home';
}
