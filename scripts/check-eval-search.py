import re
import subprocess
import sys
from fnmatch import fnmatchcase
from pathlib import Path, PurePosixPath

MESSAGE = (
    "Eval runs must not call Exa or Parallel. "
    "Start Pi with --no-mcp (or --exclude-tools 'mcp__exa__*,mcp__parallel__*'), "
    "and use saved pages instead of live search."
)
EVAL_PREFIXES = ("eval-", "eval_", "evals-", "evals_")
QUOTED = r"""'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*" """.strip()
COMMENT_RE = re.compile(rf"({QUOTED})|(?:^|(?<=[ \t\n\r(\[{{]))(?:#|//)[^\n]*", re.M)
BRACKET_RE = re.compile(rf"{QUOTED}|([\[\]()])")
SHELL_SEP_RE = re.compile(rf"{QUOTED}|(&&|\|\||[;|])")
DISABLE_FLAG_RE = re.compile(r"(?<![\w-])--no-(?:mcp|tools)(?![\w-])")
EXCLUDE_TOOLS_RE = re.compile(
    r"""(?<![\w-])(?:(?P<q1>['"])--exclude-tools=(?P<v1>[^'"]*?)(?P=q1)"""
    r"""|--exclude-tools=(?:(?P<q2>['"])(?P<v2>.*?)(?P=q2)|(?P<v3>[^\s'",)\]]+))"""
    r"""|(?:['"])?--exclude-tools(?:['"])?(?:\s*,\s*|\s+)"""
    r"""(?:(?P<q4>['"])(?P<v4>.*?)(?P=q4)|(?P<v5>[^\s'",)\]]+)))""",
    re.S,
)
ENDPOINT_RE = re.compile(r"(?<![A-Za-z0-9-])(?:mcp|api)\.(?:exa|parallel)\.ai(?![A-Za-z0-9-])", re.I)
MCP_TOOL_RE = re.compile(r"(?<![A-Za-z0-9_])mcp__(?:exa|parallel)__", re.I)
SHELL_PREFIX_RE = re.compile(
    r"^(?:[A-Za-z_]\w*=(?:'[^']*'|\"[^\"]*\"|\S*)|env|exec|command|nohup|time|sudo"
    r"|then|do|else|elif|timeout\s+\S+|nix\s+(?:shell|develop|run)\b.*?(?:--command|-c))(?:\s+|$)"
)
EMBEDDED_CMD_RE = re.compile(
    r"""(?:(?:ba|z|da)?sh\s+[^'"\n]*-c\s+|(?:os\.system|os\.popen|execSync|exec"""
    r"""|subprocess\.(?:run|Popen|call|check_call|check_output))\(\s*)(['"])(.*?)\1"""
)
PI_LIST_RE = re.compile(r"""^\s*(['"])pi\1(?=\s*(?:,|\s|$))""")
PI_TUPLE_RE = re.compile(r"""^\s*(['"])pi\1\s*,""")
PI_ARRAY_RE = re.compile(r"""^\s*(?:(['"])pi\1|pi)(?=\s|$)""")
PI_CMD_RE = re.compile(r"^(?:\S*/)?pi(?=$|\s)(?!\s*(?:[=+*/:,.\[(]|-[ \t]|(?:and|or|in|is)\b))")
PROBES = (("mcp__exa__a", "mcp__exa__z_0"), ("mcp__parallel__a", "mcp__parallel__z_0"))


def is_eval_path(path: str) -> bool:
    if path.startswith("overlays/patches/"):
        return False
    parts = [p.lower() for p in PurePosixPath(path).parts]
    return ".eval." in parts[-1] or any(p in ("eval", "evals") or p.startswith(EVAL_PREFIXES) for p in parts)


def disables_paid_search(snippet: str) -> bool:
    if DISABLE_FLAG_RE.search(snippet):
        return True
    pats = [
        p.strip()
        for m in EXCLUDE_TOOLS_RE.finditer(snippet)
        for k, v in m.groupdict().items() if k[0] == "v" and v is not None
        for p in v.split(",") if p.strip()
    ]
    return all(any(all(fnmatchcase(x, pat) for x in grp) for pat in pats) for grp in PROBES)


def iter_bracket_spans(text: str):
    stack, pairs = [], {"]": "[", ")": "("}
    for m in BRACKET_RE.finditer(text):
        if ch := m.group(1):
            if ch in "[(":
                stack.append((ch, m.start()))
            elif stack and stack[-1][0] == pairs[ch]:
                yield stack.pop() + (m.start(),)


def extract_subshells(line: str) -> list[str]:
    found = re.findall(r"`([^`]+)`", line)
    for m in re.finditer(r"\$\(", line):
        depth, i = 1, m.end()
        while i < len(line) and depth:
            depth, i = depth + (line[i] == "(") - (line[i] == ")"), i + 1
        if depth == 0:
            found.append(line[m.end() : i - 1])
    return found


def check_file(path: str) -> list[int]:
    raw = Path(path).read_bytes()
    if b"\x00" in raw:
        return []
    text = raw.decode("utf-8", errors="replace")
    redacted = EXCLUDE_TOOLS_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)
    bad = {
        n for n, (r, d) in enumerate(zip(text.splitlines(), redacted.splitlines()), 1)
        if ENDPOINT_RE.search(r) or MCP_TOOL_RE.search(d)
    }

    clean = COMMENT_RE.sub(lambda m: m.group(1) or "", text)
    masked = list(clean)
    for ch, start, end in iter_bracket_spans(clean):
        inner, prev = clean[start + 1 : end], clean[start - 1] if start else ""
        if ch == "[":
            m = None if (prev.isalnum() or prev in "_)]") else PI_LIST_RE.match(inner)
        else:
            m = PI_TUPLE_RE.match(inner) or (prev == "=" and PI_ARRAY_RE.match(inner))
        if m:
            if not disables_paid_search(inner):
                bad.add(clean.count("\n", 0, start + 1 + m.end() - 1) + 1)
            masked[start : end + 1] = ["\n" if c == "\n" else " " for c in masked[start : end + 1]]

    joined, buf, start_line = [], [], 1
    for n, line in enumerate("".join(masked).splitlines(), 1):
        start_line = start_line if buf else n
        if re.search(r"(?<!\\)(?:\\\\)*\\\s*$", line):
            buf.append(line.rstrip()[:-1])
        else:
            joined.append((start_line, " ".join([*buf, line])))
            buf = []
    if buf:
        joined.append((start_line, " ".join(buf)))

    for n, line in joined:
        chunks = [line, *extract_subshells(line), *(m.group(2) for m in EMBEDDED_CMD_RE.finditer(line))]
        for chunk in chunks:
            cuts = [0] + [i for m in SHELL_SEP_RE.finditer(chunk) if m.group(1) for i in m.span()] + [len(chunk)]
            for seg in (chunk[cuts[i] : cuts[i + 1]] for i in range(0, len(cuts), 2)):
                s = seg.strip()
                while m := SHELL_PREFIX_RE.match(s):
                    s = s[m.end() :].lstrip()
                if PI_CMD_RE.match(s) and not disables_paid_search(seg):
                    bad.add(n)
    return sorted(bad)


def main() -> int:
    files = subprocess.check_output(["git", "ls-files", "-z"], text=True).split("\0")
    hits = [(p, n) for p in files if p and is_eval_path(p) and Path(p).is_file() for n in check_file(p)]
    for path, lineno in hits:
        print(f"{path}:{lineno}: {MESSAGE}", file=sys.stderr)
    return 1 if hits else 0


if __name__ == "__main__":
    raise SystemExit(main())
