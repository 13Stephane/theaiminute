"""Deterministic RNG shared by the Python reference engine and the TypeScript port (mulberry32)."""
class Mulberry32:
    def __init__(self, seed):
        self.a = seed & 0xFFFFFFFF
    def _next(self):
        self.a = (self.a + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return (t ^ (t >> 14)) & 0xFFFFFFFF
    def random(self):
        return self._next() / 4294967296.0
    def randint(self, a, b):
        return a + int(self.random() * (b - a + 1))
    def choice(self, seq):
        return seq[int(self.random() * len(seq))]
    def shuffle(self, x):
        for i in range(len(x) - 1, 0, -1):
            j = int(self.random() * (i + 1))
            x[i], x[j] = x[j], x[i]
    def sample(self, pop, k):
        c = list(pop); self.shuffle(c); return c[:k]
