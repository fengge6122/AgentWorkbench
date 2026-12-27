# -*- coding: utf-8 -*-
"""senses_util.py —— 义项种子的小工具（seed 与 build 共用）"""


def S(label, land, path, trig, note=""):
    """构造一个义项。

    label 必须是 exam_sentences.json 里出现过的义项标签；给 list 表示多个别名共用一条义项。
    """
    if isinstance(label, (list, tuple)):
        labels = [str(x).strip() for x in label if str(x).strip()]
    else:
        labels = [str(label).strip()]
    return {
        "label": labels,
        "land": land.strip(),
        "path": path.strip(),
        "trig": [str(x) for x in trig if str(x).strip()],
        "note": (note or "").strip(),
    }
