# -*- coding: utf-8 -*-
"""批量抓懒笔记（english-exam.lazynote.cn）考研英语二的每套卷 → 结构化 JSON。

产出：
  _build/lazynote/<paperId>.json     每套卷 {paperId, sections: {secSlug: {title, paras, candidates, questions}}}
  _build/lazynote/_index.json        {papers: [...], builtAt}

用法：
  python fetch_lazynote.py                # 抓全部目标卷（默认 2016-2026 英语二）
  python fetch_lazynote.py 2025 2024      # 只抓指定年份
  python fetch_lazynote.py --force        # 忽略缓存重新抓
"""
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "_build", "lazynote")
CACHE = r"C:\tmp\lz_sec_cache"
BASE = "https://english-exam.lazynote.cn"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

sys.path.insert(0, HERE)
from lz_extract import extract  # noqa

YEARS = [str(y) for y in range(2016, 2027)]


def slug_of(year):
    return year if int(year) <= 2009 else "%s-english-two" % year


def get(url, force=False, cache_name=None):
    os.makedirs(CACHE, exist_ok=True)
    name = cache_name or re.sub(r"[^a-zA-Z0-9._-]+", "_", url.split("//", 1)[1])
    path = os.path.join(CACHE, name)
    if os.path.exists(path) and not force and os.path.getsize(path) > 5000:
        return open(path, encoding="utf-8").read()
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "zh-CN,zh;q=0.9",
            })
            with urllib.request.urlopen(req, timeout=60) as r:
                html = r.read().decode("utf-8", "replace")
            if len(html) < 5000:
                raise RuntimeError("页面太短 %d" % len(html))
            with open(path, "w", encoding="utf-8") as f:
                f.write(html)
            return html
        except Exception as e:            # noqa
            last = e
            time.sleep(1.2 * (attempt + 1))
    raise RuntimeError("%s 抓取失败：%s" % (url, last))


def list_sections(slug, force=False):
    html = get("%s/kaoyan/paper/%s/" % (BASE, slug), force, cache_name="paper_%s.html" % slug)
    secs = sorted(set(re.findall(r"/kaoyan/sections/%s/([a-z0-9\-]+)/" % re.escape(slug), html)))
    return secs


def fetch_paper(year, force=False):
    slug = slug_of(year)
    secs = list_sections(slug, force)
    out = {"paperId": "%s-english-two" % year, "slug": slug, "sections": {}}
    for sec in secs:
        try:
            html = get("%s/kaoyan/sections/%s/%s/" % (BASE, slug, sec), force,
                       cache_name="sec_%s__%s.html" % (slug, sec))
            d = extract(html)
            d["slug"] = sec
            out["sections"][sec] = d
            print("  %-10s %-18s paras=%-3d q=%-3d cand=%d"
                  % (year, sec, len(d["paras"]), len(d["questions"]), len(d.get("candidates") or [])))
        except Exception as e:            # noqa
            print("  ! %s %s %s" % (year, sec, e))
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    years = args or YEARS
    os.makedirs(OUT, exist_ok=True)
    index = {"papers": [], "builtAt": time.strftime("%Y-%m-%dT%H:%M:%S")}
    for y in years:
        print("== %s" % y)
        d = fetch_paper(y, force)
        p = os.path.join(OUT, "%s-english-two.json" % y)
        with open(p, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False)
        n = sum(len(s["questions"]) for s in d["sections"].values())
        print("  -> %s  sections=%d questions=%d  %.0fKB"
              % (os.path.basename(p), len(d["sections"]), n, os.path.getsize(p) / 1024))
        index["papers"].append({"paperId": d["paperId"], "sections": list(d["sections"].keys()),
                                "questions": n, "file": os.path.basename(p)})
    with open(os.path.join(OUT, "_index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    print("完成", len(index["papers"]), "套")


if __name__ == "__main__":
    main()
