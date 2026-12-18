# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
"""Point relative imports at files upstream renamed.

Upstream often renames files between releases (e.g. foo.preload.ts to
foo.dom.ts), which breaks imports in Noise's own commits. Given the output of
`git diff -M --name-status OLD NEW`, this rewrites any relative import in the
given files that points at an old path.

Usage: python3 fix_imports.py RENAMES_FILE FILE... (prints the files it changed)
"""

import json
import os
import re
import sys

IMPORT = re.compile(r"""(['"])(\.\.?/[^'"\n]+)\1""")
SOURCE = re.compile(r'\.(tsx?|mjs|js|scss)$')


def load_renames(path):
    renames = {}
    with open(path, encoding='utf-8') as f:
        for line in f:
            parts = line.rstrip('\n').split('\t')
            if parts[0].startswith('R') and len(parts) == 3:
                renames[parts[1]] = parts[2]
    return renames


AXO_DIR = 'packages/axo/'


def load_axo_exports():
    """Map packages/axo/src files to their `@signalapp/axo/<name>` specifier."""
    try:
        with open(AXO_DIR + 'package.json', encoding='utf-8') as f:
            exports = json.load(f)['exports']
    except (OSError, KeyError, ValueError):
        return {}
    return {
        os.path.normpath(AXO_DIR + target): '@signalapp/axo/' + name.lstrip('./')
        for name, target in exports.items()
        if isinstance(target, str)
    }


def fix_file(path, renames):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    folder = os.path.dirname(path)
    axo = load_axo_exports()

    def replace(match):
        target = os.path.normpath(os.path.join(folder, match.group(2)))
        target = renames.get(target, target)
        if target in axo:
            return match.group(1) + axo[target] + match.group(1)
        if target == os.path.normpath(os.path.join(folder, match.group(2))):
            return match.group(0)
        new = os.path.relpath(target, folder)
        if not new.startswith('.'):
            new = './' + new
        return match.group(1) + new + match.group(1)

    fixed = IMPORT.sub(replace, text)
    if fixed == text:
        return False
    with open(path, 'w', encoding='utf-8') as f:
        f.write(fixed)
    return True


def main():
    renames = load_renames(sys.argv[1])
    for path in sys.argv[2:]:
        if os.path.isfile(path) and SOURCE.search(path) and fix_file(path, renames):
            print(path)


if __name__ == '__main__':
    main()
