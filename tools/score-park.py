#!/usr/bin/env python3
"""Compose a stereo soundtrack and chapters from the Godot playthrough event logs.

Usage: python3 tools/score-park.py /path/to/takes  (requires NumPy).
No samples, microphone, game profile or external services are used.
"""
import json
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
FPS = 30
# Order, title, key, musical bars before the finish cue, instrument.
CUTS = [
    ("crowd", "人机蛋比赛 · 500 人同场", 60, 16, "pluck"),
    ("ice", "闯关 · 冰晶小路", 65, 5, "mallet"),
    ("hook", "闯关 · 空中钩爪", 62, 2, "pluck"),
    ("beans", "吃豆岛 · DZ-101 与名场面回放", 67, 4, "reed"),
    ("ladder", "按键叠叠乐 · 反重力天梯", 60, 6, "flute"),
    ("workshop", "工坊试玩 · 云端折返跳台", 65, 4, "mallet"),
    ("island", "蛋仔岛屿 · 500 米", 62, 10, "flute"),
    ("duel", "双人对决 · 彩虹海湾", 67, 12, "pluck"),
]
rng = np.random.default_rng(624)
sin, exp, tau = np.sin, np.exp, 2 * np.pi


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def clock(d):
    return np.arange(round(SR * d)) / SR


class Score:
    def __init__(self, frames):
        self.track = np.zeros((frames * (SR // FPS), 2))
        self.fx = np.zeros_like(self.track)
        self.duck = np.ones(len(self.track))

    def mix(self, start, data, volume, pan=0, fx=False):
        i = round(start * SR)
        end = min(i + len(data), len(self.track))
        if end <= max(i, 0):
            return
        out = self.fx if fx else self.track
        out[max(i, 0):end] += (volume * data[max(0, -i):end-i])[:, None] * np.sqrt([1-pan, 1+pan])

    def dip(self, start, duration, level):
        a = max(0, round((start - .05) * SR))
        b = min(len(self.duck), round((start + duration + .17) * SR))
        u = np.arange(a, b) / SR - start
        shape = np.clip(np.minimum(1 + u / .05, 1 + (duration - u) / .17), 0, 1)
        self.duck[a:b] = np.minimum(self.duck[a:b], 1 - (1 - level) * shape)

    def note(self, time, pitch, dur, v, voice="pluck", pan=0, fx=False):
        t = clock(dur)
        w = tau * hz(pitch) * t
        a = .003
        release = max(.012, dur * .12)
        if voice == "bass":
            z = w + .25 * (1-exp(-t * 90))
            y = (sin(z) + .38*sin(2*z) + .16*sin(3*z) * exp(-t*10)) * exp(-t*4.5)
        elif voice == "pluck":
            z = w + .08 * sin(w*2.005) * exp(-t*20)
            y = (sin(z) + .36*sin(z*2)*exp(-t*7) + .19*sin(z*3)*exp(-t*11)) * exp(-t*6)
        elif voice == "mallet":
            y = (sin(w) + .24*sin(w*3.99)*exp(-t*23) + .12*sin(2*w)*exp(-t*9)) * exp(-t*8)
        elif voice == "bell":
            y = (sin(w) + .23*sin(2.01*w)*exp(-t*5) + .13*sin(3.89*w)*exp(-t*21)) * exp(-t*4)
        elif voice in ("flute", "reed"):
            a = .026
            z = w + .27*sin(tau*5.7*t)*np.clip((t-.06)*7, 0, 1) - .50*(1-exp(-t*68))
            y = (sin(z) + (.23 if voice == "reed" else .06)*sin(z*3) + .16*sin(z*2)) * exp(-t*1.6)
            if voice == "reed":
                y = np.tanh(1.25*y)
        else:  # soft off-beat strum
            y = (sin(w) + .5*sin(1.004*w) + .3*sin(2*w)*exp(-t*12)) * exp(-t*10)
        y *= np.minimum(1, t/a) * np.minimum(1, (dur-t)/release)
        self.mix(time, y, v, pan, fx)

    def slide(self, time, lo, hi, dur, v, bend=1, pan=0, wobble=0, fx=True):
        t = clock(dur)
        p = (t/dur)**bend
        w = tau * (lo*t + (hi-lo)*t*p/(bend+1)) + wobble*sin(44*t)
        y = (sin(w) + .22*sin(2*w) + .06*sin(3*w)) * np.sin(np.pi*(t/dur)**.66)**.70
        self.mix(time, y, v, pan, fx)

    def air(self, time, dur, v, pan=0, width=10, fx=True, attack=.17):
        t = clock(dur)
        src = rng.standard_normal(len(t))
        if width < 0:
            y = np.diff(src, prepend=0) / 1.4
        else:
            y = np.convolve(src, np.ones(width)/np.sqrt(width), "same")
        shape = np.minimum(1, t/max(.001, dur*attack)) * exp(-t/dur*3.7)
        self.mix(time, y*shape, v, pan, fx)

    def drums(self, when, beat, bar, quiet, fill):
        swing = .536
        vol = .78 if quiet else 1
        for half in range(8):
            point = half//2 + (swing if half%2 else 0)
            t = when + point*beat + rng.uniform(-.006, .006)
            if not quiet or half%2:
                self.air(t, .072 if half != 7 else .14, (.012 if half%2 else .006)*vol,
                         .32, -1, False, .025)
        for k in ([0, 2.55] if quiet else [0, 1.55, 2, 3.55] if bar%4 == 2 else [0, 2, 2.55]):
            t = clock(.27)
            kick = sin(tau*(54*t + 1.35*(1-exp(-t*69)))) * exp(-t*17) * np.minimum(1, t/.002)
            self.mix(when+k*beat, kick, .178*vol)
        for k in ([1, 3] if not fill else [1, 2.54, 3, 3.32, 3.64]):
            at = when+k*beat
            self.air(at, .147, .041*vol, -.16, 3, False, .03)
            self.slide(at, 242, 129, .08, .062*vol, .36, -.13, 0, False)
            if not quiet:
                self.air(at+.017, .09, .019, .18, 2, False, .04)
        if bar%4 == 0 and not quiet:
            self.air(when, .53, .012, -.39, -1, False, .027)

    def groove(self, at, end, key, bars, lead, index):
        beat = (end-at)/(4*bars)
        # I, vi, IV, V7 with two bridges. Chord tones are voiced in close position.
        chords = [(0, [0, 4, 7, 9]), (-3, [0, 4, 9, 12]), (5, [0, 5, 9, 12]),
                  (-5, [-1, 2, 5, 7]), (2, [0, 2, 5, 9]), (4, [-1, 4, 7, 11])]
        progression = [0, 1, 2, 3, 0, 5, 4, 3, 2, 5, 1, 4, 0, 1, 2, 3]
        # Half-beat positions, index into the current voicing, length, in beats.
        phrases = [
            [(0, 1, .37), (1, 2, .33), (2, 3, .76), (5, 2, .39), (6, 1, .45)],
            [(1, 2, .36), (2, 1, .38), (3, 0, .64), (5, 1, .28), (6, 2, .77)],
            [(0, 0, .54), (2, 1, .32), (3, 2, .34), (4, 3, 1.1), (7, 2, .31)],
            [(0, 2, .55), (2, 3, .39), (3, 2, .41), (4, 1, .71)],
            [(0, 3, .71), (2, 2, .34), (3, 1, .77), (6, 0, .32), (7, 1, .27)],
            [(0, 1, .71), (3, 0, .36), (4, 2, .69), (6, 1, .48)],
            [(0, 3, .27), (1, 3, .2), (2, 2, .74), (5, 0, .52), (7, 1, .26)],
            [(0, 2, .99), (3, 1, .47), (4, 0, .61), (6, 2, .28)],
        ]
        for b in range(bars):
            down = at + b*4*beat
            chord = 3 if b == bars-1 else progression[b]
            root, tones = chords[chord]
            quiet = lead == "flute" or (index == 0 and b in (6, 7, 8))
            voice = lead if (b//4)%2 == 0 else ("mallet" if lead != "mallet" else "flute")
            self.drums(down, beat, b, quiet, b == bars-1 or b%8 == 7)
            for k, jump, vol in [(0, 0, .118), (1.52, 12, .067), (2, 7, .094), (3.55, 12, .063)]:
                if k == 1.52 and (b%2 or quiet):
                    continue
                self.note(down+beat*k, key+root-24+jump, beat*(.42 if jump == 12 else .88), vol, "bass")
            for k in ([.55, 1.54, 3.0] if quiet else [.55, 1.54, 2.55, 3.54]):
                for j, step in enumerate(tones[:3]):
                    self.note(down+beat*k+j*.011, key+step, beat*.52, .027, "strum", (-1)**j*.51)
            if b % 8 == 5 and index in (0, 6, 7):
                # Leave one bar to hear the passing obstacles or rushing air.
                continue
            notes = phrases[(b + 2*index) % len(phrases)]
            for k, j, length in notes:
                if k > 5 and b == bars-1:
                    continue
                onset = down+(k*.5+(.045 if k%2 else 0))*beat+rng.uniform(-.009, .009)
                pitch = key+tones[j]+(0 if voice in ("reed", "flute") or key >= 65 else 12)
                self.note(onset, pitch, length*beat+.03, (.06 if voice=="reed" else .075)*rng.uniform(.9, 1.1), voice, -.13)
                if j >= 2 and k < 5 and b%2 == 0:
                    self.note(onset+beat*.78, pitch, .27, .014, "mallet", .55)

    def fanfare(self, at, key, large):
        self.dip(at, .74, .48)
        for j, step in enumerate([0, 4, 7, 12] + ([14, 16, 19, 24] if large else [])):
            self.note(at+.093*j, key+step, .59, .10, "bell", -.26+.075*j, True)
        for j, step in enumerate([0, 7, 12, 16]):
            self.note(at+.29+j*.015, key+step-12, .52, .057, "reed", .23, True)
        if large:
            for step in (0, 4, 7, 12):
                self.note(at+.93, key+step, .96, .052, "flute", .13, True)
            self.note(at+.92, key-24, .85, .145, "bass", 0, True)
            self.air(at+.90, .92, .019, -.34, -1)

    def effect(self, at, key, event, n, name):
        pan = rng.uniform(-.42, .42)
        if event == "tick":
            note = key + (19 if n == 3 else 7)
            self.note(at, note, .45 if n==3 else .23, .13, "bell", 0, True)
            if n == 3:
                self.slide(at, 358, 808, .24, .114)
                self.air(at, .69, .049, -.2, 6)
        elif event in ("roll", "zip", "jet", "lift"):
            dur = {"roll":.48, "zip":.65, "jet":1.38, "lift":1.23}[event]
            self.air(at, dur, .046, -.28, 19, True, .32)
            self.air(at+.09, dur, .034, .38, 50, True, .29)
            if event == "roll":
                for j in range(6):
                    self.slide(at+j*.062, 113+16*j, 58+10*j, .06, .060, .3, pan)
            else:
                self.slide(at, 120, 450 if event=="zip" else 710, dur*.64, .05, 1.53)
                if event == "lift":
                    for j, step in enumerate([0, 4, 7, 12, 16, 19, 24]):
                        self.note(at+j*.15, key+step, .26, .064, "bell", .38*(-1)**j, True)
        elif event in ("push", "bump"):
            self.slide(at, 385 if event=="push" else 188, 55, .125, .133, .23, pan)
            self.air(at, .13, .058, pan, 4, True, .014)
            if event == "push":
                self.slide(at+.043, 380, 720, .112, .072, 1.9, -pan, .8)
        elif event == "jump":
            self.slide(at, 208, 552, .176, .088, .65, pan*.4, .84)
            self.air(at, .11, .029, -.15, 17)
        elif event == "flag":
            self.note(at, key+12, .24, .064, "mallet", pan, True)
            self.note(at+.087, key+19, .28, .047, "bell", pan, True)
        elif event in ("bean", "item"):
            base = key+12 if event=="item" else key+7
            for j, step in enumerate([0, 7, 12] if n < 100 else [0, 2, 4, 7, 12, 16]):
                self.note(at+.057*j, base+step, .33, .071, "bell", pan, True)
        elif event == "hook":
            self.slide(at, 196, 925, .17, .107, .66)
            for j in range(10):
                self.slide(at+.21+.039*j, 548+j*39, 223, .029, .054, .68, pan)
            self.air(at+.17, .88, .054, -.17, 15)
        elif event in ("oops", "fall", "crack"):
            self.dip(at, .81, .15)
            if event == "crack":
                for j in range(12):
                    self.air(at+.018*j, .069, .058, (-1)**j*.53, j%6+1, True, .01)
                    self.note(at+.031*j, int(rng.integers(70,94)), .098, .047, "mallet", pan, True)
            if event == "fall":
                self.air(at, .53, .064, pan, 25)
            self.slide(at+.04, 655, 155, .35, .095, 1.7, -.05, .7)
            self.slide(at+.39, 202, 97, .47, .118, .6, .05, 1.88)
        elif event == "replay":
            self.slide(at, 260, 1350, .14, .069)
            self.slide(at+.16, 1300, 320, .17, .079)
        elif event in ("finish", "summit"):
            self.fanfare(at, key, name in ("crowd", "duel", "island", "beans"))

    def write(self, path):
        # A short asymmetric room sound. Leave the attacks centered.
        mix = self.track*self.duck[:, None]+self.fx
        for length, amount in ((.066, .113), (.119, .079), (.208, .047)):
            delay = int(length*SR)
            mix[delay:] += mix[:-delay, ::-1]*amount
        sound = .92*np.tanh(mix*1.91)
        sound[-SR//3:] *= np.linspace(1, 0, SR//3)[:, None]
        with wave.open(str(path), "wb") as wav:
            wav.setparams((2, 2, SR, len(sound), "NONE", "not compressed"))
            wav.writeframes((sound*32767).astype("<i2").tobytes())


def main(folder):
    logs = [json.loads((folder/(name+".json")).read_text(encoding="utf-8")) for name, *_ in CUTS]
    total = sum(info["frames"] for info in logs)
    score = Score(total)
    meta = [";FFMETADATA1", "title=蛋仔游乐园 · 全模式实玩"]
    frame = 0
    for index, ((name, title, key, bars, lead), info) in enumerate(zip(CUTS, logs)):
        assert name == info["name"]
        start = frame/FPS
        stop = (frame+info["frames"])/FPS
        events = info["events"]
        entry = start+next((e["f"] for e in events if e["kind"]=="tick" and e["n"]==3), 0)/FPS
        finish = start+next(e["f"] for e in events if e["kind"] in ("finish", "summit"))/FPS
        if entry > start:
            for j in range(14):
                score.air(start+j*.2, .103, .015+.002*j, .25*(-1)**j, 4, False, .02)
                if j%5 == 0:
                    score.note(start+j*.2, key-12, .29, .096, "bass")
            score.air(entry-.67, .85, .04, .1, 4, False, .54)
        elif start > 0:
            score.air(start-.09, .32, .038, -.27, 15)
        score.groove(entry, finish, key, bars, lead, index)
        for ev in events:
            at = start+ev["f"]/FPS
            score.effect(at, key, ev["kind"], ev["n"], name)
            if ev["kind"] == "replay":
                score.groove(at, stop, key, 2, "mallet", 1)
                score.slide(at+2.27, 588, 128, .29, .104, 1.3, -.1, 1.6)
                score.note(at+3.03, key+19, .35, .097, "bell", .1, True)
        if name == "island":
            for j in range(5):
                score.air(start+6.75+2.72*j, 3.34, .014, (-1)**j*.43, 45, True, .35)
        print(f"{start:6.2f} - {stop:6.2f}  {title}  {round(240*bars/(finish-entry))} BPM")
        meta.extend(["[CHAPTER]", "TIMEBASE=1/30", f"START={frame}", f"END={frame+info['frames']}", "title="+title])
        frame += info["frames"]
    score.write(folder/"score.wav")
    (folder/"chapters.txt").write_text("\n".join(meta)+"\n", encoding="utf-8")
    print(total, "frames", total/FPS, "seconds")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
