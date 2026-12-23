#!/usr/bin/env python3
"""What a clip says (the sounds and their lengths), how a feeling is acted, and the model edited in memory to do both.
Runs without the voice stack (numpy and soundfile are stubbed): `python3 apps/voice-worker/test_say.py`."""
import importlib.util, pathlib, sys, types

for m in ('numpy', 'soundfile'):
    sys.modules.setdefault(m, types.ModuleType(m))
spec = importlib.util.spec_from_file_location('worker', pathlib.Path(__file__).with_name('worker.py'))
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
Timing = lambda phoneme, start, end: types.SimpleNamespace(phoneme=phoneme, start=start, end=end)


def spoken(say):
    """`say` read back the way the client reads it: pairs of (sound, hundredths of a second)."""
    assert len(say) % 2 == 0, say
    return [(say[i], w.TICKS.index(say[i + 1])) for i in range(0, len(say), 2)]


# ---- sounds ----
assert len(set(w.TICKS)) == 64
assert spoken(w.sounds([Timing('m', 0.09, 0.11), Timing('i', 0.11, 0.2), Timing('.', 0.2, 0.5)])) == [('_', 9), ('m', 2), ('i', 9), ('.', 30)]
assert w.sounds([]) == ''
long = spoken(w.sounds([Timing('ː', 0, 1.5)]))                      # longer than one character holds: said again
assert [s for s, _ in long] == ['ː'] * 3 and sum(n for _, n in long) == 150 and max(n for _, n in long) == 63, long
gap = spoken(w.sounds([Timing('a', 0, 0.1), Timing('b', 0.3, 0.4)]))  # a silence between two sounds is written down
assert gap == [('a', 10), ('_', 20), ('b', 10)], gap
lap = spoken(w.sounds([Timing('a', 0, 0.104), Timing('b', 0.096, 0.2)]))  # rounding never makes time run backwards
assert sum(n for _, n in lap) == 20, lap
many = [Timing('a', i * 0.013, (i + 1) * 0.013) for i in range(1000)]     # a thousand short sounds don't drift
assert sum(n for _, n in spoken(w.sounds(many))) == 1300

# ---- breaths ----
for text, want in (('Well... no.', 'Well… no.'), ('What?! Why?!?', 'What? Why?'), ('Wow!!!', 'Wow!'), ('so. . . maybe', 'so… maybe'), ('a, b; c: d.', 'a, b; c: d.'),
                   ('v3.5 at 10:30, ok', 'v3.5 at 10:30, ok'), ('and so on., then', 'and so on, then'), ('hm…', 'hm…'), ('', '')):
    assert w.breaths(text) == want, (text, w.breaths(text))

# ---- acting ----
assert set(w.ACT) == set(w.SPEED), 'every feeling is acted'
assert w.acting('mundane', 1, [])[:2] == (1, 1), 'a plain comment is said as the model says it'
assert w.acting('angry', 1, [], own=False)[:2] == (1, 1), 'someone quoted is read plainly'
strong, mild = w.acting('angry', 1, []), w.acting('angry', 0.1, [])
assert strong[0] > mild[0] > 1 and strong[1] > mild[1] > 1, (strong, mild)
assert w.acting('sad', 1, [])[0] < 1 and w.acting('sad', 1, [])[1] < 1
dry = w.acting('stern', 1, ['sarcasm'])
assert dry[0] < 1 and dry[1] < 1 and w.acting('angry', 1, ['sarcasm']) == strong, 'dry sarcasm is flat; an angry one stays angry'
assert w.acting('who knows', 1, []) == w.acting('mundane', 1, []), 'a feeling we have not met'
for feeling in w.ACT:
    reach, lift, sentence, clause = w.acting(feeling, 1, [])
    assert 0.6 <= reach <= 1.5 and 0.9 <= lift <= 1.1 and 0.1 <= clause + sentence <= 0.6 and clause < sentence, feeling


# ---- the model, opened ----
def fields(b):
    """One level of a protobuf message: [(field number, value)]."""
    out, i = [], 0
    def varint():
        nonlocal i
        x = s = 0
        while True:
            x |= (b[i] & 127) << s
            s, i = s + 7, i + 1
            if b[i - 1] < 128:
                return x
    while i < len(b):
        key = varint()
        n = varint()
        if key & 7 == 2:
            assert i + n <= len(b), 'a length runs past the end'
            out.append((key >> 3, b[i:i + n]))
            i += n
        else:
            assert key & 7 == 0, 'only numbers and bytes are written'
            out.append((key >> 3, n))
    return out


assert w.pb(1, 300) == b'\x08\xac\x02' and w.pb(2, b'x' * 200)[:3] == b'\x12\xc8\x01'
assert w.opened(b'some other model') is None
named = lambda name: w.pb(2, name)
before = w.pb(7, w.pb(1, named(b'/encoder/Clip_output_0')) + w.pb(1, named(w.PITCH)) + w.pb(1, w.pb(1, w.PITCH) + named(b'audio')))
after = w.opened(before)
assert w.opened(before + before) is None, 'two tensors by the same name: leave it alone'
graphs = [v for k, v in fields(after) if k == 7]
assert len(graphs) == 2 and len(after) > len(before)
whole = [f for g in graphs for f in fields(g)]                       # protobuf merges a message given twice
have = {dict(fields(v)).get(1) for k, v in whole if k == 11} | {dict(fields(v)).get(8) for k, v in whole if k == 5}
nodes = [fields(v) for k, v in whole if k == 1]
made = [v for n in nodes for k, v in n if k == 2]
assert len(made) == len(set(made)), 'every tensor is made once'
assert made.count(w.PITCH) == 1 and w.PITCH[:-1] + b'_' in made, 'the shaped pitch goes on under its own name'
assert {b'reach', b'lift'} <= have
for n in nodes[2:]:
    for k, v in n:
        assert k != 1 or v in have or v in made, ('made from nothing', v)
assert [dict(fields(v)).get(1) for k, v in whole if k == 12] == [b'duration']
print('what a clip says: ok')
