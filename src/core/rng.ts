import { createHash } from 'node:crypto';

/**
 * The only random source of the simulation.
 *
 * K = SHA-256(domain[16] || seed(u64LE) || tick(i64LE) || len(actor)+actor
 *             || len(action)+action || stepNo(u32LE) || attemptNo(u32LE)
 *             || len(drawTag)+drawTag)
 * u = first 8 bytes of K as an unsigned big-endian integer.
 *
 * Callers never keep a stream cursor: changing iteration order cannot move a draw.
 */
export class RandomSource {
  public readonly seed: bigint;

  constructor(seed: number | bigint | string) {
    this.seed = typeof seed === 'bigint' ? seed : BigInt(seed);
  }

  bytes(
    domain: string,
    tick: number,
    actorId: string,
    actionId: string,
    stepNo: number,
    attemptNo: number,
    drawTag: string
  ): Buffer {
    const domainBytes = Buffer.from(domain, 'ascii');
    if (domainBytes.length > 16 || !/^[\x20-\x7e]+$/.test(domain)) {
      throw new Error(`R domain must be 1..16 printable ASCII bytes: ${JSON.stringify(domain)}`);
    }
    if (!Number.isSafeInteger(tick) || tick < 0) throw new Error(`tick must be a non-negative safe integer: ${tick}`);
    if (!Number.isSafeInteger(stepNo) || stepNo < 0 || stepNo > 0xffffffff) throw new Error(`bad stepNo: ${stepNo}`);
    if (!Number.isSafeInteger(attemptNo) || attemptNo < 0 || attemptNo > 0xffffffff) {
      throw new Error(`bad attemptNo: ${attemptNo}`);
    }
    const paddedDomain = Buffer.alloc(16, 0);
    domainBytes.copy(paddedDomain);

    const seedBuf = Buffer.alloc(8);
    seedBuf.writeBigUInt64LE(BigInt.asUintN(64, this.seed));
    const tickBuf = Buffer.alloc(8);
    tickBuf.writeBigInt64LE(BigInt(tick));
    const steps = Buffer.alloc(8);
    steps.writeUInt32LE(stepNo, 0);
    steps.writeUInt32LE(attemptNo, 4);

    const hash = createHash('sha256');
    hash.update(paddedDomain);
    hash.update(seedBuf);
    hash.update(tickBuf);
    for (const s of [actorId, actionId, drawTag]) {
      const str = Buffer.from(s, 'utf8');
      const len = Buffer.alloc(4);
      len.writeUInt32LE(str.length);
      hash.update(len);
      hash.update(str);
    }
    hash.update(steps);
    return hash.digest();
  }

  /** First 8 digest bytes interpreted big-endian (uniform over 0..2^64-1). */
  u64(
    domain: string,
    tick: number,
    actorId: string,
    actionId: string,
    stepNo: number,
    attemptNo: number,
    drawTag: string
  ): bigint {
    return this.bytes(domain, tick, actorId, actionId, stepNo, attemptNo, drawTag).readBigUInt64BE(0);
  }

  /** Exact integer map from 2^64 onto [0, sides) — no modulo bias. */
  die(
    domain: string,
    tick: number,
    actorId: string,
    actionId: string,
    stepNo: number,
    attemptNo: number,
    drawTag: string,
    sides: number
  ): number {
    if (!Number.isInteger(sides) || sides < 1) throw new Error(`bad die sides: ${sides}`);
    return Number((this.u64(domain, tick, actorId, actionId, stepNo, attemptNo, drawTag) * BigInt(sides)) >> 64n);
  }

  /** d20 = 1 + floor(u * 20 / 2^64). */
  d20(
    domain: string,
    tick: number,
    actorId: string,
    actionId: string,
    stepNo: number,
    attemptNo: number,
    drawTag: string
  ): number {
    return 1 + this.die(domain, tick, actorId, actionId, stepNo, attemptNo, drawTag, 20);
  }

  /** 53-bit fraction [0,1) for weights and world generation only, never for d20. */
  unit(
    domain: string,
    tick: number,
    actorId: string,
    actionId: string,
    stepNo: number,
    attemptNo: number,
    drawTag: string
  ): number {
    const u = this.u64(domain, tick, actorId, actionId, stepNo, attemptNo, drawTag);
    return Number(u >> 11n) / 9007199254740992;
  }
}
