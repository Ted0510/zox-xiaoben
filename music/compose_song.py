"""客户的歌 · 轻柔钢琴版（背景音乐，存在感低）
旋律：客户提供的主歌简谱（1=D 指法，/ = 半拍）
和弦：客户提供的吉他谱（Capo 4 → 整首升 4 个半音，跟原曲同调）
用法：python3 compose_song.py out.wav
"""
import numpy as np, wave, sys

SR = 32000
BPM = 84                 # 慢一点、放松
TRANSPOSE = 4            # Capo 4
BEAT = 60 / BPM

def hz(m): return 440 * 2 ** ((m + TRANSPOSE - 69) / 12)

def piano(m, dur, vel):
    """简单的钢琴音色：几个泛音 + 敲击后慢慢衰减，高音衰减更快。"""
    f = hz(m); n = int((dur + 1.2) * SR); t = np.arange(n) / SR
    decay = 1.6 + (m - 60) * 0.05
    sig = np.zeros(n)
    for k, a in enumerate([1, .45, .22, .12, .06], 1):
        if f * k > SR / 2.2: break
        sig += a * np.sin(2 * np.pi * f * k * t * (1 + .0004 * k * k)) * np.exp(-t * decay * (1 + .6 * (k - 1)))
    sig += .15 * np.sin(2 * np.pi * f * 1.002 * t) * np.exp(-t * decay)           # 轻微和声感
    att = np.minimum(1, t / .004)
    rel = np.ones(n); off = int(dur * SR)
    if off < n: rel[off:] = np.exp(-(t[off:] - t[off]) * 6)                       # 放开踏板
    return sig * att * rel * vel

CH = {'D': (38, [62, 66, 69]), 'Dsus2': (38, [62, 64, 69]), 'Asus4': (45, [57, 62, 64]), 'A': (45, [57, 61, 64]),
      'Bm7': (47, [59, 62, 66, 69]), 'G': (43, [55, 59, 62]), 'Gsus2': (43, [55, 57, 62]), 'Gm': (43, [55, 58, 62]),
      'Em': (40, [55, 59, 64])}

S4, S5, S6, S7, S2, S1h = 67, 69, 71, 73, 64, 74      # 简谱 4 5 6 7 低2 高1
M = [[(S4,.5),(S4,.5),(S4,.5),(S5,.5),(S6,.5),(S6,1.5)],
     [(S4,.5),(S7,1),(S6,.5),(S5,.5),(S4,.5),(S4,.5),(S5,.5)],
     [(S4,.5),(S4,.5),(S7,1),(S6,.5),(S5,.5),(S4,1)],
     [(S7,1),(S6,.5),(S5,.5),(S4,.5),(S2,1.5)]]
M_END = [(S7,1),(S6,.5),(S5,.5),(S4,.5),(S5,.5),(S1h,1)]
VERSE = M + M[:3] + [M_END]
PRE = [[(71,2),(67,2)], [(69,2),(66,2)], [(69,2),(64,2)], [(67,2),(62,2)], [(69,4)], [(73,2),(76,2)]]
REST = lambda n: [[(-1, 4)]] * n

V_CH = [['D'], ['Asus4'], ['Bm7'], ['G'], ['D'], ['Asus4'], ['Bm7'], ['G', 'Gsus2']]
PRE_CH = [['Em'], ['Bm7'], ['A'], ['G'], ['Asus4'], ['A']]
INTRO_CH = [['Dsus2'], ['Asus4'], ['Bm7'], ['G']]
INST_CH = [['D'], ['Asus4'], ['Bm7'], ['G', 'Gm', 'Gsus2']]

# (右手旋律, 和弦, 段落)  —— 不加鼓，只有钢琴
SECTIONS = [(REST(4), INTRO_CH, 'intro'), (VERSE, V_CH, 'verse'), (PRE, PRE_CH, 'pre'),
            (VERSE, V_CH, 'chorus'), (REST(4), INST_CH, 'inst'), (VERSE, V_CH, 'verse_hi'),
            (PRE, PRE_CH, 'pre'), (VERSE, V_CH, 'chorus')]

bar_n = int(round(4 * BEAT * SR))
nbars = sum(len(c) for _, c, _ in SECTIONS)
total, tail = bar_n * nbars, int(3 * SR)
mix = np.zeros(total + tail)

def put(st, sig):
    e = min(st + len(sig), len(mix)); mix[st:e] += sig[:e - st]

bar = 0
for mel, chs, part in SECTIONS:
    for b in range(len(chs)):
        bs = bar * bar_n; bar += 1
        # 右手旋律（轻轻弹）
        pos = 0.
        for m, beats in mel[b]:
            if m >= 0:
                st = bs + int(pos * BEAT * SR)
                up = 12 if part == 'verse_hi' else 0
                v = {'verse': .28, 'verse_hi': .2, 'chorus': .32, 'pre': .22}.get(part, .25)
                put(st, piano(m + up, beats * BEAT, v))
                if part == 'chorus':          # 副歌加下方三度，比较饱满
                    put(st, piano(m - (3 if m % 12 in (11, 4, 6) else 4), beats * BEAT, v * .45))
            pos += beats
        # 左手：分解和弦（仿吉他前奏的指法）
        seg = 4 / len(chs[b])
        for ci, cn in enumerate(chs[b]):
            root, tri = CH[cn]; cs = bs + int(ci * seg * BEAT * SR)
            put(cs, piano(root, seg * BEAT, .22))
            pat = [None, tri[0], tri[1], tri[-1], tri[1], tri[2], tri[0], tri[1]]
            lv = .13 if part in ('intro', 'inst') else .09
            for i in range(int(seg * 2)):
                if pat[i] is not None:
                    put(cs + int(i * BEAT / 2 * SR), piano(pat[i] - 12 + (12 if part in ('intro', 'inst') else 0), BEAT, lv))

# 空间感：两次短回音模拟房间
for d, g in ((.11, .22), (.23, .12)):
    k = int(d * SR); mix[k:] += mix[:-k] * g
loop = mix[:total].copy(); loop[:tail] += mix[total:total + tail]   # 尾巴叠回开头 → 无缝循环
loop = loop / np.max(np.abs(loop)) * .6
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((loop * 32767).astype(np.int16).tobytes())
print(f"{len(loop) / SR:.1f}s, {nbars} bars @ {BPM} BPM, +{TRANSPOSE} semitones")
