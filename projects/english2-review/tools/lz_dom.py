# -*- coding: utf-8 -*-
"""极简 DOM：把 HTML 解析成树，支持按 id / class / tag 查询、取纯文本。
只为了从懒笔记的静态页里抽解析，不求通用。"""
import re
from html.parser import HTMLParser

VOID = {"br", "img", "hr", "input", "meta", "link", "source", "col", "area", "base", "embed", "param", "track", "wbr"}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.children = []
        self.parent = parent

    # ---------- 属性 ----------
    @property
    def cls(self):
        return self.attrs.get("class", "")

    def has_cls(self, name):
        return name in self.cls.split()

    def get(self, k, d=""):
        return self.attrs.get(k, d)

    # ---------- 遍历 ----------
    def walk(self):
        for c in self.children:
            if isinstance(c, Node):
                yield c
                yield from c.walk()

    def find_all(self, tag=None, cls=None, id=None):
        out = []
        for n in self.walk():
            if tag and n.tag != tag:
                continue
            if cls and not n.has_cls(cls):
                continue
            if id and n.get("id") != id:
                continue
            out.append(n)
        return out

    def first(self, tag=None, cls=None, id=None):
        for n in self.walk():
            if tag and n.tag != tag:
                continue
            if cls and not n.has_cls(cls):
                continue
            if id and n.get("id") != id:
                continue
            return n
        return None

    def child(self, tag=None, cls=None):
        for c in self.children:
            if not isinstance(c, Node):
                continue
            if tag and c.tag != tag:
                continue
            if cls and not c.has_cls(cls):
                continue
            return c
        return None

    def children_nodes(self, tag=None, cls=None):
        out = []
        for c in self.children:
            if not isinstance(c, Node):
                continue
            if tag and c.tag != tag:
                continue
            if cls and not c.has_cls(cls):
                continue
            out.append(c)
        return out

    # ---------- 文本 ----------
    def text(self, sep=""):
        buf = []

        def rec(n):
            for c in n.children:
                if isinstance(c, str):
                    buf.append(c)
                elif c.tag in ("br",):
                    buf.append("\n")
                elif c.tag == "u":                       # 完形的空号
                    t = "".join(x for x in c.children if isinstance(x, str)).strip()
                    buf.append("__(" + t + ")__" if t.isdigit() else t)
                else:
                    rec(c)
        rec(self)
        s = "".join(buf)
        s = s.replace("\u00a0", " ").replace("\u200b", "")
        if sep:
            return re.sub(r"[ \t]*\n[ \t]*", "\n", s).strip()
        return re.sub(r"[ \t]{2,}", " ", s).strip()

    def __repr__(self):
        return "<%s %s>" % (self.tag, self.cls)


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, dict(attrs), self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        n = Node(tag, dict(attrs), self.cur)
        self.cur.children.append(n)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        p = self.cur
        while p is not None and p.tag != tag:
            p = p.parent
        if p is not None and p.parent is not None:
            self.cur = p.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def parse(html):
    b = _Builder()
    b.feed(html)
    return b.root


def strip_scripts(html):
    html = re.sub(r"<script[\s\S]*?</script>", "", html)
    html = re.sub(r"<style[\s\S]*?</style>", "", html)
    html = re.sub(r"<!--[\s\S]*?-->", "", html)
    return html
