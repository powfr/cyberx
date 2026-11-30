#!/usr/bin/env python3
"""Convertit des listes de filtres (EasyList, EasyPrivacy, Liste FR…) en règles de blocage WebKit
(WKContentRuleList) pour CyberX iPhone.

Usage : make_blocklist.py DOSSIER_SORTIE liste1.txt [liste2.txt …]

Ne garde que les règles que WebKit sait appliquer correctement :
- blocage réseau « ||domaine^ » (avec $third-party, types de ressources, domain=…),
- blocage par morceau d'adresse simple (« /ads/banner. »),
- exceptions « @@||domaine^ »,
- masquage d'éléments « ##sélecteur » (génériques et propres à un site).
Le reste (filtres étendus, scriptlets, redirections…) est ignoré.
"""
import json
import re
import sys
from pathlib import Path

MAX_RULES_PER_FILE = 45000  # WebKit accepte jusqu'à 150 000 règles par liste ; plus petit = compilation plus rapide

TYPES = {
    "script": "script",
    "image": "image",
    "stylesheet": "style-sheet",
    "xmlhttprequest": "raw",
    "ping": "raw",
    "websocket": "raw",
    "other": "raw",
    "font": "font",
    "media": "media",
    "subdocument": "document",
    "popup": "popup",
}
IGNORED_OPTS = {"match-case", "important", "all", "1p", "3p", "first-party", "third-party", "~third-party", "~first-party"}
UNSUPPORTED = ("redirect", "removeparam", "csp", "rewrite", "replace", "header", "permissions", "urltransform",
               "denyallow", "to=", "method", "badfilter", "generichide", "elemhide", "specifichide", "genericblock",
               "document", "doc", "popunder", "app", "network", "jsonprune", "uritransform")
try:  # Vérification des sélecteurs CSS (un seul invalide ferait rejeter toute la liste par WebKit)
    import soupsieve
except ImportError:
    soupsieve = None


def valid_selector(sel):
    if soupsieve is None:
        return True
    try:
        soupsieve.compile(sel)
        return True
    except Exception:
        return False


DOMAIN_RE = re.compile(r"^[a-z0-9.-]+$")
SIMPLE_PATH_RE = re.compile(r"^[A-Za-z0-9_./=?&%-]+$")


def domain_regex(domain):
    return r"^[^:]+://+([^:/]+\.)?" + re.escape(domain).replace(r"\-", "-") + r"[:/?]"


def parse_options(opts):
    """Renvoie (trigger_extra, ok)."""
    trigger = {}
    rtypes, neg_types = [], []
    for o in filter(None, opts.split(",")):
        o = o.strip().lower()
        if o in ("third-party", "3p"):
            trigger["load-type"] = ["third-party"]
        elif o in ("~third-party", "first-party", "1p"):
            trigger["load-type"] = ["first-party"]
        elif o.startswith("domain="):
            doms = o[len("domain="):].split("|")
            pos = [d for d in doms if not d.startswith("~")]
            neg = [d[1:] for d in doms if d.startswith("~")]
            if pos and neg:
                return None, False
            if not all(DOMAIN_RE.match(d) for d in pos + neg):
                return None, False
            if pos:
                trigger["if-domain"] = ["*" + d for d in pos]
            if neg:
                trigger["unless-domain"] = ["*" + d for d in neg]
        elif o in TYPES:
            rtypes.append(TYPES[o])
        elif o.startswith("~") and o[1:] in TYPES:
            neg_types.append(TYPES[o[1:]])
        elif o in IGNORED_OPTS:
            continue
        else:
            return None, False
    if neg_types and not rtypes:
        rtypes = [t for t in sorted(set(TYPES.values())) if t not in neg_types and t != "popup"]
    if rtypes:
        trigger["resource-type"] = sorted(set(rtypes))
    return trigger, True


def network_rule(line):
    exception = line.startswith("@@")
    if exception:
        line = line[2:]
    pattern, _, opts = line.partition("$")
    if any(u in opts.lower() for u in UNSUPPORTED):
        return None, exception
    extra, ok = parse_options(opts)
    if not ok:
        return None, exception
    if pattern.startswith("||") and pattern.endswith("^"):
        domain = pattern[2:-1].lower()
        if not DOMAIN_RE.match(domain) or "." not in domain:
            return None, exception
        url_filter = domain_regex(domain)
    elif pattern.startswith("||") and "^" not in pattern[2:-1] and "*" not in pattern:
        # ||domaine.tld/chemin
        body = pattern[2:].rstrip("^|")
        host, _, path = body.partition("/")
        if not DOMAIN_RE.match(host.lower()) or not path or not SIMPLE_PATH_RE.match(path):
            return None, exception
        url_filter = r"^[^:]+://+([^:/]+\.)?" + re.escape(host.lower()) + "/" + re.escape(path)
    elif not exception and SIMPLE_PATH_RE.match(pattern) and len(pattern) >= 6 and not pattern.startswith("|"):
        url_filter = re.escape(pattern)
    else:
        return None, exception
    # WebKit n'accepte que peu d'échappements : on retire ceux qui sont inutiles hors crochets.
    for esc in ("/", "=", "&", "%", "-", "_", "~", "#", ":", "!", ","):
        url_filter = url_filter.replace("\\" + esc, esc)
    rule = {"trigger": {"url-filter": url_filter, **extra},
            "action": {"type": "ignore-previous-rules" if exception else "block"}}
    return rule, exception


EXTENDED = (":has(", ":-abp-", ":xpath(", ":style(", ":remove(", ":upward(", ":matches-", ":min-text-length",
            ":watch-attr", ":contains(", ":has-text(", ":if(", ":nth-ancestor", ":others(", ":matches-path")


def cosmetic(line, generic, specific):
    if "#@#" in line or "#?#" in line or "#$#" in line or "#%#" in line or "$$" in line:
        return
    domains, _, selector = line.partition("##")
    selector = selector.strip()
    if not selector or any(e in selector for e in EXTENDED) or "{" in selector or not selector.isascii():
        return
    if not valid_selector(selector):
        return
    if not domains:
        generic.append(selector)
        return
    doms = [d.strip().lower() for d in domains.split(",")]
    if any(d.startswith("~") for d in doms) or not all(DOMAIN_RE.match(d) for d in doms):
        return
    for d in doms:
        specific.setdefault(d, []).append(selector)


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    blocks, exceptions, generic, specific = [], [], [], {}
    seen = set()
    for path in sys.argv[2:]:
        for raw in Path(path).read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if not line or line.startswith("!") or line.startswith("["):
                continue
            if "##" in line or "#@#" in line or "#?#" in line or "#$#" in line:
                cosmetic(line, generic, specific)
                continue
            if line in seen:
                continue
            seen.add(line)
            rule, is_exc = network_rule(line)
            if rule:
                (exceptions if is_exc else blocks).append(rule)

    css_rules = []
    generic = list(dict.fromkeys(generic))
    for i in range(0, len(generic), 60):
        css_rules.append({"trigger": {"url-filter": ".*"},
                          "action": {"type": "css-display-none", "selector": ", ".join(generic[i:i + 60])}})
    for dom, sels in specific.items():
        sels = list(dict.fromkeys(sels))
        for i in range(0, len(sels), 60):
            css_rules.append({"trigger": {"url-filter": ".*", "if-domain": ["*" + dom]},
                              "action": {"type": "css-display-none", "selector": ", ".join(sels[i:i + 60])}})

    # Les exceptions (ignore-previous-rules) doivent venir après les règles qu'elles annulent,
    # et WebKit ne les applique qu'à l'intérieur d'une même liste : on les répète dans chaque fichier.
    exc = exceptions[:5000]
    room = MAX_RULES_PER_FILE - len(exc)
    chunks = [blocks[i:i + room] for i in range(0, len(blocks), room)] or [[]]
    files = []
    for n, chunk in enumerate(chunks, 1):
        files.append(chunk + exc)
    files.append(css_rules[:MAX_RULES_PER_FILE])
    for n, rules in enumerate(files, 1):
        if not rules:
            continue
        (out / f"blocklist-{n}.json").write_text(json.dumps(rules, separators=(",", ":")), encoding="utf-8")
    print(f"{len(blocks)} règles de blocage, {len(exceptions)} exceptions, {len(css_rules)} règles de masquage "
          f"→ {len([f for f in files if f])} fichiers")


if __name__ == "__main__":
    main()
