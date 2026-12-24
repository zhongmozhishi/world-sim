import { describe, expect, it } from 'vitest';
import {
  clampOrbitTarget,
  horizontalMove,
  isResetViewKey,
  navigationInput,
  panSpeedForDistance
} from '../web/cameraNavigation.js';

describe('observer camera navigation', () => {
  it('maps WASD and arrow keys to ground-plane movement', () => {
    expect(navigationInput(new Set(['KeyW']))).toEqual({ forward: 1, right: 0, turn: 0 });
    expect(navigationInput(new Set(['KeyS']))).toEqual({ forward: -1, right: 0, turn: 0 });
    expect(navigationInput(new Set(['ArrowUp', 'ArrowRight']))).toEqual({ forward: 1, right: 1, turn: 0 });
    expect(navigationInput(new Set(['KeyA', 'ArrowDown']))).toEqual({ forward: -1, right: -1, turn: 0 });
  });

  it('never doubles speed if both keys for one direction are held', () => {
    expect(navigationInput(new Set(['KeyW', 'ArrowUp']))).toEqual({ forward: 1, right: 0, turn: 0 });
  });

  it('cancels opposing directions and supports Q/E turning', () => {
    expect(navigationInput(new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD']))).toEqual({ forward: 0, right: 0, turn: 0 });
    expect(navigationInput(new Set(['KeyQ']))).toEqual({ forward: 0, right: 0, turn: 1 });
    expect(navigationInput(new Set(['KeyE']))).toEqual({ forward: 0, right: 0, turn: -1 });
    expect(navigationInput(new Set(['KeyQ', 'KeyE']))).toEqual({ forward: 0, right: 0, turn: 0 });
    expect(navigationInput(new Set(['KeyZ', 'Space']))).toEqual({ forward: 0, right: 0, turn: 0 });
  });

  it('moves along the gaze direction projected onto the ground', () => {
    const forward = horizontalMove({ x: 0, z: -1 }, 1, 0);
    expect(forward.x).toBeCloseTo(0);
    expect(forward.z).toBeCloseTo(-1);
    const right = horizontalMove({ x: 0, z: -1 }, 0, 1);
    expect(right.x).toBeCloseTo(1);
    expect(right.z).toBeCloseTo(0);
    const backward = horizontalMove({ x: 0, z: -1 }, -1, 0);
    expect(backward.x).toBeCloseTo(0);
    expect(backward.z).toBeCloseTo(1);
  });

  it('normalizes diagonal movement and ignores camera pitch', () => {
    const look = { x: 1, y: -8, z: 1 };
    const diagonal = horizontalMove(look, 1, 1);
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(1);
    expect(diagonal.x).toBeCloseTo(0);
    expect(diagonal.z).toBeCloseTo(1);
    const forward = horizontalMove(look, 1, 0);
    expect(forward.x).toBeCloseTo(Math.SQRT1_2);
    expect(forward.z).toBeCloseTo(Math.SQRT1_2);
    const straightDown = horizontalMove({ x: 0, y: -1, z: 0 }, 1, 0);
    expect(straightDown.x).toBeCloseTo(0);
    expect(straightDown.z).toBeCloseTo(-1);
    expect(horizontalMove({ x: 0, z: -1 }, 0, 0)).toEqual({ x: 0, z: 0 });
  });

  it('keeps the orbit target inside the world and preserves its height', () => {
    expect(clampOrbitTarget({ x: 100, y: 6, z: -100 }, 64)).toEqual({ x: 60, y: 6, z: -60 });
    expect(clampOrbitTarget({ x: 10, y: 8, z: -12 }, 64)).toEqual({ x: 10, y: 8, z: -12 });
  });

  it('scales pan speed with camera distance and clamps it at both ends', () => {
    expect(panSpeedForDistance(18)).toBe(4);
    expect(panSpeedForDistance(100)).toBeCloseTo(16);
    expect(panSpeedForDistance(423)).toBe(56);
    expect(panSpeedForDistance(1000)).toBe(56);
  });

  it('recognises convenient reset keys', () => {
    expect(isResetViewKey('KeyR')).toBe(true);
    expect(isResetViewKey('Home')).toBe(true);
    expect(isResetViewKey('KeyW')).toBe(false);
  });
});
