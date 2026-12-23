// Mulberry32, the deterministic RNG shared with the Python reference engine
// (games/prepared-plant/reference/prng.py). Same state, same sequence, same
// method semantics: shuffle is Fisher–Yates from the end, sample takes the
// first k of a shuffled copy. The state is one uint32, so a room's RNG can be
// stored and restored with `a`.

export class Mulberry32 {
  a: number;

  constructor(seed: number) {
    this.a = seed >>> 0;
  }

  private next(): number {
    this.a = (this.a + 0x6D2B79F5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t = (t ^ ((t + (Math.imul(t ^ (t >>> 7), t | 61) >>> 0)) >>> 0)) >>> 0;
    return (t ^ (t >>> 14)) >>> 0;
  }

  random(): number {
    return this.next() / 4294967296;
  }

  randint(a: number, b: number): number {
    return a + Math.trunc(this.random() * (b - a + 1));
  }

  choice<T>(seq: readonly T[]): T {
    return seq[Math.trunc(this.random() * seq.length)];
  }

  shuffle<T>(x: T[]): void {
    for (let i = x.length - 1; i > 0; i--) {
      const j = Math.trunc(this.random() * (i + 1));
      [x[i], x[j]] = [x[j], x[i]];
    }
  }

  sample<T>(pop: readonly T[], k: number): T[] {
    const c = [...pop];
    this.shuffle(c);
    return c.slice(0, k);
  }
}
