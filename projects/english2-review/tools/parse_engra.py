# -*- coding: utf-8 -*-
"""parse_engra.py —— 把 eslsoft/engra 的词根 YAML 解析成两份索引

engra 是 MIT 协议的英语词根词缀词典，仓库里 2 233 个 YAML 在 `dict/roots/`。
Windows 上直接 checkout 会失败（有个文件叫 `con.yml`，撞系统保留名），所以走
`git ls-tree` + `git cat-file --batch` 读 blob，不落盘、不 checkout。

产出：
    engra_roots.json   家族树：{root_id: {root, meaning, members[], edges[]}}
    engra_words.json   词条级：{word: {root, root_meaning, mnemonic, meaning, phonetic}}

用法：
    git clone --no-checkout --depth 1 https://github.com/eslsoft/engra.git
    python tools/parse_engra.py --repo ./engra --out "C:/tmp/dictdata"
"""
import argparse, json, os, re, subprocess


def git(repo, args, data=None):
    return subprocess.run(["git", "-C", repo] + args, capture_output=True, input=data).stdout


def parse_nodes(text):
    """解析 name/meaning/mnemonic/phonetic，靠缩进还原层级"""
    nodes, stack = [], []
    for raw in text.splitlines():
        if not raw.strip() or raw.strip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        s = raw.strip()
        if s.startswith("- "):
            s, indent = s[2:], indent + 2
        m = re.match(r"name:\s*(.+)$", s)
        if m:
            node = {"name": m.group(1).strip(), "indent": indent, "children": []}
            while stack and stack[-1][0] >= indent:
                stack.pop()
            if stack:
                stack[-1][1]["children"].append(node)
            stack.append((indent, node))
            nodes.append(node)
            continue
        m = re.match(r"(meaning|mnemonic|phonetic):\s*(.+)$", s)
        if m and stack:
            while stack and stack[-1][0] > indent:
                stack.pop()
            if stack:
                stack[-1][1][m.group(1)] = m.group(2).strip()
    return nodes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    tree = git(a.repo, ["ls-tree", "-r", "HEAD", "dict/roots"]).decode()
    items = [(l.split("\t")[0].split()[2], l.split("\t")[1]) for l in tree.splitlines() if l.strip()]
    if not items:
        raise SystemExit("没读到 dict/roots，确认 clone 时用了 --no-checkout 且分支有该目录")

    req = "\n".join(s for s, _ in items).encode() + b"\n"
    out = git(a.repo, ["cat-file", "--batch"], req)
    pos, blobs = 0, {}
    for sha, path in items:
        nl = out.index(b"\n", pos)
        size = int(out[pos:nl].decode().split()[2])
        blobs[path] = out[nl + 1:nl + 1 + size].decode("utf-8", "replace")
        pos = nl + 1 + size + 1

    roots, words = {}, {}
    for path, text in blobs.items():
        stem = os.path.basename(path).rsplit(".", 1)[0]
        nodes = parse_nodes(text)
        if not nodes:
            continue
        top = nodes[0]
        members, edges = [], []
        for nd in nodes:
            w = nd["name"].lower()
            members.append(w)
            for c in nd["children"]:
                edges.append((w, c["name"].lower()))
            words.setdefault(w, {
                "root": top["name"], "root_meaning": top.get("meaning", ""),
                "mnemonic": nd.get("mnemonic", ""), "meaning": nd.get("meaning", ""),
                "phonetic": nd.get("phonetic", ""),
            })
        roots[stem] = {"root": top["name"], "meaning": top.get("meaning", ""),
                       "members": members, "edges": edges}

    json.dump(roots, open(os.path.join(a.out, "engra_roots.json"), "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(words, open(os.path.join(a.out, "engra_words.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"families {len(roots)} | words {len(words)} | "
          f"with mnemonic {sum(1 for v in words.values() if v['mnemonic'])}")


if __name__ == "__main__":
    main()
